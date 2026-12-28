import {
  type DelegationNext,
  type DelegationProgress,
  type Digest,
  type IndexedDelegationNext,
  type IndexedDelegationProgress,
  type Labels,
  validateRunId,
  type WorkTypePackEntry,
} from "@acharapakha/factory-contracts";
import { digest } from "@acharapakha/factory-contracts/digest";
import {
  type DelegationEvent,
  type DelegationState,
  delegationDefaults,
  delegationTransition,
} from "@acharapakha/factory-domain/work";
import {
  CompositionRefusal,
  type ProjectContext,
  type Reads,
  readStageRuntime,
  readTogether,
  recordDelegationDecision,
  recordDelegationEnd,
  recordIndexedDelegation,
  recordStageFinal,
} from "@acharapakha/factory-platform-db";
import { ApplicationFailure } from "@temporalio/activity";

type Published = NonNullable<Awaited<ReturnType<Reads["delegation"]>>>;
type Indexed = NonNullable<Published["indexed"]>;
type Start = NonNullable<Indexed["pins"][number]>["head"];
type Contribution = { index: number; startHead: string; headRevision: string; journalId: string };
export type Compose = (input: {
  itemId: Published["itemId"];
  traversalId: string;
  writerRunId: Published["runId"];
  planDigest: Digest;
  writer: Published["head"];
  labels: Labels;
  contributions: Contribution[];
}) => Promise<Start | { reason: string }>;
type Part = NonNullable<DelegationProgress["part"]>;
type End = Extract<DelegationEvent, { type: "part_ended" }>["end"];

function invalid(): never {
  throw ApplicationFailure.nonRetryable("Unexpected delegation progress", "invalid_request");
}

function move(state: DelegationState, event: DelegationEvent) {
  const result = delegationTransition(state, event);
  return result.ok ? result.value.state : invalid();
}

/** Only a sealed result of this particular helper can move the head. */
async function partEnd(read: Reads, request: Published, part: Part, provider: string): Promise<End> {
  const { runId, index, outcome } = part;
  if (outcome !== "done") return { outcome };
  const runs = await read.traversalRuns(request.itemId, request.traversalId);
  const run = runs.find((r) => r.runId === runId);
  if (
    run?.phase !== "completed" ||
    run.assignmentId !== `helper-${request.runId}-${index}` ||
    run.provider !== provider ||
    (await read.delegation(runId))
  )
    return invalid();
  return readHelperResult(read, runId, run.headRevision);
}

export async function readHelperResult(
  read: Pick<Reads, "runResult" | "runReport">,
  runId: Part["runId"],
  headRevision: string | null,
): Promise<End> {
  const reportRef = await read.runReport(runId);
  if (!reportRef) return invalid();
  if (!headRevision) return { outcome: "done", reportRef };
  const journalId = await read.runResult(runId);
  if (!journalId) return invalid();
  return { outcome: "done", reportRef, head: { headRevision, journalId } };
}

type StoredRound = Pick<Published, "identity" | "plan" | "head" | "decision"> & {
  indexed?: Pick<Indexed, "width" | "order" | "ends" | "pins">;
};
type Counts = Pick<DelegationProgress, "helpers" | "round">;

function schedule(request: StoredRound, { helpers, round }: Counts, through?: number) {
  const { identity, plan, head, decision, indexed } = request;
  if (!indexed || decision?.reason !== "accepted" || helpers < plan.parts.length || round < 1) return invalid();
  let state = move(
    { tag: "admitting", identity, plan, head, decision, helpers: helpers - plan.parts.length, round: round - 1 },
    { type: "decide", width: indexed.width },
  );
  for (const index of indexed.order.slice(0, through)) {
    const end = indexed.ends[index];
    if (!end || end.outcome === "skipped") return invalid();
    state = move(state, { type: "part_ended", index, end, round });
  }
  if ((state.tag !== "helping" && state.tag !== "closing") || !state.schedule) return invalid();
  return state.schedule;
}

/** Rebuild this round from durable events only. Counts already include admission.
 * Repair skips beyond the ordered prefix. Return all selected indices still needing pins. */
export async function recoverIndexedDelegation(
  request: StoredRound,
  counts: Counts,
  skip: (index: number) => Promise<void>,
) {
  const { indexed } = request;
  if (!indexed) return invalid();
  const current = schedule(request, counts);
  const starts: number[] = [];
  for (const [index, part] of current.parts.entries()) {
    if (part === "running" && !indexed.pins[index]) starts.push(index);
    if (indexed.pins[index] && (part === "blocked" || part === "ready")) return invalid();
    const saved = indexed.ends[index];
    if (typeof part === "object" && part.outcome === "skipped" && saved === null) await skip(index);
    else if (saved && (typeof part === "string" || saved.outcome !== part.outcome)) return invalid();
  }
  return { ...current, starts };
}

