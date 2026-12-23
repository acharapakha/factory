import { isDeepStrictEqual } from "node:util";
import * as C from "@acharapakha/factory-contracts";
import { digest, type JsonValue } from "@acharapakha/factory-contracts/digest";
import type { Result } from "@acharapakha/factory-contracts/kernel";
import type { ProjectContext } from "../bindings.ts";
import { binding, labelSources } from "../statements/channel.ts";
import * as sql from "../statements/runs.ts";
import type { Tx } from "../transaction.ts";
import { recordActivityWith, repository } from "./activity.ts";
import type { LedgerEntry } from "./evidence.ts";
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
  throw new Error("Invalid JSON");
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
    return (await tx.query(sql.transition, runId, JSON.stringify(to)))[0] ?? stale();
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
  const result = await activity(
    ctx,
    {
      workflowId: request.workflowId,
      effectSeq: request.effectSeq,
      operation: "session.recordTransition.v1",
      input: json(request),
    },
    async ({ area, labelCursor }) => {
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
    },
  );
  if (!C.validateRunTransitionReceipt(result)) throw new Error("Invalid run transition receipt");
  return result;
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
  { shared = false, sealed = false } = {},
) {
  if (t.projectId !== project || !C.validateLogicalTurn(t)) superseded();
  await assertFence(tx, fence);
  const [row] = await tx.query(shared ? sql.shareTurn : sql.lockTurn, ...key(t));
  if (!row || row.reason || row.committed || !isDeepStrictEqual(row.fence, fence) || (row.sealed && !sealed))
    superseded();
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
        // Several bumps can pass before cleanup. The turn still names the only fence that held it.
        if (!cleanup || current.fence.generation <= fence.generation) superseded();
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
  if (!C.validateReadTurnRequest(request) || request.logicalTurn.projectId !== ctx.projectId) invalid("checkpoint");
  return repository(ctx).run(async (tx) => {
    const [row] = await tx.query(sql.readTurn, ...key(request.logicalTurn), request.checkpointId);
    if (!row?.committed) invalid("Checkpoint missing");
    return row.committed.outcome;
  });
}
