import { isDeepStrictEqual } from "node:util";
import * as C from "@acharapakha/factory-contracts";
import { digest, type JsonValue } from "@acharapakha/factory-contracts/digest";
import type { Result } from "@acharapakha/factory-contracts/kernel";
import type { ProjectContext } from "../bindings.ts";
import { UpdateBegun } from "../errors.ts";
import { releaseLostRun } from "../statements/capacity.ts";
import { binding, labelSources } from "../statements/channel.ts";
import { abandonReserved, heldForOwner } from "../statements/lost-items.ts";
import * as sql from "../statements/runs.ts";
import type { Tx } from "../transaction.ts";
import { priorAnswer, recordActivityWith, repository } from "./activity.ts";
import type { LedgerEntry } from "./evidence.ts";
import { closeHandoff, keepQuestion } from "./handoffs.ts";
import { conflict, invalid, stale, superseded } from "./refusal.ts";

type FenceState = { tag: "live"; fence: C.Fence } | { tag: "terminal"; fence: C.Fence };
type FenceEvent =
  | { type: "fence_new_attempt"; attemptId: C.AttemptId }
  | { type: "fence_stop" }
  | { type: "successor_created" }
  | { type: "fence_revoke"; reason: C.FenceReason };
type Prior = { tag: "reserved"; turn: C.LogicalTurn; fence: C.Fence };
type TurnEvent =
  | { type: C.TurnAbandonEvent }
  | { type: "adopt_native_resume" | "adopt_completed_journal"; fence: C.Fence }
  | { type: "commit"; fence: C.Fence; current: FenceState; digest: C.Digest };
export interface TurnRules {
  logicalTurnTransition(
    state: Prior,
    event: TurnEvent,
  ): Result<{ state: { tag: "reserved" | "committed" } | { tag: "abandoned"; reason: C.TurnAbandonEvent } }, unknown>;
}
interface RecoveryRules extends TurnRules {
  recoveryPlan(
    journal: { status: "missing" } | { status: "completed"; turn: C.LogicalTurn },
    session: { current: FenceState; bump: sql.Bump; predecessorId: null; native: "gone" | "resumable" },
    state: Prior,
    capabilities: { nativeResumeAcrossRuns: false },
  ): Result<{ action: string; continuation?: string | null }, unknown>;
}
interface FenceRules {
  runFenceTransition(
    state: FenceState,
    event: FenceEvent,
  ): Result<{ state: FenceState; effects: readonly { type: string }[] }, unknown>;
}
export interface LabelRules {
  joinLabels(a: C.Labels, b: C.Labels): C.Labels;
}
/** Adds what the run, its assignment and its item have received. Holds the label lock until the transaction ends. */
export async function joinedLabels(tx: Tx, runId: C.RunId, own: C.Labels, joinLabels: LabelRules["joinLabels"]) {
  return (await tx.query(labelSources, runId)).reduce((a, b) => joinLabels(a, b), own);
}
export function json(value: unknown): JsonValue {
  if (value === null || typeof value === "string" || typeof value === "number" || typeof value === "boolean")
    return value;
  if (Array.isArray(value)) return value.map(json);
  if (typeof value === "object") return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, json(v)]));
  invalid("Invalid JSON");
}
export const bytes = (value: C.Digest) => Buffer.from(value.slice(7), "hex");
export const execution = (f: C.Fence) => [f.runId, f.generation, f.attemptId] as const;
export const key = (t: C.LogicalTurn) => [t.assignmentId, t.logicalTurnSeq] as const;