export async function pinIndexedDelegation(
  context: ProjectContext,
  writerRunId: Published["runId"],
  counts: Pick<DelegationProgress, "helpers" | "round">,
  start: { index: number; runId: Part["runId"]; head: Start },
) {
  const pin = structuredClone(start);
  const request = await readTogether(context, (read) => read.delegation(writerRunId));
  if (!request?.indexed) return invalid();
  if (!request.indexed.pins[pin.index]) {
    const { starts } = await recoverIndexedDelegation(request, counts, (index) =>
      recordIndexedDelegation(context, request, { index, end: { outcome: "skipped" } }),
    );
    // A committed order is a prefix of every later one. The machine keeps a chosen part running
    // until its own end, which requires a pin. A competing pin is checked by storage on replay.
    if (!starts.includes(pin.index)) return invalid();
  }
  await recordIndexedDelegation(context, request, pin);
}

/** A retry after storing the end but before storing all its skips repeats exactly that suffix. */
async function finishPart(context: ProjectContext, request: Published, progress: DelegationProgress, part: Part) {
  const { identity, plan, head, ends, decision } = request;
  const { index } = part;
  if (decision?.reason !== "accepted" || index >= plan.parts.length || index > ends.length) return invalid();
  const { helpers, round } = progress;
  const prior = ends.slice(0, index);
  const end = await readTogether(context, (read) => partEnd(read, request, part, decision.provider));
  const last = prior.findLast((e) => e.outcome === "done" && e.head);
  const start = last?.outcome === "done" && last.head ? last.head : head;
  const next = move(
    { tag: "helping", helpers, round, identity, plan, head: start, decision, ends: prior },
    { type: "part_ended", index, round, end },
  );
  if (next.tag !== "helping" && next.tag !== "closing") return invalid();
  for (const [offset, value] of next.ends.slice(index).entries())
    await recordDelegationEnd(context, request, index + offset, value);
  return next.ends.length;
}

/** Follow dependencies through report-only parts too. Only committed changes enter the union. */
export async function selectHelperStart(
  { head, plan, indexed }: Pick<Published, "head" | "plan"> & { indexed: Pick<Indexed, "pins" | "ends"> },
  target: number | undefined,
  compose: (changes: Contribution[]) => ReturnType<Compose>,
): Promise<Start> {
  const selected = new Set<number>();
  function include(index: number) {
    if (selected.has(index)) return;
    const part = plan.parts[index];
    if (!part || indexed.ends[index]?.outcome !== "done") return invalid();
    selected.add(index);
    for (const dep of part.dependsOn ?? []) include(dep);
  }
  if (target === undefined) {
    for (const [i, end] of indexed.ends.entries()) {
      if (!end) return invalid();
      if (end.outcome === "done") include(i);
    }
  } else {
    const part = plan.parts[target];
    if (!part) return invalid();
    for (const dep of part.dependsOn ?? []) include(dep);
  }
  const changes: Contribution[] = [];
  for (const [index, end] of indexed.ends.entries()) {
    if (!selected.has(index) || end?.outcome !== "done" || !end.head) continue;
    const pin = indexed.pins[index];
    if (!pin || !end.head.journalId) return invalid();
    changes.push({
      index,
      startHead: pin.head.headRevision,
      headRevision: end.head.headRevision,
      journalId: end.head.journalId,
    });
  }
  if (!changes.length) return head;
  const result = await compose(changes);
  if ("reason" in result) return refused(result.reason);
  return result;
}

function refused(reason: string): never {
  throw ApplicationFailure.nonRetryable(`composition_refused:${reason}`, "invalid_request", { reason });
}

