import * as C from "@acharapakha/factory-contracts";
import { declare } from "./declare.ts";

const columns = `project_id,handoff_id,format,item_id,run_id,attempt_id,program_start,author,role,
 type_of_work,result,smooth,claims,labels,facts,revision,replaces,recorded_at`;

/**
 * The handoff of a run: the agent's own if $4 is given, and otherwise the one that the factory writes from its records.
 * The factory's never replaces an agent's, and a repeat with the same result changes nothing. A run without an item
 * never had an agent and gets none.
 */
export const recordHandoff = declare<
  [id: string, runId: string, programStart: string | null, handoff: string | null, labels: string | null],
  true
>(
  "callback",
  `insert into public.handoffs(${columns})
 select r.project_id,$1,1,r.item_id,r.run_id,a.attempt_id,coalesce($3,p.program_start),
   case when $4::jsonb is null then 'factory' else 'agent' end,coalesce(l.role,'unknown'),
   coalesce($4::jsonb->>'typeOfWork',l.work,'other'),coalesce($4::jsonb->>'result',e.result),
   coalesce($4::jsonb->>'smooth','unknown'),$4::jsonb,$5::jsonb,null,
   coalesce(l.read_head,t.checkpoint->'completion'->>'wipCommit',r.head_revision),c.handoff_id,clock_timestamp()
 from public.runs r join public.run_fences f using(project_id,run_id)
 join public.items_projection i using(project_id,item_id)
 left join lateral (
   select t.checkpoint from public.turns t
   where t.project_id=r.project_id and t.assignment_id=r.assignment_id and t.run_id=r.run_id
     and t.checkpoint->'outcome'->>'turnOutcome'='result'
   order by t.logical_turn_seq desc limit 1
 ) t on true
 left join lateral (
   select a.attempt_id from public.attempts a where a.project_id=r.project_id and a.run_id=r.run_id
     and ($3::text is null or a.attempt_id=t.checkpoint->'completion'->'fence'->>'attemptId')
   order by a.generation desc limit 1
 ) a on true
 left join lateral (
   select t.checkpoint->>'programStart' as program_start from public.turns t
   where t.project_id=r.project_id and t.assignment_id=r.assignment_id and t.run_id=r.run_id
     and t.checkpoint#>>'{completion,fence,attemptId}'=a.attempt_id and t.checkpoint ? 'programStart'
   order by t.logical_turn_seq desc limit 1
 ) p on true
 left join lateral (
   select case when v.launch_content ? 'review' then 'reviewer'
               when v.launch_content ? 'research' then 'researcher'
               when v.launch_content#>>'{delegation,variant}'='helper' then 'helper'
               when v.launch_content->>'writer'='true' then 'writer' end as role,
     case when v.launch_content ? 'review' then 'review'
          when v.launch_content ? 'research' then case
            when i.work_type='retro' then 'retrospective'
            when v.launch_content#>>'{research,kind}'='triage' then 'triage'
            when v.launch_content#>>'{research,kind}'='test' then 'reproduction'
            when v.launch_content#>>'{research,plan}'='true' then 'decision'
            else 'research' end
          when v.launch_content#>'{workspace,earlier,objection}' is not null then 'repair'
          when v.launch_content->>'writer'='true' then 'implementation' end as work,
     case when v.launch_content ?| array['review','research']
       then v.launch_content->'workspace'->>'baseRevision' end as read_head
   from public.session_assemblies s join public.visible_launch_content v using(project_id,session_id)
   where s.project_id=r.project_id and s.run_id=r.run_id order by s.generation desc limit 1
 ) l on true
 cross join lateral (
   select case when f.run_state->>'tag' in ('failed','cancelled') then f.run_state->>'tag'
               when f.run_state->>'tag' in ('superseded','stopped') then 'interrupted'
               when f.run_state->>'tag'='completed' or t.checkpoint is not null then 'done'
               when f.run_state->>'tag' in ('awaiting_input','awaiting_approval') then 'blocked'
               else 'interrupted' end as result
 ) e
 left join public.handoffs c on c.project_id=r.project_id and c.run_id=r.run_id and c.role<>'question'
   and not exists (select from public.handoffs n where n.project_id=c.project_id and n.replaces=c.handoff_id)
 where r.run_id=$2 and ($4::jsonb is not null or c.handoff_id is null or (c.author='factory' and c.result<>e.result))
 returning true`,
  () => true,
);

/**
 * A short run that answered one question, with the agent's handoff or the one that the factory writes for it. One that is
 * written before its end is dated to the deadline and stays unread until then, so it speaks only if nothing else was
 * written. The first record of an end stays.
 */
export const recordQuestion = declare<
  [
    projectId: string,
    id: string,
    itemId: string,
    runId: string | null,
    attemptId: string | null,
    programStart: string,
    typeOfWork: string,
    result: string,
    facts: string,
    replaces: string | null,
    deadline: number | null,
    handoff: string | null,
    labels: string | null,
    revision: string | null,
  ],
  void
>(
  "callback",
  `insert into public.handoffs(${columns})
 select $1::uuid,$2,1,$3,$4,$5,$6,case when $12::jsonb is null then 'factory' else 'agent' end,'question',
   coalesce($12::jsonb->>'typeOfWork',$7),coalesce($12::jsonb->>'result',$8),coalesce($12::jsonb->>'smooth','unknown'),
   $12::jsonb,$13::jsonb,$9::jsonb,$14::text,
   (select h.handoff_id from public.handoffs h where h.project_id=$1::uuid and h.handoff_id=$10),
   coalesce(to_timestamp($11::bigint/1000.0),clock_timestamp())
 on conflict do nothing`,
  () => {},
);

