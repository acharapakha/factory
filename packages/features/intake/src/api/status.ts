import { type ItemState, validateId } from "@acharapakha/factory-contracts";
import {
  advanceTrackerUpdate,
  type ProjectContext,
  reconcileTrackerUpdates,
  type TrackerStatus,
  type TrackerUpdate,
} from "@acharapakha/factory-platform-db";
import type { WorkflowStateInfo } from "@acharapakha/factory-ports/work-source";

function desired({
  status,
  accepted,
  unsettledMerge,
}: {
  status: ItemState | null;
  accepted: boolean;
  unsettledMerge: boolean;
}): TrackerStatus | "pause" | null {
  if (status === "stopping") return "pause";
  if (accepted) return "completed";
  if (status === "delivered" || status === "closed") return null;
  if (status === "cancelled" || status === "failed") return unsettledMerge ? null : "unstarted";
  return "started";
}

export const trackerUpdates = (
  context: ProjectContext,
  include?: (source: Pick<TrackerUpdate, "connectorInstanceId" | "teamId">) => boolean,
) => reconcileTrackerUpdates(context, desired, include);

export interface TrackerObservation {
  readonly connectorInstanceId: string;
  readonly teamId: string;
  readonly issueId: string;
  readonly stateId: string;
  readonly archived?: boolean;
  readonly states: readonly WorkflowStateInfo[];
  /** Explicit permission for these transitions on this team. */
  readonly authorized: boolean;
}

const names = { unstarted: "todo", started: "inprogress", completed: "done" };

function mapping({ teamId, states }: TrackerObservation) {
  const ids = new Map<TrackerStatus, string>();
  for (const category of ["unstarted", "started", "completed"] as const) {
    const [state, ...others] = states.filter(
      (s) => s.teamId === teamId && s.name.toLowerCase().replaceAll(" ", "") === names[category],
    );
    if (!state || others.length || state.category !== category || !validateId(state.id)) return;
    ids.set(category, state.id);
  }
  if (new Set(ids.values()).size === ids.size) return ids;
}

/** Only an explicit miss for this issue settles its disappearance. A lost answer is null. */
export function observeTrackerUpdate(
  context: ProjectContext,
  update: TrackerUpdate,
  read: TrackerObservation | "not_found" | null,
) {
  return advanceTrackerUpdate(context, update, desired, (current) => {
    if (read === "not_found") return { state: "needs_owner", reason: "issue_changed" };
    if (!read) return current.state === "sending" ? { state: "verifying" } : undefined;
    if (read.connectorInstanceId !== current.connectorInstanceId || read.issueId !== current.issueId) {
      // A different issue says nothing about a write that might still have landed.
      if (current.state === "sending") return { state: "verifying" };
      if (current.state === "verifying") return;
      return { state: "needs_owner", reason: "issue_changed" };
    }
    if (read.archived || read.teamId !== current.teamId) return { state: "needs_owner", reason: "issue_changed" };
    const targetStateId = mapping(read)?.get(current.desired);
    if (!targetStateId || (current.targetStateId && current.targetStateId !== targetStateId))
      return { state: "needs_owner", reason: "state_mapping" };
    if (read.stateId === targetStateId) return { state: "confirmed", targetStateId };
    if (read.authorized !== true) return { state: "needs_owner", reason: "not_authorized" };
    if (read.stateId !== current.expectedStateId) return { state: "needs_owner", reason: "state_conflict" };
    if (current.state === "needs_owner") return;
    if (current.claims >= 3) return { state: "needs_owner", reason: "write_not_applied" };
    return { state: "sending", targetStateId };
  });
}