export async function isLive(tx: Tx, fence: C.Fence, exclusive = false) {
  if (!C.validateFence(fence)) return undefined;
  const [stored] = await tx.query(exclusive ? sql.lockFence : sql.shareFence, fence.runId);
  return stored?.active && !stored.terminal && isDeepStrictEqual(stored.fence, fence) ? stored : undefined;
}
export async function assertFence(tx: Tx, fence: C.Fence, exclusive = false) {
  return (await isLive(tx, fence, exclusive)) ?? superseded();
}
function event(request: C.AttemptRequest): FenceEvent {
  switch (request.variant) {
    case "new_attempt":
      return { type: "fence_new_attempt", attemptId: request.attemptId };
    case "stop":
      return { type: "fence_stop" };
    case "fence":
      return { type: "fence_revoke", reason: request.fenceReason };
    case "successor":
      return { type: "successor_created" };
  }
}
const activity = recordActivityWith((tx, project) => ({
  async bump(request: C.AttemptRequest, runs: FenceRules) {
    const { runId } = request;
    await tx.query(sql.lockCreation, JSON.stringify([project, runId]));
    const [prior] = await tx.query(sql.lockFence, runId);
    if (prior?.ended && request.variant === "new_attempt") superseded("the run has ended");
    if (prior?.fence.generation === 0 && request.variant !== "new_attempt") superseded();
    if (!prior) {
      if (request.variant !== "new_attempt") superseded();
      if (!(await tx.query(sql.insertAttempt, project, runId, 1, request.attemptId))[0]) conflict();
      await tx.query(sql.firstFence, project, runId, request.attemptId);
      return { runId, attemptId: request.attemptId, generation: 1 };
    }
    const next = runs.runFenceTransition(
      { tag: prior.terminal ? "terminal" : "live", fence: prior.fence },
      event(request),
    );
    if (!next.ok) superseded();
    const [effect] = next.value.effects;
    if (effect?.type !== "record_fence_bump") throw new Error("Missing fence bump");
    if (!("reason" in effect) || typeof effect.reason !== "string") throw new Error("Missing fence reason");
    const { reason } = effect;
    const { fence } = next.value.state;
    const attempt = request.variant === "new_attempt" ? request.attemptId : null;
    if (attempt && !(await tx.query(sql.insertAttempt, project, ...execution(fence)))[0]) conflict();
    const [generation] = await tx.query(
      sql.advanceFence,
      runId,
      prior.fence.generation,
      attempt,
      reason,
      next.value.state.tag === "terminal",
    );
    if (generation !== fence.generation) superseded();
    // A later attempt's agent can still leave its own.
    if (!attempt) await closeHandoff(tx, runId);
    return fence;
  },
  async current({ runId, fromState }: C.RunTransitionRequest) {
    // A command can end a run before its first attempt. The row then holds generation zero and no attempt.
    if (fromState === "requested") {
      await tx.query(sql.lockCreation, JSON.stringify([project, runId]));
      await tx.query(sql.openRun, project, runId);
    }
    await tx.query(sql.lockFence, runId);
    // The lock makes this second read see the turn of the last writer.
    const [run] = await tx.query(sql.readRun, runId);
    if (!run || run.terminal || run.state.tag !== fromState) stale();
    return run;
  },
  async transition(runId: C.RunId, to: sql.StoredRunState) {
    const receipt = (await tx.query(sql.transition, runId, JSON.stringify(to)))[0] ?? stale();
    // An ended run keeps its fence, so the gateway would go on accepting its token.
    if (sql.hasEnded(to)) {
      await tx.query(sql.endTokens, runId);
      await closeHandoff(tx, runId);
    }
    return receipt;
  },
  labels(runId: C.RunId, own: C.Labels, { joinLabels }: LabelRules) {
    return joinedLabels(tx, runId, own, joinLabels);
  },
}));

export async function fenceAttempt(ctx: ProjectContext, input: C.AttemptRequest, runs: FenceRules): Promise<C.Fence> {
  const request = structuredClone(input);
  if (!C.validateAttemptRequest(request) || request.projectId !== ctx.projectId) invalid("attempt");
  const result = await activity(
    ctx,
    {
      workflowId: `fence/${request.requestId}`,
      effectSeq: 0,
      operation: "session.fenceAttempt.v1",
      input: json(request),
    },
    async ({ area }) => ({ result: json(await area.bump(request, runs)) }),
  );
  if (!C.validateFence(result)) throw new Error("Invalid fence result");
  return result;
}

type RunFact = Omit<Extract<LedgerEntry, { eventId: string }>, "aggregate" | "body" | "inputs" | "labelCursor">;

