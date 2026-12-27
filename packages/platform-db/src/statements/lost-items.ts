import { type RunId, validateId, validateRunId } from "@acharapakha/factory-contracts";
import { declare } from "./declare.ts";
import { MAY_HAVE_APPLIED } from "./effects.ts";

/** A refusal belongs to the revision that was cancelled, including zero before the first transition. */
export const missingWorkflows = declare<[readonly string[]], string>(
  "callback",
  `select distinct o.target_ref from public.outbox o
 left join public.items_projection i on (i.project_id,i.item_id)=(o.project_id,o.target_ref)
 where o.kind=1 and o.target_ref=any($1::varchar[]) and o.state=3 and o.delivery_outcome='workflow_missing'
   and o.payload->>'expectedRevision'=coalesce(i.revision,0)::text`,
  ({ target_ref: id }) => {
    if (!validateId(id)) throw new Error("Invalid stored item");
    return id;
  },
);

/**
 * The runs of the item, and those that its workflow names. A run is linked to its item only once its first session is
 * assembled, so an unfinished one without an item needs proof from the history.
 */
export const itemRuns = declare<
  [string, readonly string[]],
  { runId: RunId; unfinished: boolean; unidentified: boolean }
>(
  "callback",
  `with stored as (
  select f.run_id,r.item_id,f.run_state->>'tag' not in ('completed','failed','superseded','cancelled') as unfinished
  from public.run_fences f left join public.runs r using(project_id,run_id)
 ), wanted as (
  select run_id,unfinished, (item_id is distinct from $1::varchar and
      (item_id is not null or not (run_id=any($2::varchar[])))) as unidentified from stored
   where item_id=$1::varchar or (item_id is null and unfinished) or run_id=any($2::varchar[])
  union all
  select n.run_id,false,false from unnest($2::varchar[]) n(run_id) where not exists(select from stored s where s.run_id=n.run_id)
 )
 select run_id,unfinished,unidentified from wanted order by run_id collate "C"`,
  ({ run_id: runId, unfinished, unidentified }) => {
    if (!validateRunId(runId)) throw new Error("Invalid stored run");
    return { runId, unfinished: unfinished === true, unidentified: unidentified === true };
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

// A terminated child may have left its last logical turn reserved. The caller holds its fence.
export const abandonReserved = declare<[string], void>(
  "callback",
  "update public.turns set reserved=false,abandon_reason='stop_or_cancel' where run_id=$1 and reserved",
  () => {},
);
