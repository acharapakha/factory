import { counter } from "./core.ts";
import { declare } from "./declare.ts";

/** A closed turn retains its lineage. An attempt that only adopted a sealed journal did not execute it. */
export const executedTurn = declare<[string, string, number, string], boolean>(
  "callback",
  `select 1 from public.turns t
 where t.run_id=$1 and t.assignment_id=$2 and t.logical_turn_seq=$3
 and t.lineage @> jsonb_build_array($4::jsonb)
 and not exists (
   select from public.turn_reservations r
   where (r.project_id,r.assignment_id,r.logical_turn_seq)=(t.project_id,t.assignment_id,t.logical_turn_seq)
   and r.request->'fence'=$4::jsonb and r.request#>>'{adoption,variant}'='adopt_completed_journal')`,
  () => true,
);

export const saveTurnTiming = declare<
  [string, string, number, string, string, number, number, number, number, number, boolean],
  void
>(
  "callback",
  `insert into public.turn_timing as t
 (project_id,run_id,generation,attempt_id,assignment_id,logical_turn_seq,start_ms,end_ms,tool_ms,call_count,incomplete)
 values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
 on conflict (project_id,run_id,generation,attempt_id,logical_turn_seq) do update set incomplete=true
 where not t.incomplete and (excluded.incomplete or
 (t.start_ms,t.end_ms,t.tool_ms,t.call_count) is distinct from
 (excluded.start_ms,excluded.end_ms,excluded.tool_ms,excluded.call_count))`,
  () => {},
);

export const intervalItem = declare<[string], boolean>(
  "callback",
  "select from public.items_projection where item_id=$1",
  () => true,
);

/** Before assembly an attempt exists but has no assignment or item yet. */
export const intervalAttempt = declare<[string, number, string, string, string], string | null>(
  "callback",
  `select r.assignment_id from public.attempts a left join public.runs r using(project_id,run_id)
 where (a.run_id,a.generation,a.attempt_id)=($1,$2,$3)
 and (r.run_id is null or (r.item_id,r.traversal_id)=($4,$5))`,
  ({ assignment_id }) => {
    if (assignment_id !== null && typeof assignment_id !== "string") throw new Error("Invalid stored assignment");
    return assignment_id;
  },
);

export type IntervalIdentity = [
  runId: string | null,
  generation: number | null,
  attemptId: string | null,
  logicalTurnSeq: number | null,
  requestId: string | null,
  operationKey: string | null,
  approvalId: string | null,
  stepId: string | null,
  poll: number | null,
];

export const saveWorkInterval = declare<
  [string, Buffer, string, string, string, number, number, boolean, ...IntervalIdentity],
  void
>(
  "callback",
  `insert into public.work_intervals as w
 (project_id,observation_key,item_id,traversal_id,kind,start_ms,end_ms,incomplete,
  run_id,generation,attempt_id,logical_turn_seq,request_id,operation_key,approval_id,step_id,poll)
 values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17)
 on conflict (project_id,observation_key) do update set incomplete=true
 where not w.incomplete and (excluded.incomplete or
 (w.kind,w.start_ms,w.end_ms) is distinct from (excluded.kind,excluded.start_ms,excluded.end_ms))`,
  () => {},
);

/** A stored workflow interval. A part of the identity that its kind doesn't have is null. */
export interface TimedInterval {
  readonly kind: string;
  readonly startMs: number;
  readonly endMs: number;
  readonly incomplete: boolean;
  readonly runId: string | null;
  readonly generation: number | null;
  readonly attemptId: string | null;
  readonly logicalTurnSeq: number | null;
}
/** A stored turn sample. */
export interface TimedTurn {
  readonly startMs: number;
  readonly endMs: number;
  readonly toolMs: number;
  readonly callCount: number;
  readonly incomplete: boolean;
  readonly runId: string;
  readonly generation: number;
  readonly attemptId: string;
  readonly logicalTurnSeq: number;
}
/** The stored times of one item, each list in order of start. */
export interface ItemTiming {
  readonly intervals: readonly TimedInterval[];
  readonly turns: readonly TimedTurn[];
}

function span(row: Readonly<Record<string, unknown>>) {
  const { incomplete } = row;
  if (typeof incomplete !== "boolean") throw new Error("Invalid stored timing");
  return { startMs: counter(row.start_ms), endMs: counter(row.end_ms), incomplete };
}

export const itemIntervals = declare<[string], TimedInterval>(
  "callback",
  `select kind,start_ms,end_ms,incomplete,run_id,generation,attempt_id,logical_turn_seq
 from public.work_intervals where item_id=$1
 order by start_ms,end_ms,observation_key`,
  (row) => {
    const { kind, run_id: runId, attempt_id: attemptId } = row;
    if (
      typeof kind !== "string" ||
      (runId !== null && typeof runId !== "string") ||
      (attemptId !== null && typeof attemptId !== "string")
    )
      throw new Error("Invalid stored timing");
    return {
      kind,
      ...span(row),
      runId,
      generation: row.generation === null ? null : counter(row.generation),
      attemptId,
      logicalTurnSeq: row.logical_turn_seq === null ? null : counter(row.logical_turn_seq),
    };
  },
);

export const itemTurnTimings = declare<[string], TimedTurn>(
  "callback",
  `select t.* from public.turn_timing t join public.runs r using(project_id,run_id)
 where r.item_id=$1 order by t.start_ms,t.run_id,t.generation,t.attempt_id,t.logical_turn_seq`,
  (row) => {
    const { run_id: runId, attempt_id: attemptId } = row;
    if (typeof runId !== "string" || typeof attemptId !== "string") throw new Error("Invalid stored timing");
    return {
      ...span(row),
      toolMs: counter(row.tool_ms),
      callCount: counter(row.call_count),
      runId,
      generation: counter(row.generation),
      attemptId,
      logicalTurnSeq: counter(row.logical_turn_seq),
    };
  },
);