/**
 * An identical request returns its stored receipt first, without calling `decide`. For a new request `decide` sees
 * the locked state and the reserved turn, and names the machine's event. It leaves the event out when the machine
 * took none, which only a request with equal states may do.
 */
export async function recordRunTransition<E>(
  ctx: ProjectContext,
  input: C.RunTransitionRequest,
  decide: (state: sql.StoredRunState, reserved: sql.ReservedTurn | null) => { event?: E },
  rules: LabelRules & {
    runTransition(state: sql.StoredRunState, event: E): Result<{ state: sql.StoredRunState }, unknown>;
  },
  fact: RunFact,
): Promise<C.RunTransitionReceipt> {
  const request = structuredClone(input);
  const { runId, toState } = request;
  const schemaId = "urn:factory:session:RunTransitionRequest:1";
  if (
    !C.validateContract(schemaId, request).ok ||
    request.projectId !== ctx.projectId ||
    request.workflowId !== `run/${runId}`
  )
    invalid("run transition");
  const source = structuredClone(fact);
  const result = await activity(ctx, transitionIdentity(request), async ({ area, labelCursor }) => {
    const run = await area.current(request);
    const { event } = decide(run.state, run.turn);
    const next = event === undefined ? undefined : rules.runTransition(run.state, event);
    // The machine refused the event or took none. The fact is kept and the state stays.
    const to = next?.ok ? next.value.state : run.state;
    if (to.tag !== toState || to.runId !== runId) invalid("run transition");
    if (run.fence.generation === 0 && !["requested", "stopped", "cancelled"].includes(toState))
      stale("the run has no attempt");
    const receipt = await area.transition(runId, to);
    const labels = await area.labels(runId, source.labels, rules);
    const entry: LedgerEntry = {
      ...source,
      aggregate: { kind: "run", id: runId },
      inputs: [],
      labelCursor: await labelCursor(),
      labels,
      provenance: { ...source.provenance, labels: rules.joinLabels(source.provenance.labels, labels) },
      body: {
        variant: "fact",
        factType: "run.transition",
        subjectId: runId,
        statement: JSON.stringify(event ?? null),
        data: { schemaId, value: { ...request } },
        evidence: [],
      },
    };
    return { result: json(receipt), entries: [entry] };
  });
  if (!C.validateRunTransitionReceipt(result)) throw new Error("Invalid run transition receipt");
  return result;
}

const transitionIdentity = (request: C.RunTransitionRequest) => ({
  workflowId: request.workflowId,
  effectSeq: request.effectSeq,
  operation: "session.recordTransition.v1",
  input: json(request),
});
/** The receipt of an identical earlier call. A caller asks for it before it looks up facts, which may be gone. */
export async function readRunTransition(ctx: ProjectContext, input: C.RunTransitionRequest) {
  const request = structuredClone(input);
  if (!C.validateRunTransitionRequest(request) || request.projectId !== ctx.projectId) invalid("run transition");
  const receipt = await repository(ctx).run((tx) => priorAnswer(tx, transitionIdentity(request)));
  if (receipt !== undefined && !C.validateRunTransitionReceipt(receipt))
    throw new Error("Invalid run transition receipt");
  return receipt;
}
/** The committed turn of the run that a checkpoint or result reference names. It never changes again. */
export async function readCommittedTurn(ctx: ProjectContext, runId: C.RunId, reference: string) {
  if (!C.validateRunId(runId) || !C.validateId(reference)) invalid("checkpoint");
  return repository(ctx).run(async (tx) => (await tx.query(sql.committedTurn, runId, reference))[0]);
}

/** The full machine state, the fence with the reason of its last bump, and the turn the run still holds. */
export async function readRunState(ctx: ProjectContext, runId: C.RunId) {
  if (!C.validateRunId(runId)) invalid("run");
  return repository(ctx).run(async (tx) => (await tx.query(sql.readRun, runId))[0]);
}

