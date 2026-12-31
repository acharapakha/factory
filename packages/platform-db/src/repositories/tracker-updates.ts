import { validateId } from "@acharapakha/factory-contracts";
import type { ProjectContext } from "../bindings.ts";
import * as sql from "../statements/intakes.ts";
import { holdItem } from "../statements/ship.ts";
import type { Tx } from "../transaction.ts";
import { repository } from "./activity.ts";
import { invalid } from "./refusal.ts";

export type { TrackerStatus, TrackerUpdate } from "../statements/intakes.ts";

type Facts = ReturnType<typeof sql.trackerFacts.decode>;
type Desired = (
  facts: Pick<Facts, "status" | "accepted" | "deliveredReport" | "unsettledMerge" | "takenOver" | "ownerCompleted">,
) => sql.TrackerStatus | "pause" | null;

async function reconcile(
  tx: Tx,
  project: string,
  facts: Facts,
  decide: Desired,
  missing = false,
): Promise<sql.TrackerUpdate | undefined> {
  const { update, source, intakeId, previous, expectedStateId } = facts;
  // A possibly sent start has to be read back first. Its result determines the expected state of the end.
  const desired = decide(facts);
  if (!missing && (update?.state === "sending" || update?.state === "verifying"))
    return update.desired === desired ? update : { ...update, verifyOnly: true };
  if (missing && (!desired || desired === "pause")) return update;
  if (desired === "pause" || (!desired && update?.state === "needs_owner")) return;
  if (update?.desired === desired) return update;
  if (update) await tx.query(sql.supersedeTrackerUpdates, source.itemId, update.state, update.desired);
  if (facts.takenOver && desired === "started" && previous === desired)
    return {
      ...source,
      desired,
      expectedStateId,
      targetStateId: null,
      state: "pending",
      reason: null,
      claims: 0,
      recheck: true,
    };
  if (!desired || previous === desired) return;
  const queued = await tx.query(sql.queueTrackerUpdate, project, source.itemId, intakeId, desired, expectedStateId);
  if (queued.length !== 1) invalid("Tracker update was not queued");
  // A switched-off update stays superseded even when its team is enabled again.
  if (!queued[0]) return;
  return {
    ...source,
    desired,
    expectedStateId,
    targetStateId: null,
    state: "pending",
    reason: null,
    claims: 0,
  };
}

export function readTrackerVersion(ctx: ProjectContext) {
  return repository(ctx).run(async (tx) => {
    const [version] = await tx.query(sql.readTrackerVersion);
    if (version === undefined) throw new Error("Missing tracker version");
    return version;
  });
}

export function settleTrackerUpdates(
  ctx: ProjectContext,
  switchedOff: (update: sql.TrackerUpdate) => "superseded" | "needs_owner" | undefined,
) {
  return repository(ctx).run(async (tx) => {
    await tx.query(sql.lockStarts, ctx.projectId);
    const warnings = [];
    for (const update of await tx.query(sql.outstandingTrackerUpdates)) {
      const state = switchedOff(update);
      if (!state) continue;
      const { itemId, desired, targetStateId } = update;
      const reason = "status_updates_off";
      await tx.query(sql.changeTrackerUpdate, itemId, desired, state, targetStateId, reason);
      if (state === "needs_owner") warnings.push({ itemId, desired, reason });
    }
    return warnings;
  });
}

export function reconcileTrackerUpdates(
  ctx: ProjectContext,
  decide: Desired,
  include?: (source: Facts["source"]) => boolean,
) {
  return repository(ctx).run(async (tx) => {
    await tx.query(sql.lockStarts, ctx.projectId);
    const updates: sql.TrackerUpdate[] = [];
    for (const facts of await tx.query(sql.trackerFacts, null)) {
      if (include && !include(facts.source)) continue;
      const update = await reconcile(tx, ctx.projectId, facts, decide);
      if (update && update.state !== "needs_owner") updates.push(update);
    }
    return updates;
  });
}

