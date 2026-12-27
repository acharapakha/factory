import {
  type RunId,
  validateFence,
  validateId,
  validateLogicalTurn,
  validateRunId,
} from "@acharapakha/factory-contracts";
import { counter } from "./core.ts";
import { declare } from "./declare.ts";
import { MAY_HAVE_APPLIED } from "./effects.ts";
import { OPEN_WORK } from "./releases.ts";

/** A refusal belongs to the revision that was cancelled, including zero before the first transition. */
export const missingWorkflows = declare<[readonly string[]], string>(
  "callback",
  `select distinct o.target_ref from public.outbox o
 left join public.items_projection i on (i.project_id,i.item_id)=(o.project_id,o.target_ref)
 where o.kind=1 and o.target_ref=any($1::varchar[]) and o.state=3 and o.delivery_outcome='workflow_missing'
   and o.payload->>'expectedRevision'=coalesce(i.revision,0)::text
   and not exists(select from public.outbox a
     where (a.project_id,a.kind,a.target_ref,a.contract)=(o.project_id,1,o.target_ref,o.contract)
       and a.state=2 and a.delivery_outcome='applied' and a.payload->>'variant'='cancel'
       and a.payload->>'runId' is null and a.payload->>'expectedRevision'=i.revision::text)`,
  ({ target_ref: id }) => {
    if (!validateId(id)) throw new Error("Invalid stored item");
    return id;
  },
);

export const otherWork = declare<[string], boolean>(
  "callback",
  `select from (${OPEN_WORK}) w where item_id<>$1 limit 1`,
  () => true,
);

const ended = "f.run_state->>'tag' in ('completed','failed','superseded','cancelled')";

// Runtime selection links a run to its item even before its first assembly.
export const itemRuns = declare<
  [string, readonly string[]],
  { runId: RunId; unfinished: boolean; unidentified: boolean; foreign: boolean }
>(
  "callback",
  `with stored as (
  select f.run_id,coalesce(r.item_id,(
    select p.item_id from public.activity_results a
    join public.stage_runtime_pins p on p.stage_runtime_ref=a.result->>'stageRuntimeRef'
    where a.workflow_id='run/'||f.run_id and a.operation='releases.resolveRuntime.v1'
    order by a.effect_seq desc limit 1)) as item_id,
    not coalesce(${ended},false) as unfinished
  from public.run_fences f left join public.runs r using(project_id,run_id)
 ), wanted as (
  select run_id,unfinished,item_id<>$1 as other_item,
    item_id is null and not (run_id=any($2::varchar[])) as unidentified from stored
   where item_id=$1::varchar or (item_id is null and unfinished) or run_id=any($2::varchar[])
  union all
  select distinct n.run_id,false,false,false from unnest($2::varchar[]) n(run_id) where not exists(select from stored s where s.run_id=n.run_id)
 )
 select * from wanted order by run_id collate "C"`,
  ({ run_id: runId, unfinished, unidentified, other_item }) => {
    if (!validateRunId(runId)) throw new Error("Invalid stored run");
    return { runId, unfinished: !!unfinished, unidentified: !!unidentified, foreign: other_item === true };
  },
);
/** An approval that opens for the item holds its row for share, so none can open after this. Never waits for a lock. */
export const lockItem = declare<[string], void>(
  "callback",
  "select from public.items_projection where item_id=$1 for no key update nowait",
  () => {},
);
/** An operation of the item with a step that was sent, or may have been, unless it is known that nothing came of it. */
export const sentOperation = declare<[string], string>(
  "callback",
  `select o.operation_id as unsettled from public.operations o
 where o.proposal->'scope'->>'itemId'=$1 and exists(select from public.steps s
  where (s.project_id,s.operation_id)=(o.project_id,o.operation_id)
   and ${MAY_HAVE_APPLIED})
 order by o.operation_id limit 1`,
  ({ unsettled }) => {
    if (!validateId(unsettled)) throw new Error("Invalid stored effect");
    return unsettled;
  },
);

function reservation(row: Readonly<Record<string, unknown>>) {
  const { run_id: runId, lineage } = row;
  const turn = {
    projectId: row.project_id,
    assignmentId: row.assignment_id,
    logicalTurnSeq: counter(row.logical_turn_seq),
  };
  if (
    !validateRunId(runId) ||
    !validateLogicalTurn(turn) ||
    !Array.isArray(lineage) ||
    !lineage.length ||
    !lineage.every(validateFence) ||
    lineage.some((f) => f.runId !== runId)
  )
    throw new Error("Invalid reserved turn");
  return { runId, turn, lineage, sealed: row.sealed === true };
}

const pending = "t.reserved and t.checkpoint is null";
const fields =
  "t.project_id,t.run_id,t.assignment_id,t.logical_turn_seq,t.lineage,t.sealed_digest is not null as sealed";
export const reserved = declare<[readonly RunId[]], ReturnType<typeof reservation>>(
  "callback",
  `select ${fields} from public.turns t where ${pending} and t.run_id=any($1::varchar[])`,
  reservation,
);

export const leftoverLimit = 16;
export const leftovers = declare<[string], ReturnType<typeof reservation>>(
  "callback",
  `select ${fields} from public.turns t join public.run_fences f using(project_id,run_id)
   join public.runs r using(project_id,run_id)
   where t.run_id collate "C" > $1 and ${pending} and ${ended} and not exists (
     select from public.stage_turns s where s.active and
       (s.project_id,s.item_id,s.traversal_id)=(r.project_id,r.item_id,r.traversal_id))
   order by t.run_id collate "C" limit ${leftoverLimit}`,
  reservation,
);

// The caller stops this run under its fence in the same transaction.
export const abandonReserved = declare<[string], void>(
  "callback",
  "update public.turns set reserved=false,abandon_reason='stop_or_cancel' where run_id=$1 and reserved",
  () => {},
);

// The caller holds the run fence. A checkpoint, seal or adoption since inspection wins.
export const abandonLeftover = declare<[string, string, number, string], void>(
  "callback",
  `update public.turns t set reserved=false,abandon_reason='stop_or_cancel'
   where t.run_id=$1 and t.assignment_id=$2 and t.logical_turn_seq=$3 and t.lineage=$4 and t.sealed_digest is null and ${pending}
     and exists(select from public.run_fences f where f.run_id=t.run_id and f.project_id=t.project_id and ${ended})`,
  () => {},
);