/** A sealed turn takes no new input, but its binding can still be read for the commit. */
export async function reserved(
  tx: Tx,
  project: string,
  t: C.LogicalTurn,
  fence: C.Fence,
  { shared = false, sealed = false, running = false } = {},
) {
  if (t.projectId !== project || !C.validateLogicalTurn(t)) superseded();
  const current = await assertFence(tx, fence);
  if (running && current.ended) superseded("the run has ended");
  const [row] = await tx.query(shared ? sql.shareTurn : sql.lockTurn, ...key(t));
  if (!row || row.reason || row.committed || !isDeepStrictEqual(row.fence, fence) || (row.sealed && !sealed))
    superseded();
  return row;
}

async function take(tx: Tx, request: C.TurnReservationRequest, runs: RecoveryRules, journal?: C.JournalRef) {
  const { projectId, assignmentId, adoption, fence } = request;
  const current = await assertFence(tx, fence);
  if (current.ended) superseded("the run has ended");
  if (!adoption) {
    if (!(await tx.query(sql.eligible, ...execution(fence), assignmentId))[0]) superseded();
    await tx.query(sql.releaseEndedTurn, assignmentId);
    const [logicalTurnSeq] = await tx.query(
      sql.reserve,
      projectId,
      assignmentId,
      ...execution(fence),
      JSON.stringify([fence]),
    );
    if (logicalTurnSeq === undefined) conflict("turn_already_reserved");
    return { projectId, assignmentId, logicalTurnSeq };
  }
  const { turn, priorFence, variant } = adoption;
  if (turn.projectId !== projectId || turn.assignmentId !== assignmentId || priorFence.runId !== fence.runId)
    superseded();
  const [row] = await tx.query(sql.lockTurn, ...key(turn));
  if (!row || row.committed || row.reason || !isDeepStrictEqual(row.fence, priorFence)) superseded();
  const state = { tag: "reserved", turn, fence: row.fence } as const;
  const sealed = adoption.variant === "adopt_completed_journal";
  let completionHash: Buffer | null = null;
  if (sealed) {
    const [bound] = await tx.query(binding, ...key(turn));
    if (
      !C.validateJournalRef(journal) ||
      !C.validateContract("urn:factory:session:JournalRef:1", journal).ok ||
      journal.variant !== "found" ||
      journal.phase !== "completed" ||
      !bound ||
      bound.batch.variant === "empty" ||
      bound.batch.batchId !== journal.batchId ||
      journal.projectId !== projectId ||
      journal.runId !== fence.runId ||
      !isDeepStrictEqual(journal.logicalTurn, turn) ||
      !(row.sealed ? row.lineage : [row.fence]).some((f) => isDeepStrictEqual(journal.fence, f)) ||
      journal.digest !== adoption.journalDigest ||
      journal.result?.variant !== "completed"
    )
      invalid("completion journal");
    const seal = digest(json(journal.result));
    // A later attempt may take the same sealed result again, never another one.
    if (row.sealed && row.sealed !== seal) invalid("completion journal");
    completionHash = bytes(seal);
  } else if (
    row.sealed ||
    !(await tx.query(sql.nativeContinuity, fence.runId, priorFence.generation, fence.generation))[0]
  )
    invalid("Missing native continuity");
  const plan = runs.recoveryPlan(
    sealed ? { status: "completed", turn } : { status: "missing" },
    {
      current: { tag: "live", fence },
      bump: current.reason,
      predecessorId: null,
      native: sealed ? "gone" : "resumable",
    },
    state,
    { nativeResumeAcrossRuns: false },
  );
  if (
    !plan.ok ||
    plan.value.action === "committed" ||
    plan.value.continuation !== variant ||
    !runs.logicalTurnTransition(state, { type: variant, fence }).ok
  )
    superseded();
  if (
    !(
      await tx.query(
        sql.adopt,
        ...key(turn),
        fence.generation,
        fence.attemptId,
        JSON.stringify([...row.lineage, fence]),
        completionHash,
      )
    )[0]
  )
    superseded();
  return turn;
}

export function readAgentRecords(ctx: ProjectContext, present: readonly string[]) {
  return repository(ctx).run((tx) => tx.query(sql.agentRecords, present));
}

