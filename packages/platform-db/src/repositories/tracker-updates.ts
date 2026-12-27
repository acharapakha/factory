import { validateId } from "@acharapakha/factory-contracts";
import type { ProjectContext } from "../bindings.ts";
import * as sql from "../statements/intakes.ts";
import { holdItem } from "../statements/ship.ts";
import type { Tx } from "../transaction.ts";
import { repository } from "./activity.ts";
import { invalid } from "./refusal.ts";

export type { TrackerStatus, TrackerUpdate } from "../statements/intakes.ts";

type Facts = ReturnType<typeof sql.trackerFacts.decode>;
type Desired = (facts: Pick<Facts, "status" | "accepted" | "unsettledMerge">) => sql.TrackerStatus | null;

async function reconcile(tx: Tx, project: string, facts: Facts, decide: Desired) {
  const { update, source, intakeId, previous, expectedStateId } = facts;
  // A possibly sent start has to be read back first. Its result determines the expected state of the end.
  if (update?.state === "sending" || update?.state === "verifying") return update;
  const desired = decide(facts);
  if (update?.desired === desired) return update;
  if (update) await tx.query(sql.supersedeTrackerUpdates, source.itemId);
  if (!desired || previous === desired) return;
  await tx.query(sql.queueTrackerUpdate, project, source.itemId, intakeId, desired, expectedStateId);
  return { ...source, desired, expectedStateId, targetStateId: null, state: "pending", reason: null } as const;
}

export function reconcileTrackerUpdates(ctx: ProjectContext, decide: Desired) {
  return repository(ctx).run(async (tx) => {
    await tx.query(sql.lockStarts, ctx.projectId);
    const updates: sql.TrackerUpdate[] = [];
    for (const facts of await tx.query(sql.trackerFacts, null)) {
      const update = await reconcile(tx, ctx.projectId, facts, decide);
      if (update) updates.push(update);
    }
    return updates;
  });
}

type Decision =
  | { state: "sending" | "confirmed"; targetStateId: string }
  | { state: "verifying" }
  | { state: "needs_owner"; reason: string };

/** Check again after the external read. Only a new claim returns a write, and only after commit. */
export function advanceTrackerUpdate(
  ctx: ProjectContext,
  seen: sql.TrackerUpdate,
  decide: Desired,
  observe: (current: sql.TrackerUpdate) => Decision | undefined,
) {
  return repository(ctx).run(async (tx) => {
    await tx.query(sql.lockStarts, ctx.projectId);
    await tx.query(holdItem, seen.itemId);
    const [facts] = await tx.query(sql.trackerFacts, seen.itemId);
    if (!facts) return;
    const current = await reconcile(tx, ctx.projectId, facts, decide);
    if (!current || current.desired !== seen.desired || current.state !== seen.state) return;
    const next = observe(current);
    if (!next) return;
    const target = "targetStateId" in next ? next.targetStateId : current.targetStateId;
    const reason = next.state === "needs_owner" ? next.reason : null;
    if (
      (target !== null && !validateId(target)) ||
      (reason !== null && !validateId(reason)) ||
      (next.state === "sending" && current.state !== "pending") ||
      (next.state === "verifying" && current.state !== "sending")
    )
      invalid("Invalid tracker transition");
    if (next.state === current.state && current.reason === reason) return;
    await tx.query(sql.changeTrackerUpdate, current.itemId, current.desired, next.state, target, reason);
    if (next.state === "sending") return { issueId: current.issueId, stateId: next.targetStateId };
  });
}
