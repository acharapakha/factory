import * as C from "@acharapakha/factory-contracts";
import { counter } from "./core.ts";
import { declare } from "./declare.ts";

export type Bump = "new_attempt" | "stop" | "successor" | C.FenceReason;
interface Held {
  state: StoredRunState;
  fence: C.Fence;
  reason: Bump;
  terminal: boolean;
  /** False after a stop, a revocation or a successor bump: no attempt may write. */
  active: boolean;
  ended: boolean;
}
const plain = [
  "requested",
  "provisioning",
  "idle",
  "attached",
  "awaiting_approval",
  "awaiting_input",
  "stopped",
  "cancelled",
  "completed",
  "superseded",
] as const;
const failures = ["auth_isolation_unsupported", "provision_failed", "recovery_exhausted"] as const;
type Interrupt = { kind: "stop" | "cancel" } | { kind: "fence"; reason: C.FenceReason };
/** The run machine's state in the shape the runs domain defines. */
export type StoredRunState = { runId: C.RunId } & (
  | { tag: (typeof plain)[number] }
  | { tag: "failed"; reason: (typeof failures)[number] }
  | { tag: "admitting"; attachActive: boolean; turn?: C.LogicalTurn }
  | { tag: "in_turn" | "recovering"; attachActive: boolean; turn: C.LogicalTurn }
  | { tag: "suspended"; provisioned: false; turn?: never }
  | { tag: "suspended"; provisioned: true; turn?: C.LogicalTurn }
  | { tag: "stopping"; interrupt: Interrupt }
);
function interruption(value: unknown): Interrupt | undefined {
  if (!value || typeof value !== "object" || !("kind" in value)) return undefined;
  const { kind } = value;
  if (kind === "stop" || kind === "cancel") return { kind };
  return kind === "fence" && "reason" in value && C.validateFenceReason(value.reason)
    ? { kind, reason: value.reason }
    : undefined;
}
function runState(value: unknown): StoredRunState {
  if (value && typeof value === "object" && "runId" in value && "tag" in value && C.validateRunId(value.runId)) {
    const { runId, tag } = value;
    const simple = plain.find((name) => name === tag);
    if (simple) return { runId, tag: simple };
    const reason = "reason" in value ? failures.find((name) => name === value.reason) : undefined;
    if (tag === "failed" && reason) return { runId, tag, reason };
    const interrupt = "interrupt" in value ? interruption(value.interrupt) : undefined;
    if (tag === "stopping" && interrupt) return { runId, tag, interrupt };
    const turn = "turn" in value && C.validateLogicalTurn(value.turn) ? value.turn : undefined;
    const held = turn ? { turn } : {};
    if ("attachActive" in value && typeof value.attachActive === "boolean") {
      const { attachActive } = value;
      if (tag === "admitting") return { runId, tag, attachActive, ...held };
      if ((tag === "in_turn" || tag === "recovering") && turn) return { runId, tag, attachActive, turn };
    }
    if (tag === "suspended" && "provisioned" in value) {
      if (value.provisioned === true) return { runId, tag, provisioned: true, ...held };
      if (value.provisioned === false) return { runId, tag, provisioned: false };
    }
  }
  throw new Error("Invalid run state");
}
export const hasEnded = ({ tag }: Pick<StoredRunState, "tag">) =>
  tag === "completed" || tag === "cancelled" || tag === "failed" || tag === "superseded";
