import { validateId } from "@acharapakha/factory-contracts";
import type { ProjectContext } from "../bindings.ts";
import * as sql from "../statements/intakes.ts";
import { holdItem } from "../statements/ship.ts";
import type { Tx } from "../transaction.ts";
import { repository } from "./activity.ts";
import { invalid } from "./refusal.ts";

export type { TrackerStatus, TrackerUpdate } from "../statements/intakes.ts";

type Facts = ReturnType<typeof sql.trackerFacts.decode>;
type Desired = (facts: Pick<Facts, "status" | "accepted" | "unsettledMerge">) => sql.TrackerStatus | "pause" | null;

async function reconcile(tx: Tx, project: string, facts: Facts, decide: Desired) {
  const { update, source, intakeId, previous, expectedStateId } = facts;
  // A possibly sent start has to be read back first. Its result determines the expected state of the end.
  if (update?.state === "sending" || update?.state === "verifying") return update;
  const desired = decide(facts);
  if (desired === "pause") return;
  if (update?.desired === desired) return update;
  if (update) await tx.query(sql.supersedeTrackerUpdates, source.itemId);
  if (!desired || previous === desired) return;
  const queued = await tx.query(sql.queueTrackerUpdate, project, source.itemId, intakeId, desired, expectedStateId);
  if (queued.length !== 1) invalid("Tracker update was not queued");
  return {
    ...source,
    desired,
    expectedStateId,
    targetStateId: null,
    state: "pending",
    reason: null,
    claims: 0,
  } as const;
}

export function readTrackerVersion(ctx: ProjectContext) {
  return repository(ctx).run(async (tx) => {
    const [version] = await tx.query(sql.readTrackerVersion);
    if (version === undefined) throw new Error("Missing tracker version");
    return version;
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
    if (!current || current.desired !== seen.desired || current.state !== seen.state || current.claims !== seen.claims)
      return;
    const next = observe(current);
    if (!next) return;
    const target = "targetStateId" in next ? next.targetStateId : current.targetStateId;
    const reason = next.state === "needs_owner" ? next.reason : null;
    if (
      (target !== null && !validateId(target)) ||
      (reason !== null && !validateId(reason)) ||
      (next.state === "sending" && current.state === "needs_owner") ||
      (next.state === "verifying" && current.state !== "sending")
    )
      invalid("Invalid tracker transition");
    if (next.state !== "sending" && next.state === current.state && current.reason === reason) return;
    // A read can settle an obsolete send. Leave it for reconciliation instead of retrying it.
    const state = next.state === "sending" && decide(facts) !== current.desired ? "pending" : next.state;
    await tx.query(sql.changeTrackerUpdate, current.itemId, current.desired, state, target, reason);
    if (state === "sending" && target !== null) return { issueId: current.issueId, stateId: target };
  });
}