/** The comparison confirmed closure and the host gave back its resources. A changed record wins. */
export function releaseLostAgent(
  ctx: ProjectContext,
  candidate: { itemId: string; runId: C.RunId; generation: number; revision: number },
) {
  const { runId, generation, revision } = candidate;
  return repository(ctx).run(async (tx) => {
    const [held] = await tx.query(sql.lockFence, runId);
    if (!held || held.fence.generation !== generation) return false;
    const [current] = await tx.query(sql.readRun, runId);
    if (current?.revision !== revision) return false;
    if (held.state.tag === "stopped" || held.state.tag === "awaiting_approval") return false;
    if (
      (held.state.tag === "awaiting_input" || held.state.tag === "idle") &&
      (await tx.query(heldForOwner, candidate.itemId, [runId])).length
    )
      return false;
    if (held.active) {
      const [next] = await tx.query(sql.advanceFence, runId, generation, null, "stop", held.terminal);
      if (next !== generation + 1) superseded();
    }
    if (!held.ended) {
      const end = { tag: "failed", runId, reason: "recovery_exhausted" };
      if (!(await tx.query(sql.transition, runId, JSON.stringify(end)))[0]) stale();
    }
    await tx.query(sql.endTokens, runId);
    await tx.query(abandonReserved, runId);
    await tx.query(releaseLostRun, runId);
    await closeHandoff(tx, runId);
    return true;
  });
}

async function priorReservation(tx: Tx, request: C.TurnReservationRequest) {
  const [prior] = await tx.query(sql.reservation, request.requestId);
  if (!prior) return undefined;
  await assertFence(tx, request.fence);
  if (!isDeepStrictEqual(prior.request, request)) conflict();
  return prior.turn;
}
/** The turn of an identical earlier reservation. A caller asks for it before it reads the proof, which may be gone. */
export async function readReservation(ctx: ProjectContext, input: C.TurnReservationRequest) {
  const request = structuredClone(input);
  if (!C.validateTurnReservationRequest(request) || request.projectId !== ctx.projectId) invalid("reservation");
  return repository(ctx).run((tx) => priorReservation(tx, request));
}

/** A turn of the live run, whichever of its attempts holds it. */
async function held(tx: Tx, project: string, turn: C.LogicalTurn, fence: C.Fence) {
  if (turn.projectId !== project) superseded();
  await assertFence(tx, fence);
  const [row] = await tx.query(sql.shareTurn, ...key(turn));
  if (!row || row.fence.runId !== fence.runId) superseded();
  return row;
}
/** The attempt that wrote the turn's journal and, once a later attempt adopted it, the digest of its completion. */
export async function readTurnSeal(ctx: ProjectContext, input: C.BatchRequest) {
  const request = structuredClone(input);
  if (!C.validateBatchRequest(request)) invalid("turn");
  return repository(ctx).run(async (tx) => {
    const { lineage, sealed } = await held(tx, ctx.projectId, request.logicalTurn, request.fence);
    // Later attempts only adopt what the first one sealed.
    const [writer] = lineage;
    if (!writer) throw new Error("Invalid turn");
    return { writer, sealed };
  });
}
/** The item a run works for. Undefined before the run's first session is assembled. */
export async function readRunItem(ctx: ProjectContext, runId: C.RunId) {
  if (!C.validateRunId(runId)) invalid("run");
  return repository(ctx).run(async (tx) => (await tx.query(sql.itemOfRun, runId))[0]);
}
/** Records the host's decision only for an attempt that held this turn. */
export async function recordRunConversation(
  ctx: ProjectContext,
  { logicalTurn, fence }: C.BatchRequest,
  decision: NonNullable<C.RunConversation>,
) {
  if (
    !C.validateLogicalTurn(logicalTurn) ||
    !C.validateFence(fence) ||
    !C.validateRunConversation(decision) ||
    decision === null
  )
    invalid("conversation decision");
  if (logicalTurn.projectId !== ctx.projectId) superseded();
  await repository(ctx).run(async (tx) => {
    const { projectId, assignmentId, logicalTurnSeq } = logicalTurn;
    const { runId, generation, attemptId } = fence;
    if (
      !(
        await tx.query(
          sql.saveRunConversation,
          projectId,
          runId,
          assignmentId,
          logicalTurnSeq,
          generation,
          attemptId,
          decision,
        )
      )[0]
    )
      superseded();
  });
}