function decodeFence(row: Readonly<Record<string, unknown>>): Held {
  const state = runState(row.run_state);
  return { ...fenceFields(row), state, ended: hasEnded(state) };
}
function fenceFields(row: Readonly<Record<string, unknown>>): Omit<Held, "state" | "ended"> {
  const { reason, terminal, attempt_id } = row;
  const fence = { runId: row.run_id, generation: counter(row.generation), attemptId: row.prior_attempt_id };
  if (
    !C.validateFence(fence) ||
    typeof terminal !== "boolean" ||
    (attempt_id !== null && attempt_id !== fence.attemptId) ||
    (reason !== "new_attempt" && reason !== "stop" && reason !== "successor" && !C.validateFenceReason(reason))
  )
    throw new Error("Invalid stored fence");
  return {
    fence,
    reason,
    terminal,
    active: attempt_id !== null,
  };
}
export const lockCreation = declare<[string], void>(
  "callback",
  "select pg_advisory_xact_lock(hashtextextended($1, 2))",
  () => {},
);
export const lockFence = declare<[string], Held>(
  "callback",
  "select * from public.run_fences where run_id=$1 for update",
  decodeFence,
);
/** Never waits: a writer that holds the run makes the transaction fail as a conflict. */
export const holdFence = declare<[string], ReturnType<typeof fenceFields>>(
  "callback",
  "select * from public.run_fences where run_id=$1 for update nowait",
  fenceFields,
);
export const shareFence = declare<[string], Held>(
  "callback",
  "select * from public.run_fences where run_id=$1 for share",
  decodeFence,
);
export const insertAttempt = declare<[string, string, number, string], boolean>(
  "callback",
  "insert into public.attempts values ($1,$2,$3,$4) on conflict do nothing returning true",
  () => true,
);
export const firstFence = declare<[string, string, string], void>(
  "callback",
  "insert into public.run_fences values ($1,$2::varchar,1,$3,$3,'new_attempt',false,jsonb_build_object('tag','requested','runId',$2::varchar),0)",
  () => {},
);
export const openRun = declare<[string, string], void>(
  "callback",
  "insert into public.run_fences values ($1,$2::varchar,0,null,'none','new_attempt',false,jsonb_build_object('tag','requested','runId',$2::varchar),0) on conflict do nothing",
  () => {},
);
export interface ReservedTurn {
  logicalTurn: C.LogicalTurn;
  fence: C.Fence;
}
export const readRun = declare<[string], Held & { revision: number; turn: ReservedTurn | null }>(
  "callback",
  `select f.*,t.assignment_id,t.logical_turn_seq,t.generation as turn_generation,t.attempt_id as turn_attempt
 from public.run_fences f left join public.turns t on t.project_id=f.project_id and t.run_id=f.run_id and t.reserved
 where f.run_id=$1`,
  (r) => {
    const base = { ...decodeFence(r), revision: counter(r.revision) };
    if (r.assignment_id === null) return { ...base, turn: null };
    const logicalTurn = {
      projectId: r.project_id,
      assignmentId: r.assignment_id,
      logicalTurnSeq: counter(r.logical_turn_seq),
    };
    const fence = { runId: r.run_id, generation: counter(r.turn_generation), attemptId: r.turn_attempt };
    if (!C.validateLogicalTurn(logicalTurn) || !C.validateFence(fence)) throw new Error("Invalid turn");
    return { ...base, turn: { logicalTurn, fence } };
  },
);
export const agentRecords = declare<
  [readonly string[]],
  {
    runId: C.RunId;
    itemId: string;
    generation: number;
    revision: number;
    ended: boolean;
    working: boolean;
    held: boolean;
  }
>(
  "callback",
  `select * from (
    select f.run_id,f.generation,f.revision,f.run_state,coalesce(r.item_id,f.run_id) as item_id,
      (exists(select from public.turns t where (t.project_id,t.run_id)=(f.project_id,f.run_id) and t.reserved)
       or exists(select from public.capacity_reservations c
         where (c.project_id,c.run_id)=(f.project_id,f.run_id) and c.released_at is null)) as held
    from public.run_fences f left join public.runs r using(project_id,run_id)
  ) agents where held or run_id=any($1::varchar[]) or run_state->>'tag' not in ('completed','cancelled','failed','superseded')`,
  (row) => {
    const { runId, tag } = runState(row.run_state);
    if (!C.validateId(row.item_id) || row.run_id !== runId) throw new Error("Invalid recorded agent");
    return {
      runId,
      itemId: row.item_id,
      generation: counter(row.generation),
      revision: counter(row.revision),
      ended: hasEnded({ tag }),
      working: tag === "in_turn",
      held: row.held === true,
    };
  },
);

