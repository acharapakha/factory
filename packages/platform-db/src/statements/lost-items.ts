import { type RunId, validateId, validateRunId } from "@acharapakha/factory-contracts";
import { declare } from "./declare.ts";

// Temporal deletes a closed workflow this long after its end, and never one that is open.
const longAgo = "< statement_timestamp()-interval '7 days'";

/** Whether the item's workflow has given no sign for so long that Temporal may have deleted it after its end. */
export const itemQuiet = declare<[string], boolean>(
  "callback",
  `select public.last_recorded_at('item',$1) ${longAgo} as quiet`,
  (row) => row.quiet === true,
);
/** A run is linked to its item only once its first session is assembled, so one without an item counts for this one. */
export const unfinishedRuns = declare<[string], { runId: RunId; quiet: boolean }>(
  "callback",
  `select f.run_id,public.last_recorded_at('run',f.run_id) ${longAgo} as quiet
 from public.run_fences f left join public.runs r using(project_id,run_id)
 where f.run_state->>'tag' not in ('completed','failed','superseded','cancelled') and (r.item_id is null or r.item_id=$1)
 order by f.run_id`,
  ({ run_id: runId, quiet }) => {
    if (!validateRunId(runId)) throw new Error("Invalid stored run");
    return { runId, quiet: quiet === true };
  },
);
/** The ones of these that have stored their end. */
export const finishedRuns = declare<[readonly string[]], RunId>(
  "callback",
  `select run_id from public.run_fences
 where run_id=any($1::varchar[]) and run_state->>'tag' in ('completed','failed','superseded','cancelled')`,
  ({ run_id: runId }) => {
    if (!validateRunId(runId)) throw new Error("Invalid stored run");
    return runId;
  },
);
/** An approval that opens for the item holds its row for share, so none can open after this. */
export const lockItem = declare<[string], void>(
  "callback",
  "select from public.items_projection where item_id=$1 for no key update",
  () => {},
);
export const lockRuns = declare<[readonly string[]], void>(
  "callback",
  "select from public.run_fences where run_id=any($1::varchar[]) order by run_id for update",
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