/** Stores what one attempt at a turn used. A repeat keeps the first numbers. An attempt that never held the turn is refused. */
export async function recordTurnUsage(ctx: ProjectContext, usage: sql.TurnUsage): Promise<void> {
  const { runId, generation, turn, newInputTokens, cachedInputTokens, outputTokens, cacheWriteTokens, atMost } = usage;
  const numbers = [generation, turn, newInputTokens, cachedInputTokens, outputTokens] as const;
  if (
    !C.validateRunId(runId) ||
    (atMost !== undefined && typeof atMost !== "boolean") ||
    (cacheWriteTokens !== undefined &&
      (!Number.isSafeInteger(cacheWriteTokens) || cacheWriteTokens < 0 || cacheWriteTokens > newInputTokens)) ||
    !numbers.every((n) => Number.isSafeInteger(n) && n >= 0 && n <= C.MAX_TURN_USAGE_COUNT)
  )
    invalid("usage");
  await repository(ctx).run(async (tx) => {
    // Its numbers would stay, and the attempt that does hold the turn could no longer store its own.
    if (!(await tx.query(sql.heldTurn, runId, generation, turn))[0]) superseded();
    await tx.query(sql.saveUsage, ctx.projectId, runId, ...numbers, cacheWriteTokens ?? null, atMost === true);
  });
}
/** Stores what a short question of a turn left. Like usage it is taken after the run was stopped, too. */
export async function saveQuestion(
  ctx: ProjectContext,
  { logicalTurn, fence }: C.BatchRequest,
  question: C.TurnHandoffs["questions"][number],
  running: boolean,
  { joinLabels }: LabelRules,
): Promise<void> {
  if (!C.validateFence(fence) || !C.validateTurnHandoffs({ programStart: "start", questions: [question] }))
    invalid("question");
  await repository(ctx).run(async (tx) => {
    const { runId, generation } = fence;
    if (!(await tx.query(sql.heldTurn, runId, generation, logicalTurn.logicalTurnSeq))[0]) superseded();
    const [itemId] = await tx.query(sql.itemOfRun, runId);
    if (!itemId) return;
    const own = { untrusted: true, uSources: [runId], sensitive: false, sSources: [] };
    const labels = await joinedLabels(tx, runId, own, joinLabels);
    await keepQuestion(tx, { projectId: ctx.projectId, itemId, fence }, question, labels, running);
  });
}
/** The runs among these whose item has ended. A run that isn't stored is not among them. */
export async function readEndedRuns(ctx: ProjectContext, runIds: readonly string[], cutoff?: Date) {
  const asked = [...runIds];
  if (asked.length > 100 || !asked.every((id) => C.validateRunId(id))) invalid("runs");
  const rows = await repository(ctx).run((tx) => tx.query(sql.endedRuns, asked));
  // A missing end fact never proves that the retention period has passed.
  return rows.flatMap(({ runId, keepFrom }) =>
    !cutoff || keepFrom === undefined || (keepFrom && keepFrom <= cutoff) ? [runId] : [],
  );
}
/**
 * What the original attempt was given, read by a later attempt under its own live fence. `undefined` means only that
 * nothing was bound. An attempt that never held the turn, or that only adopted its sealed journal, is refused: no
 * journal is stored under it, and "missing" would make a finished turn run again.
 */
export async function readTurnOrigin(ctx: ProjectContext, input: C.JournalRequest) {
  const request = structuredClone(input);
  const { projectId, runId, logicalTurn, originalAttemptId, fence } = request;
  if (!C.validateJournalRequest(request) || projectId !== ctx.projectId || runId !== fence.runId) invalid("journal");
  return repository(ctx).run(async (tx) => {
    const { lineage, sealed } = await held(tx, projectId, logicalTurn, fence);
    if (!(sealed ? lineage.slice(0, 1) : lineage).some((f) => f.attemptId === originalAttemptId)) superseded();
    const [found] = await tx.query(binding, ...key(logicalTurn));
    if (!found) return undefined;
    const { batch, objectiveDigest: turnContentDigest } = found;
    if (batch.variant === "empty" || !turnContentDigest) return undefined;
    return { batchId: batch.batchId, turnContentDigest };
  });
}

