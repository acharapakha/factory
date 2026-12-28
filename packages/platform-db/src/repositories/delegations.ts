import { isDeepStrictEqual as equal } from "node:util";
import * as C from "@acharapakha/factory-contracts";
import { digest } from "@acharapakha/factory-contracts/digest";
import type { ProjectContext } from "../bindings.ts";
import { StorageRefusal } from "../errors.ts";
import { currentTraversal, summary } from "../statements/assemblies.ts";
import * as sql from "../statements/delegations.ts";
import { traversalRuns } from "../statements/items.ts";
import { lockCreation, runResult } from "../statements/runs.ts";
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

interface Indexed {
  mode: "indexed";
  width: number;
  pins: (sql.Pin | null)[];
  ends: (sql.End | null)[];
  /** Only child completions are machine events. Skips are derived. */
  order: number[];
  complete: boolean;
  closing?: sql.Pin;
  compositionRefusal?: string;
}

function corrupt(): never {
  throw new Error("Invalid delegation progress");
}

// Zero is the decision. For part i, -(i+1) pins its launch and i+1 records its end.
function progress(
  rows: readonly { position: number; body: unknown }[],
  count: number,
): { decision: sql.Decision | null; ends: sql.End[]; indexed?: Indexed } {
  if (!rows.length) return { decision: null, ends: [] };
  const admission = rows.find((row) => row.position === 0)?.body;
  const ends: sql.End[] = [];
  if (sql.validDecision(admission)) {
    for (const { position, body } of rows) {
      if (position === 0) continue;
      if (admission.reason !== "accepted" || position !== ends.length + 1 || position > count || !sql.validEnd(body))
        corrupt();
      ends.push(body);
    }
    return { decision: admission, ends };
  }
  if (!sql.validIndexed(admission)) corrupt();
  const { mode, width, decision } = admission;
  const pins: Indexed["pins"] = Array(count).fill(null);
  const parts: Indexed["ends"] = Array(count).fill(null);
  let closing: sql.Pin | undefined;
  let compositionRefusal: string | undefined;
  const order: number[] = [];
  for (const { position, body } of rows) {
    if (position === 0) continue;
    // The slot just beyond the helper pins belongs to the closing writer.
    if (position === -count - 1 && decision.reason === "accepted") {
      if (sql.validPin(body)) closing = body;
      else if (C.validateId(body)) compositionRefusal = body;
      else corrupt();
      continue;
    }
    const i = Math.abs(position) - 1;
    if (decision.reason !== "accepted" || i >= count) corrupt();
    if (position < 0) {
      if (!sql.validPin(body)) corrupt();
      pins[i] = body;
    } else if (sql.validEnd(body) && body.outcome === "skipped" && !pins[i]) {
      parts[i] = body;
    } else {
      if (
        !pins[i] ||
        !body ||
        typeof body !== "object" ||
        Object.keys(body).length !== 2 ||
        !("end" in body) ||
        !sql.validEnd(body.end) ||
        body.end.outcome === "skipped" ||
        !("sequence" in body) ||
        typeof body.sequence !== "number" ||
        !Number.isSafeInteger(body.sequence) ||
        body.sequence < 0 ||
        body.sequence >= count ||
        order[body.sequence] !== undefined
      )
        corrupt();
      parts[i] = body.end;
      order[body.sequence] = i;
    }
  }
  for (const index of order) if (index === undefined) corrupt();
  for (const part of parts) {
    if (!part) break;
    ends.push(part);
  }
  const complete = parts.every(Boolean);
  if (closing && !complete) corrupt();
  return {
    decision,
    ends,
    indexed: {
      mode,
      width,
      pins,
      ends: parts,
      order,
      complete,
      ...(closing && { closing }),
      ...(compositionRefusal && { compositionRefusal }),
    },
  };
}

