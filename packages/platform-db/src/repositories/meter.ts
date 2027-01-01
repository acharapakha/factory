import * as C from "@acharapakha/factory-contracts";
import type { ProjectContext } from "../bindings.ts";
import * as sql from "../statements/meter.ts";
import { type AttemptUsage, itemOfRun, lockCreation, type ReservedTurn } from "../statements/runs.ts";
import { repository } from "./activity.ts";
import { conflict, invalid, superseded } from "./refusal.ts";
import { execution, reserved } from "./runs.ts";

export interface MeterRequest extends ReservedTurn {
  projectId: C.ProjectId;
  snapshotRef: C.Ref;
}

export async function recordTurnAdmission(
  ctx: ProjectContext,
  input: MeterRequest,
  decide: (proposal: sql.Proposal, earlier: readonly AttemptUsage[]) => sql.Decision,
) {
  const { projectId, logicalTurn, fence, snapshotRef } = structuredClone(input);
  if (
    projectId !== ctx.projectId ||
    !C.validateFence(fence) ||
    !C.validateRef(snapshotRef) ||
    snapshotRef.projectId !== projectId ||
    snapshotRef.kind !== "settings_snapshot" ||
    snapshotRef.schemaId !== "urn:factory:settings:SettingsSnapshot:1"
  )
    invalid("turn admission");
  return repository(ctx).run(async (tx) => {
    const [item] = await tx.query(itemOfRun, fence.runId);
    if (!item) superseded();
    // Take the item advisory lock before the fence. A separate read sees the previous admission's commit.
    await tx.query(lockCreation, JSON.stringify([projectId, "meter", item]));
    await reserved(tx, projectId, logicalTurn, fence, { shared: true, running: true });
    const key = [...execution(fence), logicalTurn.logicalTurnSeq, snapshotRef.id] as const;
    const [proposal] = await tx.query(sql.admission, ...key);
    if (!proposal || proposal.revision !== snapshotRef.revision || proposal.digest !== snapshotRef.digest)
      invalid("spend snapshot");
    if (proposal.previous) {
      if (proposal.snapshotId !== snapshotRef.id) conflict();
      return { logicalTurn, fence, decision: proposal.previous };
    }
    const earlier = await tx.query(sql.earlierUsage, item);
    const decision = decide(proposal, earlier);
    await tx.query(sql.saveDecision, projectId, ...key, decision);
    return { logicalTurn, fence, decision };
  });
}

/**
 * Decides whether the live turn may start its program once more, under the settings it was admitted with. Storage gets
 * the turn's usage only at its end, so `used` stands for it here, and `null` counts as a missing report. Stores nothing.
 */
export async function readTurnAllowance(
  ctx: ProjectContext,
  { logicalTurn, fence }: ReservedTurn,
  used: AttemptUsage["counts"],
  decide: (proposal: sql.Proposal, earlier: readonly AttemptUsage[]) => sql.Decision,
): Promise<sql.Decision> {
  return repository(ctx).run(async (tx) => {
    await reserved(tx, ctx.projectId, logicalTurn, fence, { shared: true, running: true });
    const { runId, generation } = fence;
    const turn = logicalTurn.logicalTurnSeq;
    const [snapshotId] = await tx.query(sql.admittedUnder, runId, generation, turn);
    if (!snapshotId) return "allow";
    const [item] = await tx.query(itemOfRun, runId);
    const [proposal] = await tx.query(sql.admission, ...execution(fence), turn, snapshotId);
    if (!item || !proposal) return "spend_unknown";
    const others = (await tx.query(sql.earlierUsage, item)).filter(
      (one) => one.runId !== runId || one.generation !== generation || one.turn !== turn,
    );
    const { provider, model } = proposal;
    return decide(proposal, [...others, { runId, generation, turn, provider, model, counts: used, receivedAt: null }]);
  });
}
