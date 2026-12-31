import { type ItemState, validateId } from "@acharapakha/factory-contracts";
import {
  advanceTrackerUpdate,
  type ProjectContext,
  reconcileTrackerUpdates,
  settleTrackerUpdates,
  type TrackerStatus,
  type TrackerUpdate,
} from "@acharapakha/factory-platform-db";
import type { WorkflowStateInfo } from "@acharapakha/factory-ports/work-source";

export function desired({
  takenOver,
  ownerCompleted,
  status,
  accepted,
  deliveredReport,
  unsettledMerge,
}: {
  takenOver?: boolean;
  ownerCompleted?: boolean;
  status: ItemState | null;
  accepted: boolean;
  deliveredReport?: boolean;
  unsettledMerge: boolean;
}): TrackerStatus | "pause" | null {
  if (ownerCompleted) return "completed";
  if (takenOver) return "started";
  if (status === "stopping") return "pause";
  if (status === "delivered" || status === "closed") return accepted || deliveredReport ? "completed" : null;
  if (status === "cancelled" || status === "failed") return accepted || unsettledMerge ? null : "unstarted";
  return "started";
}

const MAX_CLAIMS = 3;

/** Switching off leaves confirmations, superseded updates and earlier owner decisions alone. */
export function settleDisabledUpdates(
  context: ProjectContext,
  enabled: (source: Pick<TrackerUpdate, "connectorInstanceId" | "teamId">) => boolean,
) {
  return settleTrackerUpdates(context, (update) => {
    if (enabled(update)) return;
    // A read-back can return a claimed update to pending while its item is stopping.
    if (update.state === "pending" && update.claims === 0 && update.targetStateId === null) return "superseded";
    // Sending, verifying and pending with evidence of a claim all need the owner.
    return "needs_owner";
  });
}

export const trackerUpdates = async (
  context: ProjectContext,
  include?: (source: Pick<TrackerUpdate, "connectorInstanceId" | "teamId">) => boolean,
) => {
  const updates = await reconcileTrackerUpdates(context, desired, include);
  return updates.map((update) => ({
    ...update,
    ...((update.verifyOnly || update.claims >= MAX_CLAIMS) && { skipWorkflow: true }),
  }));
};

export interface TrackerObservation {
  readonly connectorInstanceId: string;
  readonly teamId: string;
  readonly issueId: string;
  readonly stateId: string;
  readonly archived?: boolean;
  /** Without the workflow a prior claim can be checked but no write can be claimed. */
  readonly states?: readonly WorkflowStateInfo[];
  /** Explicit permission for these transitions on this team. */
  readonly authorized: boolean;
}

const names = { unstarted: "todo", started: "inprogress", completed: "done" };

/** Undefined means no valid state, while null means the available states are ambiguous. */
export function trackerTarget(teamId: string, states: readonly WorkflowStateInfo[], desired: TrackerStatus) {
  const candidates = states.filter(
    (state) => state.teamId === teamId && state.category === desired && validateId(state.id),
  );
  const named = candidates.filter((state) => state.name.toLowerCase().replaceAll(" ", "") === names[desired]);
  const preferred = named.length ? named : candidates;
  return preferred.length > 1 ? null : preferred[0]?.id;
}

/** Only an explicit miss for this issue or its team settles its disappearance. A lost answer is null. */
export function observeTrackerUpdate(
  context: ProjectContext,
  update: TrackerUpdate,
  read: TrackerObservation | "not_found" | "team_not_found" | null,
) {
  if (typeof read === "string")
    return advanceTrackerUpdate(context, update, desired, {
      missing: read === "not_found" ? "issue_changed" : "team_not_found",
    });
  return advanceTrackerUpdate(context, update, desired, (current) => {
    if (!read) return current.state === "sending" ? { state: "verifying" } : undefined;
    if (read.connectorInstanceId !== current.connectorInstanceId || read.issueId !== current.issueId) {
      // A different issue says nothing about a write that might still have landed.
      if (current.state === "sending") return { state: "verifying" };
      if (current.state === "verifying") return;
      return { state: "needs_owner", reason: "issue_changed" };
    }
    if (read.archived || read.teamId !== current.teamId) return { state: "needs_owner", reason: "issue_changed" };
    const targetStateId = read.states
      ? trackerTarget(read.teamId, read.states, current.desired)
      : current.targetStateId;
    if (targetStateId === undefined && current.targetStateId === null)
      return { state: "needs_owner", reason: "no_such_state" };
    if (!targetStateId || (current.targetStateId && current.targetStateId !== targetStateId))
      return { state: "needs_owner", reason: "state_mapping" };
    if (read.stateId === targetStateId) return { state: "confirmed", targetStateId };
    if (read.authorized !== true) return { state: "needs_owner", reason: "not_authorized" };
    if (current.recheck) {
      if (read.states?.some((s) => s.teamId === read.teamId && s.id === read.stateId && s.category === "unstarted"))
        return { state: "sending", targetStateId, fromTodo: read.stateId };
      return;
    }
    if (read.stateId !== current.expectedStateId) return { state: "needs_owner", reason: "state_conflict" };
    if (current.verifyOnly) return { state: "pending" };
    if (current.claims >= MAX_CLAIMS) return { state: "needs_owner", reason: "write_not_applied" };
    if (read.states) return { state: "sending", targetStateId };
  });
}
