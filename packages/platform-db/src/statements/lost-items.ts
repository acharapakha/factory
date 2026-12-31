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
 where o.kind=1 and o.target_ref=any($1::varchar[]) and (
   (o.state=2 and o.failure_code='workflow_missing' and coalesce(i.status,'received') not in ('closed','cancelled','failed'))
   or (o.state=3 and o.delivery_outcome='workflow_missing'
   and o.payload->>'expectedRevision'=coalesce(i.revision,0)::text))
   and not exists(select from public.outbox a
     where (a.project_id,a.kind,a.target_ref,a.contract)=(o.project_id,1,o.target_ref,o.contract)
       and a.state=2 and a.delivery_outcome='applied' and a.payload->>'variant'='cancel'
       and a.payload->>'runId' is null and a.payload->>'expectedRevision'=i.revision::text)`,
  ({ target_ref: id }) => {
    if (!validateId(id)) throw new Error("Invalid stored item");
    return id;
  },
);

export const markMissing = declare<[string, string | null], void>(
  "callback",
  `update public.outbox set failure_code=$2 where target_ref=$1 and state=2
    and contract='urn:factory:pipeline:BoundIntakeSignal:1' and dedupe_key=payload->>'intakeId'
    and failure_code is distinct from $2 and ($2 is not null or failure_code in ('workflow_missing','wait_review','wait_restart','wait_expired'))`,
  () => {},
);

// Kept on the original start, as a missing workflow is. That one says more, so it is never overwritten here.
// A queued restart is said until the next look.
const standstill = "failure_code in ('wait_answer','wait_lost','wait_unknown','wait_restart')";
/** Each item's code, or null once it no longer stands still. */
export const noteStandstills = declare<[string], void>(
  "callback",
  `update public.outbox o set failure_code=n.value from jsonb_each_text($1::jsonb) n
    where o.target_ref=n.key and o.state=2 and o.contract='urn:factory:pipeline:BoundIntakeSignal:1'
      and o.dedupe_key=o.payload->>'intakeId' and o.failure_code is distinct from n.value
      and (o.failure_code is null or o.${standstill})`,
  () => {},
);
export const standstills = declare<[readonly string[]], { itemId: string; found: string }>(
  "callback",
  `select target_ref,case when failure_code='wait_expired' then 'lost' else substr(failure_code,6) end as found from public.outbox
    where kind=1 and target_ref=any($1::varchar[]) and state=2 and (${standstill} or failure_code in ('wait_review','wait_expired'))`,
  ({ target_ref: itemId, found }) => {
    if (!validateId(itemId) || !validateId(found)) throw new Error("Invalid stored standstill");
    return { itemId, found };
  },
);

// Only the original start supplies input.
const VALID_START = `source as (
    select o.*,o.preconditions->'start' as input,coalesce(p.status,'received') as status,
      coalesce(p.revision,0) as revision,p.route,p.manifest_id,p.route->-1 as visit,
      case when p.status='stopping' then (select e#>'{body,data,value}'
        from jsonb_array_elements(public.item_evidence($1,5000)->'entries') e where e->>'id'=p.fact_ref) end as cancel
    from public.intakes i join public.outbox o on (o.project_id,o.target_ref,o.dedupe_key)=(i.project_id,i.item_id,i.intake_id)
    left join public.items_projection p on (p.project_id,p.item_id)=(i.project_id,i.item_id)
    where i.item_id=$1 and i.try_number is not null and o.state=2 and o.contract='urn:factory:pipeline:BoundIntakeSignal:1'
  ), valid as (
    select * from source where input->>'kind'='start' and input->>'itemId'=$1 and input->>'projectId'=project_id::text
      and jsonb_typeof(input->'waiters')='array' and not input ? 'state'
      and jsonb_typeof(input#>'{workDefinition,requiredOutputs}')='array' and input->'stagePlans' ? (input#>>'{workDefinition,initialStage}')
      and input#>>'{intake,projectId}'=project_id::text and input#>>'{intake,sourceObjectId}' is not null
      and (visit is null or (visit ? 'traversalSeq' and input->'stagePlans' ? (visit->>'stageId')))
      and (status not in ('running','paused') or manifest_id is not null)
      and (status<>'stopping' or cancel->>'toState'='stopping')
  )`;
// Each of these keeps the item from starting paid work, so a restart waits until the relay has settled it.
const HALT_QUEUED = `select from public.outbox where state=1 and target_ref=$1
      and contract='urn:factory:pipeline:OwnerCommand:1' and payload->>'variant' in ('cancel','pause','stop') and not payload ? 'runId'`;

/**
 * Whether a restart could begin once the item's workflow has closed, and would do again only what the item waits for.
 * A restarted workflow doesn't enter its last stage but the one that `resumeStored` in the pipeline chooses: `implement`
 * once the item has been there, `investigate` once research has its brief, and otherwise the first. Only when that is the
 * stage of the current visit is no finished stage paid for twice. A stored research or bug result of this visit would be,
 * too, and so would a plan that its writer has split up, with the parts that its helpers have finished.
 * Not within an hour of the last one: a ticket that comes to stand still again and again must not start paid runs without
 * a pause. Nor while a message to it is undelivered: its workflow may already have it, and without a workflow it would be
 * refused.
 */
export const restartable = declare<[string], boolean>(
  "callback",
  `with ${VALID_START} select true as yes from valid
    where visit->>'stageId'=case when route @> '[{"stageId":"implement"}]' then 'implement'
      when input#>>'{workDefinition,typeId}'='research' and exists(select from public.stage_outputs where item_id=$1
        and output_id='brief' and traversal_id in (select step->>'traversalId' from jsonb_array_elements(route) step)) then 'investigate'
      else input#>>'{workDefinition,initialStage}' end
    and not exists(select from public.runs r join public.turns t using(project_id,run_id) where r.item_id=$1
      and r.traversal_id=visit->>'traversalId' and (t.checkpoint->>'resultDigest' is not null or t.checkpoint->'delegationHead' is not null))
    and not exists(select from public.outbox where kind=1 and state=1 and target_ref=$1)
    and not exists(select from public.outbox where kind=1 and target_ref=$1 and dedupe_key like 'recover-%'
      and contract='urn:factory:pipeline:BoundIntakeSignal:1' and created_at>statement_timestamp()-interval '1 hour')`,
  () => true,
);

// Concurrent sweeps share the outbox key of the closed execution.
export const restart = declare<[string, string], boolean>(
  "callback",
  `with ${VALID_START}, queued as (
    insert into public.outbox(project_id,id,kind,dedupe_key,target_ref,contract,payload,preconditions,state,created_at,next_try,attempt_count)
    select project_id,gen_random_uuid(),1,'recover-'||$2,target_ref,contract,payload,
      jsonb_set(preconditions,'{start,recovery}',jsonb_build_object(
        'execution',$2::text,'status',status,'revision',revision,'manifestId',manifest_id,'visit',visit,
        'commandKey',cancel->>'commandKey','effectSeq',(select coalesce(max(effect_seq),0)
          from public.activity_results where workflow_id='wi/'||$1),
        'joins',(select coalesce(max((body#>>'{request,number}')::bigint),0)
          from public.ship_records where kind='joined' and subject_id=$1),
        'publishing',input#>>'{workDefinition,typeId}'='research' and exists(select from public.stage_outputs
          where item_id=$1 and output_id='report' and traversal_id=visit->>'traversalId' and visit->>'stageId'='review'),
        'chosen',exists(select from public.research_directions
          where item_id=$1 and choice<>'decline' and traversal_id=visit->>'traversalId'),
        'earlier',(select count(*) from public.outbox r
          where (r.project_id,r.kind,r.target_ref,r.contract)=(valid.project_id,1,$1,valid.contract)
            and jsonb_array_length(r.preconditions#>'{start,recovery,committedOutputs}')=cardinality(outputs)),
        'committedOutputs',outputs)),
      1,statement_timestamp(),statement_timestamp(),0 from valid
      cross join lateral (select array(select output_id from public.stage_outputs where item_id=$1
        and traversal_id in (select step->>'traversalId' from jsonb_array_elements(route) step)) as outputs) stored
    where not exists(${HALT_QUEUED})
    on conflict (project_id,kind,target_ref,topic,dedupe_key) do nothing returning true
  ) select exists(select from queued) as queued from valid`,
  ({ queued }) => queued === true,
);

export const restartOf = declare<[string, string], boolean>(
  "callback",
  `select from public.outbox where kind=1 and state<>3 and target_ref=$1 and dedupe_key='recover-'||$2
    and contract='urn:factory:pipeline:BoundIntakeSignal:1'`,
  () => true,
);

// Recheck under the item and run locks before stopping anything.
export const heldForOwner = declare<[string, readonly RunId[]], "held" | "expired">(
  "callback",
  `select exists(select from public.step_reports r where r.step_id=s.step_id and r.disposition='pending') as expired
   from public.human_steps s where s.item_id=$1 and s.outcome is null
   union all select wait_until<=statement_timestamp() from public.asks where run_id=any($2) and open
   union all select false from public.run_fences where run_id=any($2) and run_state->>'tag' in ('stopped','awaiting_approval')
   order by expired limit 1`,
  ({ expired }) => (expired === true ? "expired" : "held"),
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

/** What an open item waits for, as its workflow says. */
export interface ItemWaits {
  readonly approvalId: string | null;
  readonly approved?: boolean;
  readonly stepIds: readonly string[];
  /** Those of the steps whose workflow at the desk has closed. Nobody can answer them any more. */
  readonly closedStepIds: readonly string[];
  readonly runIds: readonly string[];
  /** The owner's choice of a research direction. */
  readonly direction: boolean;
  /** The runs that the item waits for have closed. */
  readonly runClosed: boolean;
}

/**
 * `answerId`: the delivery of the newest stored answer. `sending`: it has not left yet, or only just. `held`: a person,
 * an access or quota is what the item waits for.
 */
export const standing = declare<
  [string, string],
  { held: boolean; answerId: string | null; sending: boolean; expected: boolean }
>(
  "callback",
  `with waits as (
    select * from jsonb_to_record($2::jsonb) as w("approvalId" varchar,approved boolean,"stepIds" varchar[],"closedStepIds" varchar[],
      "runIds" varchar[],direction boolean,"runClosed" boolean)
  ), reports as (
    select r.step_id,r.report_id from public.step_reports r cross join waits
    where r.step_id=any("stepIds") and not r.step_id=any("closedStepIds") and r.disposition='pending'
  ), pending_answers as (
    select a.run_id,a.answer_id from public.asks a join public.run_fences f using(project_id,run_id)
    join public.owner_remarks m on (m.project_id,m.citation_id)=(a.project_id,a.answer_id)
    cross join waits where a.run_id=any("runIds") and f.run_state->>'tag' in ('awaiting_input','idle')
      and m.logical_turn_seq is null and not exists(select from public.asks b
        where (b.project_id,b.run_id)=(a.project_id,a.run_id) and b.logical_turn_seq>a.logical_turn_seq)
  ), answer as (
    select o.id,o.state=1 or greatest(o.created_at,o.delivered_at)>statement_timestamp()-interval '30 seconds' as sending
    from public.outbox o cross join waits where o.kind=1 and o.target_ref=any(array[$1::varchar]||"runIds"||"stepIds") and (
      (o.contract='urn:factory:pipeline:PipelineApprovalResolved:1' and o.target_ref=$1
        and o.payload->>'approvalId'="approvalId" and (approved is not true or o.payload->>'state'='voided'))
      or (o.contract='urn:factory:human-desk:HumanReportRef:1' and exists(
        select from reports where step_id=o.target_ref and report_id=o.payload->>'reportId'))
      or (o.contract='urn:factory:human-desk:HumanStepClosedSignal:1' and o.target_ref=$1 and o.payload#>>'{outcome,stepId}'=any("stepIds"))
      or (o.contract='urn:factory:pipeline:DirectionReceived:1' and o.target_ref=$1 and direction and exists(
        select from public.items_projection i where i.item_id=$1 and i.route->-1->>'traversalId'=o.payload->>'traversalId'))
      or (o.contract='urn:factory:session:MailboxWakeup:1' and o.target_ref=any("runIds") and not "runClosed" and exists(
        select from pending_answers where run_id=o.target_ref and answer_id=o.payload->>'eventId')))
    order by o.created_at desc,o.id limit 1
  ) select (select id from answer) as answer_id,coalesce((select sending from answer),false) as sending,
    (direction and exists(select from public.research_directions where item_id=$1))
      or exists(select from pending_answers)
      or exists(select from public.run_fences where run_id=any("runIds") and run_state->>'tag'='awaiting_input') as expected,
    exists(select from public.approvals where item_id=$1 and state='pending')
      or exists(select from public.items_projection where item_id=$1 and status<>'running')
      or exists(select from public.human_steps s where s.step_id=any("stepIds") and not s.step_id=any("closedStepIds")
        and s.outcome is null and not exists(select from reports where step_id=s.step_id))
      or exists(select from public.run_fences f where f.run_id=any("runIds") and (
        f.run_state->>'tag' in ('stopped','suspended','awaiting_approval')
        or (not coalesce(${ended},false) and exists(select from public.asks a
          where (a.project_id,a.run_id)=(f.project_id,f.run_id) and a.open
            and (not "runClosed" or a.wait_until>statement_timestamp()))))) as held from waits`,
  ({ held, answer_id: answerId, sending, expected }) => {
    if (answerId !== null && typeof answerId !== "string") throw new Error("Invalid stored answer");
    return { held: held === true, answerId, sending: sending === true, expected: expected === true };
  },
);

/**
 * Hands a stored answer to its workflow once more, as a delivery of its own: the server drops a repeat of the same one.
 * Its receiver applies an answer once, however often it comes. The key allows one repeat, which is never repeated itself.
 */
export const sendAgain = declare<[string], boolean>(
  "callback",
  `insert into public.outbox(project_id,id,kind,dedupe_key,target_ref,contract,payload,preconditions,state,created_at,next_try,attempt_count)
   select project_id,gen_random_uuid(),1,'again-'||id,target_ref,contract,payload,preconditions,1,
     statement_timestamp(),statement_timestamp(),0 from public.outbox where id=$1 and dedupe_key not like 'again-%'
   on conflict (project_id,kind,target_ref,topic,dedupe_key) do nothing returning true`,
  () => true,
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
