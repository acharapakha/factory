import { isDeepStrictEqual as equal } from "node:util";
import * as C from "@acharapakha/factory-contracts";
import { digest } from "@acharapakha/factory-contracts/digest";
import type { ProjectContext } from "../bindings.ts";
import { currentTraversal, summary } from "../statements/assemblies.ts";
import * as sql from "../statements/delegations.ts";
import type { Tx } from "../transaction.ts";
import { repository } from "./activity.ts";
import { raiseSummaryLabels } from "./assemblies.ts";
import { labelCursor } from "./evidence.ts";
import { conflict, invalid, stale } from "./refusal.ts";
import { json, key, type LabelRules } from "./runs.ts";

interface Origin {
  runId: C.RunId;
  identity: C.RequestIdentity;
  inputDigest: C.Digest;
}
function slot({ logicalTurn, publicationSlot }: C.RequestIdentity): [string, string, number, number] {
  return [logicalTurn.projectId, ...key(logicalTurn), publicationSlot];
}

function corrupt(): never {
  throw new Error("Invalid delegation progress");
}

function progress(
  rows: readonly { position: number; body: unknown }[],
  count: number,
): { decision: sql.Decision | null; ends: sql.End[] } {
  if (!rows.length) return { decision: null, ends: [] };
  const admission = rows.find((row) => row.position === 0)?.body;
  const ends: sql.End[] = [];
  if (!sql.validDecision(admission)) corrupt();
  for (const { position, body } of rows) {
    if (position === 0) continue;
    if (admission.reason !== "accepted" || position !== ends.length + 1 || position > count || !sql.validEnd(body))
      corrupt();
    ends.push(body);
  }
  return { decision: admission, ends };
}

export async function delegation(tx: Tx, runId: string) {
  const [request, ...others] = await tx.query(sql.published, runId);
  if (!request) return null;
  if (others.length || digest(json(request.plan)) !== request.inputDigest)
    throw new Error("Invalid delegation identity");
  const rows = await tx.query(sql.steps, ...slot(request.identity));
  return { ...request, ...progress(rows, request.plan.parts.length) };
}

async function record(ctx: ProjectContext, input: Origin, position: number, value: sql.Decision | sql.End) {
  const { runId, identity, inputDigest } = structuredClone(input);
  const body = structuredClone(value);
  if (
    !C.validateRunId(runId) ||
    !C.validateRequestIdentity(identity) ||
    identity.logicalTurn.projectId !== ctx.projectId ||
    !C.validateDigest(inputDigest) ||
    !Number.isSafeInteger(position) ||
    position < 0 ||
    !(position === 0 ? sql.validDecision(body) : sql.validEnd(body))
  )
    invalid("Invalid delegation step");
  return repository(ctx).run(async (tx) => {
    const saved = await delegation(tx, runId);
    if (!saved || !equal(saved.identity, identity) || saved.inputDigest !== inputDigest) conflict();
    if (position === 0 && saved.decision) return saved.decision;
    if (
      position > 0 &&
      (saved.decision?.reason !== "accepted" || position > saved.ends.length + 1 || position > saved.plan.parts.length)
    )
      invalid("Unexpected part");
    const prior = saved.ends[position - 1];
    if (prior) {
      if (!equal(prior, body)) conflict();
      return prior;
    }
    if (!saved.completed || !(await tx.query(currentTraversal, saved.itemId, saved.traversalId))[0]) stale();
    if ((await tx.query(sql.append, ...slot(identity), position, JSON.stringify(body)))[0]) return body;
    // A concurrent insert won. Read its committed answer in a fresh statement.
    const winner = (await tx.query(sql.steps, ...slot(identity))).find((row) => row.position === position)?.body;
    if (position === 0 && sql.validDecision(winner)) return winner;
    if (!equal(winner, body)) conflict();
    return body;
  });
}

export async function recordDelegationDecision(ctx: ProjectContext, request: Origin, decision: sql.Decision) {
  const saved = await record(ctx, request, 0, decision);
  if (!sql.validDecision(saved)) throw new Error("Missing delegation decision");
  return saved;
}
export async function recordDelegationEnd(ctx: ProjectContext, request: Origin, index: number, end: sql.End) {
  if (!Number.isSafeInteger(index) || index < 0) invalid("Invalid part index");
  await record(ctx, request, index + 1, end);
}

export async function recordStageFinal(
  ctx: ProjectContext,
  input: sql.Final & { itemId: C.ItemId; traversalId: string },
  { joinLabels }: LabelRules,
) {
  const { itemId, traversalId, runId, headRevision, journalId } = structuredClone(input);
  if (
    !C.validateItemId(itemId) ||
    !C.validateId(traversalId) ||
    !C.validateRunId(runId) ||
    !C.validateId(headRevision) ||
    !C.validateId(journalId)
  )
    invalid("Invalid stage final");
  return repository(ctx).run(async (tx) => {
    let [saved] = await tx.query(sql.stageFinal, itemId, traversalId);
    if (!saved) {
      await labelCursor(tx);
      // A caller that held the lock first may already have finalized this pass.
      [saved] = await tx.query(sql.stageFinal, itemId, traversalId);
    }
    if (!saved) {
      if (!(await tx.query(currentTraversal, itemId, traversalId))[0]) stale();
      const [change] = await tx.query(summary, itemId, headRevision);
      if (!change) invalid("No completed change for this traversal");
      const labels = (await tx.query(sql.completedLabels, itemId, traversalId)).reduce(joinLabels, change.labels);
      if (!equal(labels, change.labels)) await raiseSummaryLabels(tx, itemId, traversalId, change, labels);
      await tx.query(sql.saveFinal, itemId, traversalId, runId, headRevision, journalId);
      [saved] = await tx.query(sql.stageFinal, itemId, traversalId);
    }
    if (!saved) invalid("No completed change for this traversal");
    if (!equal(saved, { runId, headRevision, journalId })) conflict();
    return saved;
  });
}