async function indexedNext(
  context: ProjectContext,
  request: Published,
  progress: IndexedDelegationProgress,
  provider: string,
  compose: Compose | undefined,
): Promise<IndexedDelegationNext> {
  const { batch } = progress;
  const { runId: writerRunId, itemId, traversalId, decision, profileId, plan } = request;
  if (request.replaced || !request.indexed || !decision || !profileId) return invalid();
  if (decision.reason !== "accepted") return batch ? invalid() : { variant: "alone", provider, profileId };
  if (decision.provider !== provider) return invalid();
  const { timeLimitMs } = decision;
  const count = plan.parts.length;
  const counts = batch ? progress : { round: progress.round + 1, helpers: progress.helpers + count };
  const { after, parts } = batch ?? { after: 0, parts: [] };
  const { order, pins, width } = request.indexed;
  if (after > order.length || new Set(parts.map((p) => p.index)).size !== parts.length) return invalid();
  const before = batch && schedule(request, counts, after);
  for (const [offset, part] of parts.entries()) {
    const { index, runId } = part;
    if (
      before?.parts[index] !== "running" ||
      pins[index]?.runId !== runId ||
      (after + offset < order.length && order[after + offset] !== index)
    )
      return invalid();
    const end = await readTogether(context, (read) => partEnd(read, request, part, provider));
    await recordIndexedDelegation(context, request, { index, runId, end });
  }
  const saved = await readTogether(context, (read) => read.delegation(writerRunId));
  if (!saved?.indexed || saved.replaced || parts.some((p, i) => saved.indexed?.order[after + i] !== p.index))
    return invalid();
  const { indexed } = saved;
  const current = await recoverIndexedDelegation(saved, counts, (index) =>
    recordIndexedDelegation(context, saved, { index, end: { outcome: "skipped" } }),
  );
  // Replay the caller's prefix even when its reply was lost after only some pins committed.
  const through = after + parts.length;
  const next = through === indexed.order.length ? current : schedule(saved, counts, through);
  async function pin(index?: number) {
    const prior = index === undefined ? indexed.closing : indexed.pins[index];
    if (prior) return prior.runId;
    const runId = `run-${digest([writerRunId, index ?? "closing"]).slice(7)}`;
    if (!validateRunId(runId)) return invalid();
    const head = await selectHelperStart({ ...request, indexed }, index, async (changes) => {
      if (indexed.compositionRefusal) return { reason: indexed.compositionRefusal };
      if (!compose) return invalid();
      const result = await compose({
        itemId,
        traversalId,
        writerRunId,
        planDigest: request.inputDigest,
        writer: request.head,
        labels: request.labels,
        contributions: changes,
      });
      if ("reason" in result) {
        await recordIndexedDelegation(context, request, {
          compositionRefusal: result.reason,
          target: index ?? "closing",
        });
        const winner = await readTogether(context, (read) => read.delegation(writerRunId));
        const pinned = index === undefined ? winner?.indexed?.closing : winner?.indexed?.pins[index];
        if (pinned) return pinned.head;
        const reason = winner?.indexed?.compositionRefusal;
        if (!reason) throw new Error("Missing composition decision");
        return { reason };
      }
      return result;
    });
    try {
      if (index === undefined) await recordIndexedDelegation(context, request, { closing: { runId, head } });
      else await pinIndexedDelegation(context, writerRunId, counts, { index, runId, head });
    } catch (error) {
      if (error instanceof CompositionRefusal) return refused(error.reason);
      throw error;
    }
    return runId;
  }
  if (next.parts.every((p) => typeof p === "object"))
    return { variant: "closing", provider, profileId, runId: await pin() };
  const starts = [];
  for (const [index, state] of next.parts.entries())
    if (state === "running" && before?.parts[index] !== "running") starts.push({ index, runId: await pin(index) });
  return { variant: "helpers", provider, profileId, count, width, timeLimitMs, starts };
}

