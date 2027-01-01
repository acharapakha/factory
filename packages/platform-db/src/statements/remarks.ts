import * as C from "@acharapakha/factory-contracts";
import { byItem } from "./citations.ts";
import { counter } from "./core.ts";
import { declare } from "./declare.ts";

// A helper works on one part of a change, so the owner's words wait for a writer of the whole change.
const writing = (run: "r.run_id" | "replacement.run_id") => `exists(
 select from public.session_assemblies a join public.visible_launch_content v using(project_id,session_id)
 where a.run_id=${run} and v.launch_content->>'writer'='true' and v.launch_content->'review' is null
 and v.launch_content->'delegation'->>'variant' is distinct from 'helper')`;

// A stop can be resumed. The same fence bump on exit from an error leaves no turn to receive a remark.
const writers = (includeHandoff: boolean) => `select r.run_id,r.assignment_id from public.runs r
 join public.items_projection i using(project_id,item_id)
 join public.run_fences f using(project_id,run_id)
 where r.item_id=$1 and i.status in ('running','paused') and i.route->-1->>'traversalId'=r.traversal_id
 and not f.terminal and case
   when f.run_state->>'tag'='superseded' then ${includeHandoff ? "f.reason='stop'" : "false"}
   when f.run_state->>'tag' in ('completed','failed','cancelled') then false
   when f.run_state->>'tag'='stopping' and f.run_state->'interrupt'->>'kind' is distinct from 'stop' then false
   when f.attempt_id is not null then true
   else f.reason='stop' and f.run_state->>'tag' in ('stopped','stopping')
 end
 and not exists(select from public.runs newer where newer.assignment_id=r.assignment_id
   and newer.item_id=r.item_id and public.run_began_at(newer.run_id)>public.run_began_at(r.run_id))
 and ${writing("r.run_id")}
 and not exists(select from public.turns t where t.run_id=r.run_id and t.checkpoint->'outcome'->>'turnOutcome'='result')`;

export const writer = declare<[string], { runId: C.RunId; assignmentId: C.AssignmentId }>(
  "callback",
  writers(false),
  ({ run_id: runId, assignment_id: assignmentId }) => {
    if (!C.validateRunId(runId) || !C.validateAssignmentId(assignmentId)) throw new Error("Invalid writer");
    return { runId, assignmentId };
  },
);

type Remark = C.WriterTalk["entries"][number] & { sequence: number; digest: C.Digest } & (
    | { kind: "remark" }
    | { kind: "answer"; askId: string; optionId: string }
  );

// An answer keeps its original addressee. Only a new writer on the same pass can take over after a fenced failover.
const addressed = (run: "$1" | "w.run_id") => `(m.run_id=${run} or exists(
 select from public.runs prior join public.run_fences f using(project_id,run_id)
 join public.runs replacement using(project_id,item_id,assignment_id,traversal_id)
 where prior.run_id=m.run_id and f.run_state->>'tag'='superseded' and f.reason='stop'
 and replacement.run_id=${run} and public.run_began_at(replacement.run_id)>public.run_began_at(prior.run_id)
 and ${writing("replacement.run_id")}))`;

const answers = "exists(select from public.asks a where a.project_id=m.project_id and a.answer_id=m.citation_id)";
/** What run $1 on assignment $2 can receive. A direct remark belongs to its item until a turn that quotes it commits.
 * How the run it was given to ended doesn't matter. A turn that quotes it keeps it until abandoned, which is final:
 * a reserved turn can still commit its copy. */
const receivable = `m.item_id=(select item_id from public.runs where run_id=$1)
 and (not ${answers} or (m.assignment_id=$2 and ${addressed("$1")}))
 and not exists(select from public.turns t where t.assignment_id=m.assignment_id
   and t.logical_turn_seq=m.logical_turn_seq and t.abandon_reason is null)`;