export const advanceFence = declare<[string, number, string | null, string, boolean], number>(
  "callback",
  "select public.advance_fence($1,$2,$3,$4,$5) as generation",
  (r) => counter(r.generation),
);
export const transition = declare<[string, string], C.RunTransitionReceipt>(
  "callback",
  `update public.run_fences set run_state=$2,revision=revision+1 where run_id=$1 and not terminal
 returning run_id,revision,clock_timestamp() as recorded`,
  (r) => {
    if (!(r.recorded instanceof Date)) throw new Error("Invalid run timestamp");
    const receipt = { runId: r.run_id, revision: counter(r.revision), recordedAt: r.recorded.toISOString() };
    if (!C.validateRunTransitionReceipt(receipt)) throw new Error("Invalid run receipt");
    return receipt;
  },
);
/** The item of a run. A run has none before its first session is assembled. */
export const itemOfRun = declare<[string], C.ItemId>(
  "callback",
  "select item_id from public.runs where run_id=$1",
  ({ item_id: itemId }) => {
    if (!C.validateItemId(itemId)) throw new Error("Invalid stored run");
    return itemId;
  },
);
/** Whether this attempt of the run ever held the turn. */
export const heldTurn = declare<[string, number, number], boolean>(
  "callback",
  `select 1 from public.turns where run_id=$1 and logical_turn_seq=$3
 and lineage @> jsonb_build_array(jsonb_build_object('generation',$2::bigint))`,
  () => true,
);
// An extra invocation in the same live conversation keeps the original decision for the turn.
export const saveRunConversation = declare<
  [string, string, string, number, number, string, NonNullable<C.RunConversation>],
  boolean
>(
  "callback",
  `with held as (
    select project_id,run_id,assignment_id,logical_turn_seq from public.turns
    where project_id=$1 and run_id=$2 and assignment_id=$3 and logical_turn_seq=$4
      and lineage @> jsonb_build_array(jsonb_build_object('generation',$5::bigint,'attemptId',$6::text))
  ), saved as (
    insert into public.run_conversations(project_id,run_id,assignment_id,logical_turn_seq,generation,attempt_id,decision)
    select project_id,run_id,assignment_id,logical_turn_seq,$5,$6,$7 from held
    on conflict (project_id,run_id,logical_turn_seq,generation) do update set decision=excluded.decision
    where excluded.decision <> 'live_resumed'
  ) select 1 from held`,
  () => true,
);

/** The first numbers of an attempt at a turn stay. */
export const saveUsage = declare<
  [string, string, number, number, number, number, number, number | null, boolean],
  void
>(
  "callback",
  `with added as (
   insert into public.turn_usage values ($1,$2,$3,$4,$5,$6,$7) on conflict do nothing
   returning project_id,run_id,generation,logical_turn_seq
 ), detail as (
   insert into public.turn_usage_detail
   select project_id,run_id,generation,logical_turn_seq,$8,clock_timestamp() from added
 )
 insert into public.turn_usage_bounds
 select project_id,run_id,generation,logical_turn_seq from added where $9`,
  () => {},
);
export interface TurnUsage {
  runId: C.RunId;
  /** Which attempt of the run it was. */
  generation: number;
  turn: number;
  newInputTokens: number;
  cacheWriteTokens?: number;
  cachedInputTokens: number;
  outputTokens: number;
  atMost?: true;
}
type UsageCounts = Pick<
  TurnUsage,
  "newInputTokens" | "cachedInputTokens" | "outputTokens" | "cacheWriteTokens" | "atMost"
>;
function usageCounts(row: Readonly<Record<string, unknown>>): UsageCounts {
  if (row.at_most !== undefined && row.at_most !== null && typeof row.at_most !== "boolean")
    throw new Error("Invalid stored usage");
  return {
    newInputTokens: counter(row.new_input_tokens),
    ...(row.cache_write_tokens == null ? {} : { cacheWriteTokens: counter(row.cache_write_tokens) }),
    cachedInputTokens: counter(row.cached_input_tokens),
    outputTokens: counter(row.output_tokens),
    ...(row.at_most === true && { atMost: true }),
  };
}
export const itemUsage = declare<[string], TurnUsage>(
  "callback",
  `select u.*,b.run_id is not null as at_most from public.turn_usage u
 join public.runs r using(project_id,run_id)
 left join public.turn_usage_bounds b using(project_id,run_id,generation,logical_turn_seq)
 where r.item_id=$1 order by u.run_id,u.generation,u.logical_turn_seq`,
  (row) => {
    const { run_id: runId } = row;
    if (!C.validateRunId(runId)) throw new Error("Invalid stored usage");
    return {
      runId,
      generation: counter(row.generation),
      turn: counter(row.logical_turn_seq),
      ...usageCounts(row),
    };
  },
);
export interface AttemptUsage extends Pick<TurnUsage, "runId" | "generation" | "turn"> {
  provider: C.Id;
  model: string;
  counts: UsageCounts | null;
  receivedAt: Date | null;
}