type Bindings = [
  context: ProjectContext,
  workTypes: readonly WorkTypePackEntry[],
  joinLabels: (left: Labels, right: Labels) => Labels,
];
export function advanceDelegation(
  ...args: [...Bindings, DelegationProgress, boolean | undefined]
): Promise<DelegationNext>;
export function advanceDelegation(
  ...args: [...Bindings, IndexedDelegationProgress, boolean | undefined, Compose | undefined]
): Promise<IndexedDelegationNext>;
export async function advanceDelegation(
  context: ProjectContext,
  workTypes: readonly WorkTypePackEntry[],
  joinLabels: (left: Labels, right: Labels) => Labels,
  progress: DelegationProgress | IndexedDelegationProgress,
  helpersOn = false,
  compose?: Compose,
): Promise<DelegationNext | IndexedDelegationNext> {
  const indexed = "mode" in progress ? progress : undefined;
  const part = "part" in progress ? progress.part : undefined;
  const { itemId, traversalId, writerRunId: runId, assignmentId, round, helpers } = progress;
  const { writer, request, journalId, workType } = await readTogether(context, async (read) => {
    const work = await read.work(itemId);
    if (work?.traversal?.traversalId !== traversalId || work.traversal.stageId !== "implement") return invalid();
    const writer = work.runs.find((r) => r.runId === runId);
    if (writer?.phase !== "completed" || writer.assignmentId !== assignmentId) return invalid();
    const request = await read.delegation(runId);
    if (!request && round > 0) {
      // A closing run cannot turn an incomplete round, or an ordinary pass, into a stage final.
      let decisions = 0;
      let closing = false;
      let refused = false;
      for (const prior of work.runs) {
        if (prior.assignmentId !== assignmentId || prior.runId === runId || prior.phase !== "completed") continue;
        const published = await read.delegation(prior.runId);
        if (!published || published.replaced) continue;
        const { decision, plan, ends } = published;
        if (!decision || !!indexed !== !!published.indexed) return invalid();
        if (decision.reason === "accepted") {
          if (published.indexed) {
            if (!published.indexed.complete || !published.indexed.closing) return invalid();
            if (published.indexed.closing.runId === runId) closing = true;
          } else if (ends.length !== plan.parts.length) return invalid();
        } else refused = true;
        decisions++;
      }
      if (decisions !== round || (indexed && (indexed.alone ? !refused : !closing))) return invalid();
    }
    return {
      writer,
      request,
      journalId: await read.runResult(runId),
      workType: workTypes.find((w) => w.definition.typeId === work.item?.workType),
    };
  });
  if (!request) {
    if (part || indexed?.batch) return invalid();
    if (round > 0 && writer.headRevision && journalId) {
      await recordStageFinal(
        context,
        { itemId, traversalId, runId, headRevision: writer.headRevision, journalId },
        { joinLabels },
      );
    }
    return { variant: "done" };
  }
  if (!request.completed || request.replaced || !workType || progress.alone) return invalid();
  const { provider } = writer;
  const { identity, plan, head, profileId } = request;
  if (!profileId) throw ApplicationFailure.nonRetryable("Missing writer assembly profile", "invalid_request");
  const count = plan.parts.length;
  if (request.decision && !!indexed !== !!request.indexed) return invalid();
  if (indexed && request.indexed) return indexedNext(context, request, indexed, provider, compose);
  if (indexed?.batch) return invalid();
  if (part) {
    if (request.decision?.reason !== "accepted" || request.decision.provider !== provider) return invalid();
    const index = await finishPart(context, request, progress, part);
    return index === count
      ? { variant: "closing", provider, profileId }
      : { variant: "helper", provider, profileId, index, count, timeLimitMs: request.decision.timeLimitMs };
  }
  const runtime = await readStageRuntime(context, itemId, traversalId);
  if (!runtime) return invalid();
  const snapshot = await readTogether(context, (read) => read.settingsSnapshotByRef(runtime.settingsSnapshotRef));
  if (!snapshot) return invalid();
  const { values } = snapshot;
  const bindings = values["project.bindings.{role}"];
  const profiles = values["user.model_profiles.{id}"];
  if (profiles[profileId]?.provider !== provider) return invalid();
  const exact = { provider, profileId };
  let decision = request.decision;
  if (!decision) {
    const { spend, writers } = await readTogether(context, async (read) => {
      const attempts = await read.itemSpendAttempts(itemId);
      const known = attempts.some((a) => a.runId === runId) && attempts.every((a) => a.counts);
      // The route forgets both old implementations and old reviews. Only passes of this writer count.
      const passes = new Set([traversalId, ...attempts.filter((a) => a.stageId === null).map((a) => a.traversalId)]);
      const writers = new Set<string>();
      for (const pass of passes) {
        const runs = await read.traversalRuns(itemId, pass);
        if (!runs.some((r) => r.assignmentId === assignmentId)) continue;
        for (const r of runs) if (r.phase === "completed" && r.headRevision) writers.add(r.provider);
      }
      return { spend: known ? ("available" as const) : ("unknown" as const), writers: [...writers] };
    });
    const reviewers = bindings.validator?.chain.flatMap((id) => profiles[id]?.provider ?? []) ?? [];
    const admission = move(
      { tag: "writing", helpers, round },
      {
        type: "request",
        round,
        identity,
        plan,
        head,
        facts: {
          settings: { ...delegationDefaults, enabled: helpersOn },
          stageId: "implement",
          workType,
          role: "writer",
          depth: 0,
          remainingMs: progress.remainingMs,
          spend,
          providers: [provider, ...reviewers],
          writers,
          writer: provider,
          helper: provider,
        },
      },
    );
    if (admission.tag !== "admitting") return invalid();
    if (indexed) {
      await recordIndexedDelegation(context, request, {
        mode: indexed.mode,
        width:
          admission.decision.reason === "accepted"
            ? await readTogether(context, (read) => read.helperWidth(runId, count))
            : 1,
        decision: admission.decision,
      });
      const saved = await readTogether(context, (read) => read.delegation(runId));
      if (!saved) return invalid();
      return indexedNext(context, saved, indexed, provider, compose);
    }
    decision = await recordDelegationDecision(context, request, admission.decision);
  }
  if (decision.reason !== "accepted") return { variant: "alone", ...exact };
  if (decision.provider !== provider) return invalid();
  return { variant: "helper", ...exact, index: 0, count, timeLimitMs: decision.timeLimitMs };
}