export async function delegation(tx: Tx, runId: string) {
  const [request, ...others] = await tx.query(sql.published, runId);
  if (!request) return null;
  if (others.length || digest(json(request.plan)) !== request.inputDigest)
    throw new Error("Invalid delegation identity");
  const rows = await tx.query(sql.steps, ...slot(request.identity));
  const saved = progress(rows, request.plan.parts.length);
  let closingHead = saved.indexed?.closing?.head;
  if (!saved.indexed && saved.ends.length === request.plan.parts.length) {
    closingHead = request.head;
    for (const end of saved.ends) if (end.outcome === "done" && end.head) closingHead = end.head;
  }
  return { ...request, ...saved, closingHead };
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
    if (!saved || saved.indexed || !equal(saved.identity, identity) || saved.inputDigest !== inputDigest) conflict();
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

type Step =
  | sql.IndexedDecision
  | { closing: sql.Pin }
  | { compositionRefusal: string; target: number | "closing" }
  | ({ index: number } & sql.Pin)
  | { index: number; runId: C.RunId; end: Exclude<sql.End, { outcome: "skipped" }> }
  | { index: number; end: { outcome: "skipped" } };
type Published = NonNullable<Awaited<ReturnType<typeof delegation>>>;

async function verifyResult(
  tx: Tx,
  saved: Published,
  index: number,
  runId: C.RunId,
  end: Extract<sql.End, { outcome: "done" }>,
) {
  const runs = await tx.query(traversalRuns, [saved.itemId], [saved.traversalId]);
  const run = runs.find((r) => r.runId === runId);
  const [result] = await tx.query(sql.indexedReport, runId);
  if (
    saved.decision?.reason !== "accepted" ||
    run?.phase !== "completed" ||
    run.assignmentId !== `helper-${saved.runId}-${index}` ||
    run.provider !== saved.decision.provider ||
    (await tx.query(sql.published, runId)).length ||
    result?.report !== end.reportRef ||
    (result.startHead !== null && result.startHead !== saved.indexed?.pins[index]?.head.headRevision) ||
    run.headRevision !== (end.head?.headRevision ?? null) ||
    (end.head && (!end.head.journalId || (await tx.query(runResult, runId))[0] !== end.head.journalId))
  )
    invalid("Unverified helper result");
}

export class CompositionRefusal extends StorageRefusal {
  readonly reason: string;
  constructor(reason: string) {
    super("invalid_request", "Composition refused");
    this.reason = reason;
  }
}

function nextStep(saved: Published, step: Step) {
  const { indexed, decision, plan } = saved;
  if ("decision" in step) {
    if (!sql.validIndexed(step)) invalid("Invalid indexed decision");
    if (decision) {
      if (!indexed) conflict();
      return;
    }
    return { position: 0, body: step };
  }
  if (!indexed || decision?.reason !== "accepted") invalid("Missing indexed decision");
  const { pins, ends, order, width } = indexed;
  if ("compositionRefusal" in step) {
    const { target } = step;
    if (
      Object.keys(step).length !== 2 ||
      !C.validateId(step.compositionRefusal) ||
      (target === "closing" ? !indexed.complete : !Number.isSafeInteger(target) || !plan.parts[target])
    )
      invalid("Invalid composition refusal");
    // A timed-out composer can finish after its retry already pinned the source.
    if (target === "closing" ? indexed.closing : pins[target]) return;
    if (indexed.closing) conflict();
    // Concurrent attempts may find different violations. The first stored reason ends the round.
    if (indexed.compositionRefusal) return;
    return { position: -pins.length - 1, body: step.compositionRefusal };
  }
  if (indexed.compositionRefusal && !("end" in step)) throw new CompositionRefusal(indexed.compositionRefusal);
  if ("closing" in step) {
    const { closing } = step;
    if (
      Object.keys(step).length !== 1 ||
      !sql.validPin(closing) ||
      !indexed.complete ||
      closing.runId === saved.runId ||
      pins.some((p) => p?.runId === closing.runId)
    )
      invalid("Invalid closing pin");
    if (indexed.closing) {
      if (!equal(indexed.closing, closing)) conflict();
      return;
    }
    return { position: -pins.length - 1, body: closing };
  }
  const { index } = step;
  const part = plan.parts[index];
  if (!Number.isSafeInteger(index) || !part) invalid("Invalid part index");
  const prior = ends[index];
  const pin = pins[index];
  const dependencies = (part.dependsOn ?? []).map((i) => ends[i]);
  if ("head" in step) {
    const body = { runId: step.runId, head: step.head };
    if (Object.keys(step).length !== 3 || !sql.validPin(body)) invalid("Invalid start");
    if (pin) {
      if (!equal(pin, body)) conflict();
      return;
    }
    if (
      prior ||
      step.runId === saved.runId ||
      pins.some((p) => p?.runId === step.runId) ||
      pins.filter((p, i) => p && !ends[i]).length >= width ||
      (!dependencies.length && !equal(step.head, saved.head)) ||
      dependencies.some((d) => d?.outcome !== "done")
    )
      invalid("Unexpected start");
    return { position: -index - 1, body };
  }
  const { end } = step;
  if (!sql.validEnd(end)) invalid("Invalid part end");
  if (end.outcome === "skipped") {
    if (Object.keys(step).length !== 2 || "runId" in step) invalid("Invalid skip");
    if (prior && !equal(prior, end)) conflict();
    if (prior) return;
    if (pin || !dependencies.some((d) => d && d.outcome !== "done")) invalid("Unexpected skip");
    return { position: index + 1, body: end };
  }
  if (!("runId" in step) || Object.keys(step).length !== 3 || !C.validateRunId(step.runId)) invalid("Invalid run");
  if (!pin || pin.runId !== step.runId || (prior && !equal(prior, end))) conflict();
  if (prior) return;
  return { position: index + 1, body: { end, sequence: order.length } };
}

/** Pin before launch. The child interpreter proves cleanup before supplying a non-success. */
export async function recordIndexedDelegation(ctx: ProjectContext, request: Origin, value: Step) {
  const { runId, identity, inputDigest } = structuredClone(request);
  const step = structuredClone(value);
  if (
    !C.validateRunId(runId) ||
    !C.validateRequestIdentity(identity) ||
    identity.logicalTurn.projectId !== ctx.projectId ||
    !C.validateDigest(inputDigest) ||
    !step ||
    typeof step !== "object"
  )
    invalid("Invalid indexed step");
  return repository(ctx).run(async (tx) => {
    // Serialize width checks and completion ordinals for just this writer. Admission also races the stage final.
    await tx.query(lockCreation, JSON.stringify([ctx.projectId, "delegation", runId]));
    if ("decision" in step) await labelCursor(tx);
    const saved = await delegation(tx, runId);
    if (!saved || !equal(saved.identity, identity) || saved.inputDigest !== inputDigest) conflict();
    const next = nextStep(saved, step);
    if (!next) return;
    if (
      !saved.completed ||
      saved.replaced ||
      !(await tx.query(currentTraversal, saved.itemId, saved.traversalId))[0] ||
      (await tx.query(sql.stageFinal, saved.itemId, saved.traversalId))[0]
    )
      stale();
    if ("end" in step && step.end.outcome === "done" && "runId" in step)
      await verifyResult(tx, saved, step.index, step.runId, step.end);
    if (!(await tx.query(sql.append, ...slot(identity), next.position, JSON.stringify(next.body)))[0]) conflict();
  });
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
      for (const writer of await tx.query(sql.indexedWriters, itemId, traversalId)) {
        const round = await delegation(tx, writer);
        if (
          !round?.indexed ||
          (!round.replaced &&
            round.decision?.reason === "accepted" &&
            (!round.indexed.complete || round.indexed.compositionRefusal))
        )
          invalid("Incomplete indexed delegation");
      }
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
