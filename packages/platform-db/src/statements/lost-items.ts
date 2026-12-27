import { type RunId, validateId, validateRunId } from "@acharapakha/factory-contracts";
import { declare } from "./declare.ts";

// Temporal deletes a closed workflow this long after its end, and never one that is open.
const longAgo = "< statement_timestamp()-interval '7 days'";

// A start can lose its reply before the first fact. On a dead row the relay sets next_try
// to the time it stopped trying, so even the last possible send gets the full retention period.
const lastSign = `coalesce(public.last_recorded_at('item',$1::varchar),
 (select max(next_try) from public.outbox where kind=1 and target_ref=$1 and contract='urn:factory:pipeline:BoundIntakeSignal:1'
  and state=3 and attempt_count>1 and delivery_outcome is distinct from 'never_sent'))`;

/** Whether the item's workflow has given no sign for so long that Temporal may have deleted it after its end. */
export const itemQuiet = declare<[string], boolean>(
  "callback",
  `select ${lastSign} ${longAgo} as quiet`,
  (row) => row.quiet === true,
);
/**
 * The runs of the item, and those that its workflow names. A run is linked to its item only once its first session is
 * assembled, so an unfinished one without an item counts for this one. A run that recorded nothing has no time of its
 * own. Its item was there before it, so the item's last sign counts for it.
 */
export const itemRuns = declare<[string, readonly string[]], { runId: RunId; unfinished: boolean; quiet: boolean }>(
  "callback",
  `with stored as (
  select f.run_id,r.item_id,f.run_state->>'tag' not in ('completed','failed','superseded','cancelled') as unfinished
  from public.run_fences f left join public.runs r using(project_id,run_id)
 ), wanted as (
  select run_id,unfinished from stored
   where item_id=$1::varchar or (item_id is null and unfinished) or run_id=any($2::varchar[])
  union all
  select n.run_id,false from unnest($2::varchar[]) n(run_id) where not exists(select from stored s where s.run_id=n.run_id)
 )
 select run_id,unfinished,
  coalesce(public.last_recorded_at('run',run_id),${lastSign}) ${longAgo} as quiet
 from wanted order by run_id collate "C"`,
  ({ run_id: runId, unfinished, quiet }) => {
    if (!validateRunId(runId)) throw new Error("Invalid stored run");
    return { runId, unfinished: unfinished === true, quiet: quiet === true };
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
   and (s.receipt->>'applied'='unknown' or s.receipt->>'tag' not in ('proposed','authorized','denied','abandoned')))
 order by o.operation_id limit 1`,
  ({ unsettled }) => {
    if (!validateId(unsettled)) throw new Error("Invalid stored effect");
    return unsettled;
  },
);