export async function reserveTurn(
  ctx: ProjectContext,
  input: C.TurnReservationRequest,
  runs: RecoveryRules,
  proof?: C.JournalRef,
) {
  const request = structuredClone(input);
  const journal = structuredClone(proof);
  if (
    !C.validateContract("urn:factory:session:TurnReservationRequest:1", request).ok ||
    request.projectId !== ctx.projectId
  )
    invalid("reservation");
  return repository(ctx).run(async (tx) => {
    await tx.query(sql.lockCreation, JSON.stringify([ctx.projectId, "reservation", request.requestId]));
    const prior = await priorReservation(tx, request);
    if (prior) return prior;
    // A slot granted before the update began can come this far after it. A finished turn that is only adopted runs nothing.
    if (!request.adoption && repository(ctx).updateBegun()) throw new UpdateBegun();
    const turn = await take(tx, request, runs, journal);
    if (!C.validateLogicalTurn(turn)) throw new Error("Invalid logical turn");
    await tx.query(sql.rememberReservation, ctx.projectId, request.requestId, ...key(turn), JSON.stringify(request));
    return turn;
  });
}

export async function abandonTurn(
  ctx: ProjectContext,
  input: C.TurnAbandonRequest,
  runs: TurnRules,
): Promise<C.TurnAbandonDisposition> {
  const request = structuredClone(input);
  const { logicalTurn, fence, event } = request;
  if (!C.validateTurnAbandonRequest(request) || logicalTurn.projectId !== ctx.projectId) superseded();
  if (request.notLaunched && event !== "nothing_presented") invalid("turn abandonment");
  return repository(ctx).run(async (tx) => {
    const [current] = await tx.query(sql.shareFence, fence.runId);
    if (!current) superseded();
    const [row] = await tx.query(sql.lockTurn, ...key(logicalTurn));
    if (!row || !isDeepStrictEqual(row.fence, fence)) superseded();
    if (row.committed)
      return { variant: "already_committed", logicalTurn, checkpointId: row.committed.disposition.checkpointId };
    if (row.reason && row.reason !== event) conflict();
    if (!row.reason) {
      if (!isDeepStrictEqual(current.fence, fence)) {
        const cleanup =
          current.reason === "new_attempt"
            ? event === "fresh_rehydration" || event === "failover_fresh_session"
            : current.reason === "successor"
              ? event === "failover_fresh_session"
              : event === "stop_or_cancel";
        // Several bumps can pass before cleanup. The turn still names the only fence that held it.
        if ((!request.notLaunched && !cleanup) || current.fence.generation <= fence.generation) superseded();
      }
      const next = runs.logicalTurnTransition({ tag: "reserved", turn: logicalTurn, fence }, { type: event });
      if (
        !next.ok ||
        next.value.state.tag !== "abandoned" ||
        !(await tx.query(sql.abandon, ...key(logicalTurn), next.value.state.reason))[0]
      )
        superseded();
      // Only the first abandonment can establish non-launch, never a changed retry.
      if (request.notLaunched) await tx.query(sql.notLaunched, ...execution(fence), logicalTurn.logicalTurnSeq);
    }
    return { variant: "abandoned", logicalTurn, event };
  });
}
export async function readTurn(ctx: ProjectContext, input: C.ReadTurnRequest) {
  const request = structuredClone(input);
  if (!C.validateReadTurnRequest(request) || request.logicalTurn.projectId !== ctx.projectId) invalid("checkpoint");
  return repository(ctx).run(async (tx) => {
    const [row] = await tx.query(sql.readTurn, ...key(request.logicalTurn), request.checkpointId);
    if (!row?.committed) invalid("Checkpoint missing");
    return row.committed.outcome;
  });
}
