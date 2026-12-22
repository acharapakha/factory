import * as C from "@acharapakha/factory-contracts";
import { counter } from "./core.ts";
import { declare } from "./declare.ts";

export type Bump = "new_attempt" | "stop" | "successor" | C.FenceReason;
interface Held {
  fence: C.Fence;
  reason: Bump;
  terminal: boolean;
  active: boolean;
}
function decodeFence(row: Readonly<Record<string, unknown>>): Held {
  const { reason, terminal, attempt_id } = row;
  const fence = { runId: row.run_id, generation: counter(row.generation), attemptId: row.prior_attempt_id };
  if (
    !C.validateFence(fence) ||
    typeof terminal !== "boolean" ||
    (attempt_id !== null && attempt_id !== fence.attemptId) ||
    (reason !== "new_attempt" && reason !== "stop" && reason !== "successor" && !C.validateFenceReason(reason))
  )
    throw new Error("Invalid stored fence");
  return { fence, reason, terminal, active: attempt_id !== null };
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
export const advanceFence = declare<[string, number, string | null, string, boolean], number>(
  "callback",
  "select public.advance_fence($1,$2,$3,$4,$5) as generation",
  (r) => counter(r.generation),
);
export const transition = declare<[string, string, string], C.RunTransitionReceipt>(
  "callback",
  `update public.run_fences set run_state=$3,revision=revision+1 where run_id=$1 and run_state=$2 and not terminal
 returning run_id,revision,clock_timestamp() as recorded`,
  (r) => {
    if (!(r.recorded instanceof Date)) throw new Error("Invalid run timestamp");
    const receipt = { runId: r.run_id, revision: counter(r.revision), recordedAt: r.recorded.toISOString() };
    if (!C.validateRunTransitionReceipt(receipt)) throw new Error("Invalid run receipt");
    return receipt;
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
  committed: { digest: C.Digest; disposition: C.TurnDisposition; outcome: C.CommittedTurn } | null;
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
  )
    return { ...base, committed: { digest: r.hash, disposition: checkpoint.disposition, outcome: checkpoint.outcome } };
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
export const adopt = declare<[string, number, number, string, string, Buffer | null], boolean>(
  "callback",
  `update public.turns set generation=$3,attempt_id=$4,lineage=$5,sealed_digest=$6
 where assignment_id=$1 and logical_turn_seq=$2 and reserved returning true`,
  () => true,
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
