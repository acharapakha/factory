import type { DelegationNext, DelegationProgress, Labels, WorkTypePackEntry } from "@acharapakha/factory-contracts";
import {
  type DelegationEvent,
  type DelegationState,
  delegationDefaults,
  delegationTransition,
} from "@acharapakha/factory-domain/work";
import {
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

/** Rebuild this round from durable events only. Counts already include admission.
 * Repair skips beyond the ordered prefix. Return all selected indices still needing pins. */
export async function recoverIndexedDelegation(
  request: Pick<Published, "identity" | "plan" | "head" | "decision"> & {
    indexed?: Pick<NonNullable<Published["indexed"]>, "width" | "order" | "ends" | "pins">;
  },
  { helpers, round }: Pick<DelegationProgress, "helpers" | "round">,
  skip: (index: number) => Promise<void>,
) {
  const { identity, plan, head, decision, indexed } = request;
  if (!indexed || decision?.reason !== "accepted" || helpers < plan.parts.length || round < 1) return invalid();
  let state = move(
    { tag: "admitting", identity, plan, head, decision, helpers: helpers - plan.parts.length, round: round - 1 },
    { type: "decide", width: indexed.width },
  );
  for (const index of indexed.order) {
    const end = indexed.ends[index];
    if (!end || end.outcome === "skipped") return invalid();
    state = move(state, { type: "part_ended", index, end, round });
  }
  if ((state.tag !== "helping" && state.tag !== "closing") || !state.schedule) return invalid();
  const starts: number[] = [];
  for (const [index, part] of state.schedule.parts.entries()) {
    if (part === "running" && !indexed.pins[index]) starts.push(index);
    if (indexed.pins[index] && (part === "blocked" || part === "ready")) return invalid();
    const saved = indexed.ends[index];
    if (typeof part === "object" && part.outcome === "skipped" && saved === null) await skip(index);
    else if (saved && (typeof part === "string" || saved.outcome !== part.outcome)) return invalid();
  }
  return { ...state.schedule, starts };
}

export async function pinIndexedDelegation(
  context: ProjectContext,
  writerRunId: Published["runId"],
  counts: Pick<DelegationProgress, "helpers" | "round">,
  start: { index: number; runId: Part["runId"]; head: Published["head"] },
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

export async function advanceDelegation(
  context: ProjectContext,
  workTypes: readonly WorkTypePackEntry[],
  joinLabels: (left: Labels, right: Labels) => Labels,
  progress: DelegationProgress,
  helpersOn = false,
): Promise<DelegationNext> {
  const { itemId, traversalId, writerRunId: runId, assignmentId, round, helpers, part } = progress;
  const { writer, request, journalId, workType } = await readTogether(context, async (read) => {
    const work = await read.work(itemId);
    if (work?.traversal?.traversalId !== traversalId || work.traversal.stageId !== "implement") return invalid();
    const writer = work.runs.find((r) => r.runId === runId);
    if (writer?.phase !== "completed" || writer.assignmentId !== assignmentId) return invalid();
    const request = await read.delegation(runId);
    if (!request && round > 0) {
      // A closing run cannot turn an incomplete round, or an ordinary pass, into a stage final.
      let decisions = 0;
      for (const prior of work.runs) {
        if (prior.assignmentId !== assignmentId || prior.runId === runId || prior.phase !== "completed") continue;
        const published = await read.delegation(prior.runId);
        if (!published || published.replaced) continue;
        const { decision, plan, ends } = published;
        if (!decision || (decision.reason === "accepted" && ends.length !== plan.parts.length)) return invalid();
        decisions++;
      }
      if (decisions !== round) return invalid();
    }
    return {
      writer,
      request,
      journalId: await read.runResult(runId),
      workType: workTypes.find((w) => w.definition.typeId === work.item?.workType),
    };
  });
  if (!request) {
    if (part) return invalid();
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
    decision = await recordDelegationDecision(context, request, admission.decision);
  }
  if (decision.reason !== "accepted") return { variant: "alone", ...exact };
  if (decision.provider !== provider) return invalid();
  return { variant: "helper", ...exact, index: 0, count, timeLimitMs: decision.timeLimitMs };
}