type Decision =
  | { state: "sending" | "confirmed"; targetStateId: string; fromTodo?: string }
  | { state: "verifying" | "pending" }
  | { state: "needs_owner"; reason: string };

/** Check again after the external read. Only a new claim returns a write, and only after commit. */
export function advanceTrackerUpdate(
  ctx: ProjectContext,
  seen: sql.TrackerUpdate,
  decide: Desired,
  observe: ((current: sql.TrackerUpdate) => Decision | undefined) | { missing: string },
) {
  return repository(ctx).run(async (tx) => {
    await tx.query(sql.lockStarts, ctx.projectId);
    await tx.query(holdItem, seen.itemId);
    const [facts] = await tx.query(sql.trackerFacts, seen.itemId);
    if (
      seen.state === "sending" &&
      seen.targetStateId &&
      (facts?.update?.state !== "sending" || facts.update.desired !== seen.desired)
    ) {
      const answer =
        typeof observe === "function" ? observe(seen) : { state: "needs_owner" as const, reason: observe.missing };
      const outcome =
        answer?.state === "confirmed" ? "target_seen" : answer?.state === "needs_owner" ? answer.reason : "unverified";
      const reason = `status_updates_off_${outcome}`;
      if (!validateId(reason)) invalid("Invalid tracker answer");
      const [recorded] = await tx.query(
        sql.recordLateTrackerAnswer,
        seen.itemId,
        seen.desired,
        seen.claims,
        seen.targetStateId,
        seen.connectorInstanceId,
        seen.issueId,
        seen.teamId,
        reason,
      );
      if (recorded) return;
    }
    if (!facts || (seen.recheck && facts.update)) return;
    const update = seen.recheck ? await reconcile(tx, ctx.projectId, facts, decide) : facts.update;
    if (
      !update ||
      !!update.recheck !== !!seen.recheck ||
      update.issueId !== seen.issueId ||
      update.teamId !== seen.teamId ||
      update.connectorInstanceId !== seen.connectorInstanceId ||
      update.state === "needs_owner"
    )
      return;
    // A miss follows the same ticket across a change of desired status, never a later claim.
    const missing = typeof observe !== "function";
    if (update.desired === seen.desired) {
      if (update.state !== seen.state || update.claims !== seen.claims) return;
    } else if (!missing || update.state !== "pending") return;
    const current = update.recheck ? update : await reconcile(tx, ctx.projectId, facts, decide, missing);
    if (!current || (!missing && current.desired !== seen.desired)) return;
    const next: Decision | undefined = missing ? { state: "needs_owner", reason: observe.missing } : observe(current);
    if (!next) return;
    if (current.recheck) {
      if (next.state !== "sending" || !validateId(next.fromTodo)) return;
      const [queued] = await tx.query(
        sql.queueTrackerUpdate,
        ctx.projectId,
        current.itemId,
        facts.intakeId,
        current.desired,
        next.fromTodo,
      );
      if (!queued) return;
    }
    const target = "targetStateId" in next ? next.targetStateId : current.targetStateId;
    const reason = next.state === "needs_owner" ? next.reason : null;
    if (
      (target !== null && !validateId(target)) ||
      (reason !== null && !validateId(reason)) ||
      (next.state === "pending" && !current.verifyOnly) ||
      (next.state === "verifying" && current.state !== "sending")
    )
      invalid("Invalid tracker transition");
    if (next.state !== "sending" && next.state === current.state && current.reason === reason) return;
    // A read can settle an obsolete send. Leave it for reconciliation instead of retrying it.
    const state = next.state === "sending" && current.verifyOnly ? "pending" : next.state;
    await tx.query(sql.changeTrackerUpdate, current.itemId, current.desired, state, target, reason);
    if (state === "needs_owner" && reason !== null) return { desired: current.desired, reason };
    if (state === "sending" && target !== null) return { issueId: current.issueId, stateId: target };
  });
}
