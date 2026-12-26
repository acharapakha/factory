import * as C from "@acharapakha/factory-contracts";
import { byItem } from "./citations.ts";
import { declare } from "./declare.ts";

export const writer = declare<[string], { runId: C.RunId; assignmentId: C.AssignmentId }>(
  "callback",
  `select r.run_id,r.assignment_id from public.runs r
 join public.items_projection i using(project_id,item_id)
 join public.run_fences f using(project_id,run_id)
 where r.item_id=$1 and i.status in ('running','paused') and i.route->-1->>'traversalId'=r.traversal_id
 and not f.terminal and f.run_state->>'tag' not in ('completed','failed','cancelled','superseded')
 and (f.attempt_id is not null or f.reason='stop')
 and exists(select from public.session_assemblies a join public.visible_launch_content v using(project_id,session_id)
   where a.run_id=r.run_id and v.launch_content->>'writer'='true' and v.launch_content->'review' is null)
 and not exists(select from public.turns t where t.run_id=r.run_id and t.checkpoint->'outcome'->>'turnOutcome'='result')`,
  ({ run_id: runId, assignment_id: assignmentId }) => {
    if (!C.validateRunId(runId) || !C.validateAssignmentId(assignmentId)) throw new Error("Invalid writer");
    return { runId, assignmentId };
  },
);

export const remarks = declare<[string], C.WriterTalk["entries"][number]>(
  "callback",
  `select m.citation_id,m.run_id,c.body->>'text' as words,
 case when t.checkpoint_id is not null then 'received'
 when i.status in ('cancelled','failed','closed') or f.terminal
   or f.run_state->>'tag' in ('failed','cancelled','superseded') then 'cancelled'
 else 'pending' end as state
 from public.owner_remarks m join public.items_projection i using(project_id,item_id)
 join public.run_fences f using(project_id,run_id)
 left join public.turns t using(project_id,run_id,assignment_id,logical_turn_seq)
 left join public.visible_citations c using(project_id,item_id,citation_id)
 where m.item_id=$1 order by m.sequence`,
  ({ citation_id: id, run_id: runId, words: text, state }) => {
    if (
      !C.validateId(id) ||
      !C.validateRunId(runId) ||
      typeof text !== "string" ||
      (state !== "received" && state !== "pending" && state !== "cancelled")
    )
      throw new Error("Invalid remark");
    return { id, runId, text, state };
  },
);
export const post = declare<[string, string, string, number, string, string], void>(
  "callback",
  "insert into public.owner_remarks values ($1,$2,$3,$4,$5,$6,null)",
  () => {},
);

export const pending = declare<[string], C.Citation>(
  "callback",
  `select c.body from public.owner_remarks m join public.visible_citations c using(project_id,item_id,citation_id)
   where run_id=$1 and not exists(select from public.turns t where t.assignment_id=m.assignment_id
   and t.logical_turn_seq=m.logical_turn_seq and t.checkpoint_id is not null) order by m.sequence`,
  byItem.decode,
);
export const bindRemarks = declare<[string, string, number, readonly string[]], string>(
  "callback",
  `update public.owner_remarks m set logical_turn_seq=$3 where run_id=$1 and assignment_id=$2 and citation_id=any($4)
 and (logical_turn_seq is null or exists(select from public.turns t where t.assignment_id=m.assignment_id
   and t.logical_turn_seq=m.logical_turn_seq and t.abandon_reason is not null))
 returning citation_id`,
  (r) => String(r.citation_id),
);
export const waiting = declare<[string, number], boolean>(
  "callback",
  `select from public.owner_remarks m where run_id=$1 and logical_turn_seq is distinct from $2
 and not exists(select from public.turns t where t.assignment_id=m.assignment_id
  and t.logical_turn_seq=m.logical_turn_seq and t.checkpoint_id is not null) limit 1`,
  () => true,
);
export const continuation = declare<[string], { headRevision: string; journalId: string } | null>(
  "callback",
  `select checkpoint->'completion'->>'wipCommit' as head,checkpoint->'completion'->>'journalRef' as journal
 from public.turns where run_id=$1 and checkpoint->'outcome'->>'restart'='true'
 order by logical_turn_seq desc limit 1`,
  ({ head, journal }) => {
    if (head === null) return null;
    if (!C.validateId(head) || !C.validateId(journal)) throw new Error("Missing continuation");
    return { headRevision: head, journalId: journal };
  },
);