export const remarks = declare<[string], Remark>(
  "callback",
  `with writers as (${writers(true)})
 select m.project_id,m.item_id,m.citation_id,m.sequence,c.body,a.ask_id,a.option_id,a.run_id as asker,
 case when a.ask_id is null then coalesce(case when t.checkpoint_id is not null then t.run_id end, reached.run_id, m.run_id)
 else m.run_id end as run_id,
 case when t.checkpoint_id is not null or reached.run_id is not null then 'received'
 when w.run_id is not null then 'pending'
 when a.ask_id is null and i.status in ('running','paused','parked_migration','parked_runtime') then 'pending'
 else 'cancelled' end as state
 from public.owner_remarks m join public.items_projection i using(project_id,item_id)
 left join public.visible_citations c using(project_id,item_id,citation_id)
 left join public.turns t using(project_id,assignment_id,logical_turn_seq)
 left join public.reached_remarks reached using(project_id,citation_id)
 left join public.asks a on a.project_id=m.project_id and a.answer_id=m.citation_id
 left join writers w on a.ask_id is not null and ${addressed("w.run_id")}
 where m.item_id=$1 order by m.sequence`,
  (row) => {
    const { citation_id: id, run_id: runId, state, ask_id: askId, option_id: optionId } = row;
    const citation = byItem.decode(row);
    if (
      citation.citationId !== id ||
      citation.projectId !== row.project_id ||
      citation.itemId !== row.item_id ||
      !C.validateRunId(runId) ||
      (state !== "received" && state !== "pending" && state !== "cancelled")
    )
      throw new Error("Invalid remark");
    const entry: C.WriterTalk["entries"][number] = { id, runId, text: citation.text, state };
    const saved = { ...entry, sequence: counter(row.sequence), digest: citation.textDigest };
    if (askId === null) return { ...saved, kind: "remark" };
    if (!C.validateId(askId) || !C.validateId(optionId) || row.asker !== runId) throw new Error("Invalid answer");
    return { ...saved, kind: "answer", askId, optionId };
  },
);
export const post = declare<[string, string, string, number, string, string], void>(
  "callback",
  "insert into public.owner_remarks values ($1,$2,$3,$4,$5,$6,null)",
  () => {},
);

interface Pending {
  citation: C.Citation;
  possiblySeen: boolean;
  sequence: number;
  answer?: { askId: string; optionId: string };
}
const ownerWords = `select c.body,m.run_id,a.run_id as asker,m.citation_id,m.item_id,m.project_id,m.sequence,m.logical_turn_seq,a.ask_id,a.option_id
   from public.owner_remarks m left join public.visible_citations c using(project_id,item_id,citation_id)
   left join public.asks a on a.project_id=m.project_id and a.answer_id=m.citation_id`;

/** $3 tells whether the run is the item's writer. For another run no direct remark is read. */
export const pending = declare<[string, string, boolean], Pending>(
  "callback",
  `${ownerWords}
   where ${receivable} and ($3::boolean or ${answers}) order by m.sequence`,
  (row) => {
    const citation = byItem.decode(row);
    if (
      citation.citationId !== row.citation_id ||
      citation.itemId !== row.item_id ||
      citation.projectId !== row.project_id ||
      citation.kind !== "owner_verbatim"
    )
      throw new Error("Invalid remark");
    const entry = { citation, sequence: counter(row.sequence), possiblySeen: row.logical_turn_seq !== null };
    const { ask_id: askId, option_id: optionId } = row;
    if (askId === null) return entry;
    if (!C.validateId(askId) || !C.validateId(optionId) || row.asker !== row.run_id)
      throw new Error("Invalid selection");
    return { ...entry, answer: { askId, optionId } };
  },
);
/** A review or the writer reads the whole ticket's conversation without taking delivery. */
export const decisions = declare<[string], Pending>(
  "callback",
  `${ownerWords} where m.item_id=$1 and c.body is not null order by m.sequence`,
  pending.decode,
);
/** The run that is shown a direct remark takes it over. An answer keeps the run that asked. */
export const bindRemarks = declare<[string, string, number, readonly string[]], string>(
  "callback",
  `update public.owner_remarks m set run_id=case when ${answers} then m.run_id else $1 end,assignment_id=$2,logical_turn_seq=$3
 where citation_id=any($4) and ${receivable}
 returning citation_id`,
  (r) => String(r.citation_id),
);
export const directWaiting = declare<[string, string], boolean>(
  "callback",
  `select from public.owner_remarks m where ${receivable} and not ${answers} limit 1`,
  () => true,
);
export const markReached = declare<[string, string, number], void>(
  "callback",
  `insert into public.reached_remarks(project_id,citation_id,run_id)
   select project_id,citation_id,run_id from public.owner_remarks m
   where m.run_id=$1 and m.assignment_id=$2 and m.logical_turn_seq=$3 and not ${answers}
   on conflict do nothing`,
  () => {},
);
export const waiting = declare<[string, string], boolean>(
  "callback",
  `select from public.owner_remarks m where ${receivable}
 union all select from public.deliveries where assignment_id=$2 and delivery->>'resolvedRunId'=$1
  and logical_turn_seq is null and delivery->>'state'='pending' limit 1`,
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

// Cancelled questions and unposted proposals leave no choice open. Only IDs enter the approval mark.
export const openQuestions = declare<[string], string>(
  "callback",
  `select a.ask_id from public.asks a join public.runs r using(project_id,run_id,assignment_id)
   where r.item_id=$1 and a.open and a.message_id is not null order by a.ask_id`,
  ({ ask_id }) => {
    if (!C.validateId(ask_id)) throw new Error("Invalid question");
    return ask_id;
  },
);