/** Whatever its agent said before in the same run goes, too. A short question stands for itself. */
export const removeHandoff = declare<[id: string, itemId: string, commandKey: string], true>(
  "callback",
  `update public.handoffs h set claims=null,removed_by=$3
 from public.handoffs named
 where named.handoff_id=$1 and named.item_id=$2 and named.author='agent' and named.removed_by is null
   and h.project_id=named.project_id and h.author='agent' and h.removed_by is null
   and (h.handoff_id=named.handoff_id
     or (h.run_id=named.run_id and h.role<>'question' and named.role<>'question'))
 returning true`,
  () => true,
);

export interface StoredHandoff {
  readonly record: Omit<C.HandoffRecord, "facts" | "withheld">;
  readonly assignmentId: string | null;
  readonly traversalId: string | null;
  /** What the agent had read. The factory's own words need none. */
  readonly labels: C.Labels | null;
  readonly runState: string | null;
  /** What the factory recorded about a short run. */
  readonly measured: Pick<C.HandoffRecord["facts"], "durationMs" | "pricedUsd" | "question">;
  readonly summary: C.ChangeSummary | null;
}

// Only the last one of a run counts. A removed one hides what it replaced. A change is shown only with a run that made it.
const shown = `select h.*,to_char(h.recorded_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') as at,
   r.assignment_id,r.traversal_id,f.run_state->>'tag' as run_state,s.body as summary
 from public.handoffs h
 left join public.runs r on r.project_id=h.project_id and r.run_id=h.run_id
 left join public.run_fences f on f.project_id=h.project_id and f.run_id=h.run_id
 left join public.visible_change_summaries s on s.project_id=h.project_id and s.item_id=h.item_id
   and s.head_revision=h.revision and exists (
     select from public.turns t where t.project_id=h.project_id and t.assignment_id=r.assignment_id
       and t.run_id=h.run_id and t.checkpoint->'completion'->>'wipCommit'=h.revision)
 where h.removed_by is null and h.recorded_at<=clock_timestamp()
   and not exists (select from public.handoffs n where n.project_id=h.project_id and n.replaces=h.handoff_id)`;

function decode(row: Readonly<Record<string, unknown>>): StoredHandoff {
  const { assignment_id: assignmentId, traversal_id: traversalId, labels, facts, summary, run_state: runState } = row;
  const optional = {
    runId: row.run_id,
    attemptId: row.attempt_id,
    programStart: row.program_start,
    replaces: row.replaces,
    revision: row.revision,
    logRefs: row.log_refs,
    claims: row.claims,
  };
  const record: unknown = {
    format: row.format,
    handoffId: row.handoff_id,
    itemId: row.item_id,
    author: row.author,
    role: row.role,
    typeOfWork: row.type_of_work,
    result: row.result,
    smooth: row.smooth,
    recordedAt: row.at,
    facts: facts ?? {},
    ...Object.fromEntries(Object.entries(optional).filter(([, value]) => value !== null)),
  };
  if (
    !C.validateHandoffRecord(record) ||
    (assignmentId !== null && typeof assignmentId !== "string") ||
    (traversalId !== null && typeof traversalId !== "string") ||
    (runState !== null && typeof runState !== "string") ||
    (labels !== null && (!C.validateLabels(labels) || C.checkRules(labels).length > 0)) ||
    (record.author === "agent" && labels === null) ||
    (summary !== null && !C.validateChangeSummary(summary))
  )
    throw new Error("Invalid stored handoff");
  const { facts: measured, ...rest } = record;
  return { record: rest, assignmentId, traversalId, labels, runState, measured, summary };
}

/**
 * The handoffs of the item's runs, the oldest run first. An item that goes on with a change that the owner took over and
 * returned has those of the item before, too. Short questions stand for no work of their own.
 */
export const itemHandoffs = declare<[itemId: string], StoredHandoff>(
  "callback",
  `with recursive carried as (
   select $1::text collate "C" as item_id
   union select t.item_id::text from public.takeover_resolutions t join carried c on t.resolution=c.item_id
 ) ${shown} and h.item_id in (select item_id from carried) and h.role<>'question'
 order by public.run_began_at(h.run_id) nulls last,h.recorded_at`,
  decode,
);

export const handoffsById = declare<[ids: readonly string[]], StoredHandoff>(
  "callback",
  `${shown} and h.handoff_id=any($1)`,
  decode,
);

type Field = string | null;
/** The newest first. Words are looked for in what the agents said, never in text that is withheld. */
export const findHandoffs = declare<
  [
    itemIds: readonly string[] | null,
    words: readonly string[],
    author: Field,
    role: Field,
    typeOfWork: Field,
    result: Field,
    smooth: Field,
    after: Field,
    limit: number,
  ],
  StoredHandoff
>(
  "callback",
  `${shown} and ($1::text[] is null or h.item_id=any($1)) and ($3::text is null or h.author=$3)
   and ($4::text is null or h.role=$4) and ($5::text is null or h.type_of_work=$5)
   and ($6::text is null or h.result=$6) and ($7::text is null or h.smooth=$7)
   and ($8::text is null or (h.recorded_at,h.handoff_id)<(
     select c.recorded_at,c.handoff_id from public.handoffs c where c.project_id=h.project_id and c.handoff_id=$8))
   and (cardinality($2::text[])=0 or (h.labels->>'sensitive'='false' and not exists (
     select from unnest($2::text[]) word where position(lower(word) in (
       select coalesce(lower(string_agg(said#>>'{}',' ')),'') from jsonb_path_query(h.claims,'strict $.**') said
       where jsonb_typeof(said)='string'))=0)))
 order by h.recorded_at desc,h.handoff_id desc limit $9`,
  decode,
);