/** Each replacement may spend again. Taking over a completed journal executes nothing. */
export const attemptRows = `select r.project_id,r.item_id,r.traversal_id,t.run_id,g.generation,t.logical_turn_seq,
   case when t.generation=g.generation then t.abandon_reason end as abandon_reason,
   t.reserved and t.generation=g.generation as reserved,
   a.assembly->>'provider' as provider,v.launch_content->>'model' as model,
   v.launch_content->'review' is not null as review,
   u.new_input_tokens,u.cached_input_tokens,u.output_tokens,d.cache_write_tokens,d.received_at,b.run_id is not null as at_most
 from public.runs r join public.turns t using(project_id,run_id)
 cross join lateral jsonb_array_elements(t.lineage) as attempt(fence)
 cross join lateral (select (attempt.fence->>'generation')::bigint as generation) g
 join public.assembly_results ar on (ar.project_id,ar.run_id,ar.generation)=(t.project_id,t.run_id,g.generation)
 join public.session_assemblies a on (a.project_id,a.session_id)=(ar.project_id,ar.session_id)
 join public.visible_launch_content v on (v.project_id,v.session_id)=(a.project_id,a.session_id)
 left join public.turn_usage u on (u.project_id,u.run_id,u.generation,u.logical_turn_seq)=
   (t.project_id,t.run_id,g.generation,t.logical_turn_seq)
 left join public.turn_usage_detail d on (d.project_id,d.run_id,d.generation,d.logical_turn_seq)=
   (u.project_id,u.run_id,u.generation,u.logical_turn_seq)
 left join public.turn_usage_bounds b on (b.project_id,b.run_id,b.generation,b.logical_turn_seq)=
   (u.project_id,u.run_id,u.generation,u.logical_turn_seq)
 where not exists (
   select from public.turn_reservations res
   where (res.project_id,res.assignment_id,res.logical_turn_seq)=(t.project_id,t.assignment_id,t.logical_turn_seq)
   and res.request->'fence'=attempt.fence and res.request#>>'{adoption,variant}'='adopt_completed_journal')`;

export function decodeAttempt(row: Readonly<Record<string, unknown>>): AttemptUsage {
  const { run_id: runId, provider, model, received_at: receivedAt } = row;
  if (
    (receivedAt !== null && !(receivedAt instanceof Date)) ||
    !C.validateRunId(runId) ||
    !C.validateId(provider) ||
    typeof model !== "string"
  )
    throw new Error("Invalid stored attempt");
  return {
    runId,
    generation: counter(row.generation),
    turn: counter(row.logical_turn_seq),
    provider,
    model,
    receivedAt,
    counts: row.new_input_tokens === null ? null : usageCounts(row),
  };
}

export function itemAttempts(rows: string) {
  return `select a.*,stage.value->>'stageId' as stage_id from (${rows}) a
 join public.items_projection i using(project_id,item_id)
 left join lateral jsonb_array_elements(i.route) stage(value) on stage.value->>'traversalId'=a.traversal_id
 where a.item_id=$1 order by a.run_id,a.logical_turn_seq,a.generation`;
}

/** Reservations that could execute, including those that never reported counts. */
export const itemAttemptUsage = declare<
  [string],
  AttemptUsage & { traversalId: C.Id; stageId: C.Id | null; review: boolean }
