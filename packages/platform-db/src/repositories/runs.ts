import { isDeepStrictEqual } from "node:util";
import * as C from "@acharapakha/factory-contracts";
import { digest, type JsonValue } from "@acharapakha/factory-contracts/digest";
import type { Result } from "@acharapakha/factory-contracts/kernel";
import type { ProjectContext } from "../bindings.ts";
import { binding } from "../statements/channel.ts";
import * as sql from "../statements/runs.ts";
import type { Tx } from "../transaction.ts";
import { recordActivityWith, repository } from "./activity.ts";
import type { LedgerEntry } from "./evidence.ts";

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
export function json(value: unknown): JsonValue {
  if (value === null || typeof value === "string" || typeof value === "number" || typeof value === "boolean")
    return value;
  if (Array.isArray(value)) return value.map(json);
  if (typeof value === "object") return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, json(v)]));
  throw new Error("Invalid JSON");
}
export function superseded(): never {
  throw new Error("attempt_superseded");
}
export function conflict(): never {
  throw new Error("IDEMPOTENCY_CONFLICT");
}
export const bytes = (value: C.Digest) => Buffer.from(value.slice(7), "hex");
export const execution = (f: C.Fence) => [f.runId, f.generation, f.attemptId] as const;
export const key = (t: C.LogicalTurn) => [t.assignmentId, t.logicalTurnSeq] as const;

export async function assertFence(tx: Tx, fence: C.Fence, exclusive = false) {
  if (!C.validateFence(fence)) superseded();
  const [stored] = await tx.query(exclusive ? sql.lockFence : sql.shareFence, fence.runId);
  if (!stored?.active || stored.terminal || !isDeepStrictEqual(stored.fence, fence)) superseded();
  return stored;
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
    return fence;
  },
  async transition(request: C.RunTransitionRequest, from: Run, to: Run) {
    const [receipt] = await tx.query(sql.transition, request.runId, JSON.stringify(from), JSON.stringify(to));
    if (!receipt) throw new Error("stale_revision");
    return receipt;
  },
}));

export async function fenceAttempt(ctx: ProjectContext, input: C.AttemptRequest, runs: FenceRules): Promise<C.Fence> {
  const request = structuredClone(input);
  if (!C.validateAttemptRequest(request) || request.projectId !== ctx.projectId) throw new Error("Invalid attempt");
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

type Run = { runId: C.RunId; tag: string };
type RunFact = Omit<Extract<LedgerEntry, { eventId: string }>, "aggregate" | "body" | "inputs" | "labelCursor">;

// Control resolves the cause to a domain event. Compare the entire machine state, including retained turns.
export async function recordRunTransition<S extends Run, E>(
  ctx: ProjectContext,
  input: C.RunTransitionRequest,
  edge: { from: S; event: E; runTransition: (state: S, event: E) => Result<{ state: Run }, unknown> },
  fact: RunFact,
): Promise<C.RunTransitionReceipt> {
  const request = structuredClone(input);
  const { from, event } = structuredClone({ from: edge.from, event: edge.event });
  const schemaId = "urn:factory:session:RunTransitionRequest:1";
  if (
    !C.validateContract(schemaId, request).ok ||
    request.projectId !== ctx.projectId ||
    request.workflowId !== `run/${request.runId}` ||
    from.runId !== request.runId ||
    from.tag !== request.fromState
  )
    throw new Error("Invalid run transition");
  const source = structuredClone(fact);
  const result = await activity(
    ctx,
    {
      workflowId: request.workflowId,
      effectSeq: request.effectSeq,
      operation: "session.recordTransition.v1",
      input: json({ request, from, event, eventId: source.eventId }),
    },
    async ({ area, labelCursor }) => {
      const next = edge.runTransition(from, event);
      if (!next.ok || next.value.state.tag !== request.toState || next.value.state.runId !== request.runId)
        throw new Error("Invalid run transition");
      const receipt = await area.transition(request, from, next.value.state);
      const aggregate = { kind: "run", id: request.runId };
      const entry: LedgerEntry = {
        ...source,
        aggregate,
        inputs: [],
        labelCursor: await labelCursor(),
        body: {
          variant: "fact",
          factType: "run.transition",
          subjectId: request.runId,
          statement: JSON.stringify(event),
          data: { schemaId, value: { ...request } },
          evidence: [],
        },
      };
      return { result: json(receipt), entries: [entry] };
    },
  );
  if (!C.validateRunTransitionReceipt(result)) throw new Error("Invalid run transition receipt");
  return result;
}

export async function reserved(tx: Tx, project: string, t: C.LogicalTurn, fence: C.Fence, shared = false) {
  if (t.projectId !== project || !C.validateLogicalTurn(t)) superseded();
  await assertFence(tx, fence);
  const [row] = await tx.query(shared ? sql.shareTurn : sql.lockTurn, ...key(t));
  if (!row || row.reason || row.committed || !isDeepStrictEqual(row.fence, fence) || row.sealed) superseded();
  return row;
}

async function take(tx: Tx, request: C.TurnReservationRequest, runs: RecoveryRules, journal?: C.JournalRef) {
  const { projectId, assignmentId, adoption, fence } = request;
  const current = await assertFence(tx, fence);
  if (!adoption) {
    if (!(await tx.query(sql.eligible, ...execution(fence), assignmentId))[0]) superseded();
    const [logicalTurnSeq] = await tx.query(
      sql.reserve,
      projectId,
      assignmentId,
      ...execution(fence),
      JSON.stringify([fence]),
    );
    if (logicalTurnSeq === undefined) throw new Error("turn_already_reserved");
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
      !isDeepStrictEqual(journal.fence, row.fence) ||
      journal.digest !== adoption.journalDigest ||
      journal.result?.variant !== "completed" ||
      row.sealed !== null
    )
      throw new Error("Invalid completion journal");
    completionHash = bytes(digest(json(journal.result)));
  } else if (
    row.sealed ||
    !(await tx.query(sql.nativeContinuity, fence.runId, priorFence.generation, fence.generation))[0]
  )
    throw new Error("Missing native continuity");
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
    throw new Error("Invalid reservation");
  return repository(ctx).run(async (tx) => {
    await tx.query(sql.lockCreation, JSON.stringify([ctx.projectId, "reservation", request.requestId]));
    const [prior] = await tx.query(sql.reservation, request.requestId);
    if (prior) {
      await assertFence(tx, request.fence);
      if (!isDeepStrictEqual(prior.request, request)) conflict();
      return prior.turn;
    }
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
        if (!cleanup || current.fence.generation !== fence.generation + 1) superseded();
      }
      const next = runs.logicalTurnTransition({ tag: "reserved", turn: logicalTurn, fence }, { type: event });
      if (
        !next.ok ||
        next.value.state.tag !== "abandoned" ||
        !(await tx.query(sql.abandon, ...key(logicalTurn), next.value.state.reason))[0]
      )
        superseded();
    }
    return { variant: "abandoned", logicalTurn, event };
  });
}
export async function readTurn(ctx: ProjectContext, input: C.ReadTurnRequest) {
  const request = structuredClone(input);
  if (!C.validateReadTurnRequest(request) || request.logicalTurn.projectId !== ctx.projectId)
    throw new Error("Invalid checkpoint");
  return repository(ctx).run(async (tx) => {
    const [row] = await tx.query(sql.readTurn, ...key(request.logicalTurn), request.checkpointId);
    if (!row?.committed) throw new Error("Checkpoint missing");
    return row.committed.outcome;
  });
}