>("callback", itemAttempts(attemptRows), (row) => {
  const { traversal_id: traversalId, stage_id: stageId, review } = row;
  if (!C.validateId(traversalId) || (stageId !== null && !C.validateId(stageId)) || typeof review !== "boolean")
    throw new Error("Invalid stored traversal");
  return { ...decodeAttempt(row), traversalId, stageId, review };
});
/** The turns of the item's runs, and those for which no numbers are stored. */
export const itemTurns = declare<[string], { turns: number; uncounted: number }>(
  "callback",
  `select count(*) as turns, count(*) filter (where not exists(select from public.turn_usage u
   where (u.project_id,u.run_id,u.logical_turn_seq)=(t.project_id,t.run_id,t.logical_turn_seq))) as uncounted
 from public.turns t join public.runs r using(project_id,run_id) where r.item_id=$1`,
  (row) => ({ turns: counter(row.turns), uncounted: counter(row.uncounted) }),
);
/** Runs of these whose item has ended. An item that is stopping has not. */
export const endedRuns = declare<[readonly string[]], { runId: C.RunId; keepFrom?: Date | null }>(
  "callback",
  `select r.run_id,i.status,t.taken_at,
   case when i.status='cancelled' then public.fact_recorded_at(i.fact_ref) end as ended_at
 from public.runs r join public.items_projection i using(project_id,item_id)
 left join public.item_takeovers t using(project_id,item_id)
 where r.run_id=any($1::varchar[]) and i.status in ('delivered','failed','closed','cancelled') order by r.run_id`,
  ({ run_id: runId, status, taken_at, ended_at }) => {
    if (!C.validateRunId(runId)) throw new Error("Invalid stored run");
    if (status !== "cancelled") return { runId };
    const keepFrom = taken_at ?? ended_at;
    if (keepFrom !== null && !(keepFrom instanceof Date)) throw new Error("Invalid cancellation time");
    return { runId, keepFrom };
  },
);
export const eligible = declare<[string, number, string, string], boolean>(
  "callback",
  `select 1 from public.runs join public.assembly_results using(project_id,run_id)
  where run_id=$1 and generation=$2 and attempt_id=$3 and assignment_id=$4 and session_id is not null`,
  () => true,
);
export const nativeContinuity = declare<[string, number, number], boolean>(
  "callback",
  `select 1 from public.assembly_results a join public.assembly_results b using(project_id,run_id,session_id,assembly_digest)
 where a.run_id=$1 and a.generation=$2 and b.generation=$3`,
  () => true,
);
export const releaseEndedTurn = declare<[string], void>(
  "callback",
  `update public.turns t set reserved=false,abandon_reason='stop_or_cancel'
   from public.run_fences f
   where t.assignment_id=$1 and t.reserved and (f.project_id,f.run_id)=(t.project_id,t.run_id)
     and f.run_state->>'tag' in ('completed','cancelled','superseded','failed')`,
  () => {},
);
export const reserve = declare<[string, string, string, number, string, string], number>(
  "callback",
  `insert into public.turns(project_id,assignment_id,logical_turn_seq,run_id,generation,attempt_id,lineage,reserved)
 select $1,$2::varchar,coalesce(max(logical_turn_seq),0)+1,$3,$4,$5,$6,true from public.turns where assignment_id=$2::varchar
 on conflict do nothing returning logical_turn_seq`,
  (r) => counter(r.logical_turn_seq),
);
export interface StoredTurn {
  fence: C.Fence;
  lineage: C.Fence[];
  sealed: C.Digest | null;
  reason: C.TurnAbandonEvent | null;
  committed: {
    digest: C.Digest;
    summaryDigest: C.Digest | null | undefined;
    disposition: C.TurnDisposition;
    outcome: C.CommittedTurn;
  } | null;
}
function decodeTurn(r: Readonly<Record<string, unknown>>): StoredTurn {
  const { lineage, abandon_reason: reason, sealed, checkpoint } = r;
  const fence = { runId: r.run_id, attemptId: r.attempt_id, generation: counter(r.generation) };
  if (
    !C.validateFence(fence) ||
    !Array.isArray(lineage) ||
    !lineage.every(C.validateFence) ||
    (sealed !== null && !C.validateDigest(sealed)) ||
    (reason !== null && !C.validateTurnAbandonEvent(reason))
  )
    throw new Error("Invalid turn");
  const base = { fence, lineage, reason, sealed };
  if (checkpoint === null && r.reserved === (reason === null)) return { ...base, committed: null };
  if (
    !r.reserved &&
    !reason &&
    checkpoint &&
    typeof checkpoint === "object" &&
    "disposition" in checkpoint &&
    C.validateTurnDisposition(checkpoint.disposition) &&
    "outcome" in checkpoint &&
    C.validateCommittedTurn(checkpoint.outcome) &&
    C.validateDigest(r.hash)
  ) {
    const summaryDigest = "summaryDigest" in checkpoint ? checkpoint.summaryDigest : undefined;
    if (summaryDigest != null && !C.validateDigest(summaryDigest)) throw new Error("Invalid summary digest");
    const { disposition, outcome } = checkpoint;
    return { ...base, committed: { digest: r.hash, summaryDigest, disposition, outcome } };
  }
  throw new Error("Invalid checkpoint");
}
const turn = `select *, 'sha256:'||encode(command_digest,'hex') as hash,'sha256:'||encode(sealed_digest,'hex') as sealed
 from public.turns where assignment_id=$1 and logical_turn_seq=$2`;
export const lockTurn = declare<[string, number], StoredTurn>("callback", `${turn} for update`, decodeTurn);
export const shareTurn = declare<[string, number], StoredTurn>("callback", `${turn} for share`, decodeTurn);
export const readTurn = declare<[string, number, string], StoredTurn>(
  "callback",
  `${turn} and checkpoint_id=$3`,
  decodeTurn,
);
/** The committed turn of this run that wrote the checkpoint or the result with this reference. */
export const committedTurn = declare<[string, string], C.CommittedTurn>(
  "callback",
  `select checkpoint->'outcome' as outcome from public.turns
 where run_id=$1 and (checkpoint_id=$2::varchar or checkpoint->'outcome'->>'resultRef'=$2::varchar)`,
  ({ outcome }) => {
    if (!C.validateCommittedTurn(outcome)) throw new Error("Invalid checkpoint");
    return outcome;
  },
);
/** What the run's result turn left behind: the ID of its journal on the host. */
export const runResult = declare<[string], string>(
  "callback",
  `select checkpoint->'outcome'->>'resultRef' as result from public.turns
 where run_id=$1 and checkpoint->'outcome'->>'turnOutcome'='result' and checkpoint->'outcome'->>'resultRef' is not null
 order by logical_turn_seq desc limit 1`,
  ({ result }) => {
    if (!C.validateId(result)) throw new Error("Invalid checkpoint");
    return result;
  },
);
/** What a completed helper turn left behind: the digest of its scanned report in the file store. */
export const runReport = declare<[string], C.Digest>(
  "callback",
  `select checkpoint->>'reportDigest' as report from public.turns
 where run_id=$1 and checkpoint->'outcome'->>'turnOutcome'='result' and checkpoint->>'reportDigest' is not null
 order by logical_turn_seq desc limit 1`,
  ({ report }) => {
    if (!C.validateDigest(report)) throw new Error("Invalid helper report");
    return report;
  },
);
/** The effective labels recorded on each committed turn of a review run, if verifiable. */
export const reviewLabels = declare<[string], { labels: C.Labels | null; reviewed: boolean }>(
  "callback",
  `select checkpoint->'disposition'->'labels' as labels, checkpoint->'review' is not null as reviewed
 from public.turns where run_id=$1 and checkpoint is not null`,
  ({ labels, reviewed }) => ({
    labels: C.validateLabels(labels) && !C.checkRules(labels).length ? labels : null,
    reviewed: reviewed === true,
  }),
);
export const endTokens = declare<[string], void>("callback", "select public.end_run_tokens($1)", () => {});
export const adopt = declare<[string, number, number, string, string, Buffer | null], boolean>(
  "callback",
  `update public.turns set generation=$3,attempt_id=$4,lineage=$5,sealed_digest=$6
 where assignment_id=$1 and logical_turn_seq=$2 and reserved returning true`,
  () => true,
);
export const notLaunched = declare<[string, number, string, number], void>(
  "callback",
  `update public.turn_meter set not_launched=true
   where run_id=$1 and generation=$2 and attempt_id=$3 and logical_turn_seq=$4 and decision='allow'`,
  () => {},
);

export const abandon = declare<[string, number, string], boolean>(
  "callback",
  "update public.turns set reserved=false,abandon_reason=$3 where assignment_id=$1 and logical_turn_seq=$2 and reserved returning true",
  () => true,
);
export const commit = declare<[string, number, string, Buffer, string], boolean>(
  "callback",
  `update public.turns set reserved=false,checkpoint_id=$3,command_digest=$4,checkpoint=$5
 where assignment_id=$1 and logical_turn_seq=$2 and reserved returning true`,
  () => true,
);
export const reservation = declare<[string], { request: C.TurnReservationRequest; turn: C.LogicalTurn }>(
  "callback",
  "select * from public.turn_reservations where request_id=$1",
  (r) => {
    const turn = {
      projectId: r.project_id,
      assignmentId: r.assignment_id,
      logicalTurnSeq: counter(r.logical_turn_seq),
    };
    if (!C.validateLogicalTurn(turn) || !C.validateTurnReservationRequest(r.request))
      throw new Error("Invalid reservation");
    return { turn, request: r.request };
  },
);
export const rememberReservation = declare<[string, string, string, number, string], void>(
  "callback",
  "insert into public.turn_reservations values ($1,$2,$3,$4,$5)",
  () => {},
);
