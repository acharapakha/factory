import {
  type ItemId,
  type ItemRunSpend,
  type RunConversation,
  type SettingsValues,
  validateId,
  validateInstant,
  validateItemId,
  validateRunConversation,
  validateRunId,
  validateSettingsPatchForProject,
  validateWorkTypePackEntry,
} from "@acharapakha/factory-contracts";
import { declare } from "./declare.ts";
import { type AttemptUsage, attemptRows, decodeAttempt, itemAttempts, itemAttemptUsage } from "./runs.ts";

interface SpendStart {
  itemId: ItemId;
  workType: string | null;
  ticket: { connectorId: string; sourceObjectId: string; ticketIdentifier: string; tryNumber: number } | null;
  settings: { cap: SettingsValues["spend.hard_cap"]; warnThresholds: number[]; softTokenBudget?: number } | null;
}

// A start can precede its item projection. An item without a ticket still belongs to the project.
// Group tickets newest first, keeping try order within each. Unlinked items start at their first transition.
// Before the first decision use the latest resolved settings. Revisions alone only order one machine.
export const spendStarts = declare<[], SpendStart>(
  "callback",
  `with starts as (
   select project_id,item_id,intake_id,connector_id,source_object_id,try_number,ticket->>'identifier' as identifier,work_type,
     max(received_at) over (partition by connector_id,source_object_id) as latest_start
   from public.intakes where try_number is not null
 ), last_decision as (
   select distinct on (r.project_id,r.item_id) r.project_id,r.item_id,m.snapshot_id
   from public.turn_meter m join public.runs r using(project_id,run_id)
   order by r.project_id,r.item_id,m.decided_at desc,m.run_id,m.logical_turn_seq desc,m.generation desc
 )
 select item_id,coalesce(i.work_type,s.work_type) as work_type,connector_id,source_object_id,try_number,identifier,
   v.snapshot#>'{values,spend.hard_cap}' as cap,v.snapshot#>'{values,spend.warn_thresholds}' as thresholds,
   o.preconditions#>'{start,workTypeEntry}' as entry
 from starts s full join public.items_projection i using(project_id,item_id)
 left join last_decision d using(project_id,item_id)
 left join public.outbox o on o.project_id=s.project_id and o.target_ref=s.item_id and o.dedupe_key=s.intake_id
   and o.kind=1 and o.contract='urn:factory:pipeline:BoundIntakeSignal:1'
 left join public.activity_results a on s.item_id is null and a.operation='pipeline.recordTransition.v1'
   and a.result->>'itemId'=i.item_id and a.result->>'revision'='1'
 left join public.settings_snapshots v on v.snapshot_id=coalesce(d.snapshot_id,(
   select snapshot_id from public.settings_snapshots
   order by (snapshot->>'resolvedAt')::timestamptz desc,revision desc,snapshot_id limit 1))
 order by latest_start desc nulls last,(a.result->>'recordedAt')::timestamptz desc nulls last,
   connector_id,source_object_id,try_number,item_id`,
  (row) => {
    const {
      item_id: itemId,
      work_type: workType,
      connector_id: connectorId,
      source_object_id: sourceObjectId,
      identifier: ticketIdentifier,
      try_number: tryNumber,
    } = row;
    if (!validateItemId(itemId) || (workType !== null && !validateId(workType))) throw new Error("Invalid spend item");
    let ticket = null;
    if (tryNumber !== null) {
      if (
        !validateId(connectorId) ||
        !validateId(sourceObjectId) ||
        !validateId(ticketIdentifier) ||
        typeof tryNumber !== "number" ||
        !Number.isSafeInteger(tryNumber) ||
        tryNumber < 1
      )
        throw new Error("Invalid spend ticket");
      ticket = { connectorId, sourceObjectId, ticketIdentifier, tryNumber };
    }
    const patch: unknown = { "spend.hard_cap": row.cap, "spend.warn_thresholds": row.thresholds };
    if ((row.cap == null) !== (row.thresholds == null) || !validateSettingsPatchForProject(patch))
      throw new Error("Invalid spend settings");
    const cap = patch["spend.hard_cap"];
    const warnThresholds = patch["spend.warn_thresholds"];
    const entry = row.entry;
    if (entry != null) {
      if (!validateWorkTypePackEntry(entry) || entry.definition.typeId !== workType)
        throw new Error("The item's stored work type is invalid.");
      if (!cap || cap.variant === "off") {
        const { softTokenBudget, warnPercent } = entry.defaultBudget;
        return {
          itemId,
          workType,
          ticket,
          settings: {
            cap: { variant: "off" },
            softTokenBudget,
            warnThresholds: warnPercent.map((percent) => percent / 100),
          },
        };
      }
    }
    return { itemId, workType, ticket, settings: cap && warnThresholds ? { cap, warnThresholds } : null };
  },
);

interface SpendAttempt extends Omit<AttemptUsage, "receivedAt"> {
  itemId: ItemId;
  decidedAt: string | null;
  receivedAt: string | null;
  pending: boolean;
}

// A refusal or a proven non-launch creates no gap. Never discard an actual report.
export const spendRows = `select a.*,m.decided_at,
   a.new_input_tokens is null and a.reserved and f.generation=a.generation and f.attempt_id is not null
   and not f.terminal and f.run_state->>'tag' not in ('completed','cancelled','failed','superseded')
   and i.status not in ('delivered','failed','closed','cancelled')
   and coalesce(i.route->-1->>'traversalId'=a.traversal_id,true) as pending
 from (${attemptRows}) a
 join public.run_fences f using(project_id,run_id)
 join public.items_projection i using(project_id,item_id)
 left join public.turn_meter m on (m.project_id,m.run_id,m.generation,m.logical_turn_seq)=
   (a.project_id,a.run_id,a.generation,a.logical_turn_seq)
 where a.new_input_tokens is not null
   or (m.decision is null and a.abandon_reason is distinct from 'nothing_presented')
   or (m.decision='allow' and m.not_launched is not true)`;

export const itemSpendAttempts: typeof itemAttemptUsage = declare(
  "callback",
  itemAttempts(spendRows),
  itemAttemptUsage.decode,
);

function decodeSpendAttempt(row: Readonly<Record<string, unknown>>): SpendAttempt {
  const { item_id: itemId, decided_at: decidedAt, pending } = row;
  if (!validateItemId(itemId) || (decidedAt !== null && !(decidedAt instanceof Date)) || typeof pending !== "boolean")
    throw new Error("Invalid spend attempt");
  const { receivedAt, ...attempt } = decodeAttempt(row);
  return {
    ...attempt,
    itemId,
    decidedAt: decidedAt?.toISOString() ?? null,
    receivedAt: receivedAt?.toISOString() ?? null,
    pending,
  };
}

export const spendAttempts = declare<[], SpendAttempt>(
  "callback",
  `${spendRows} order by a.item_id,a.run_id,a.logical_turn_seq,a.generation`,
  decodeSpendAttempt,
);

export const runSpendAttempts = declare<[readonly string[]], SpendAttempt>(
  "callback",
  `select * from (${spendRows}) a where item_id=any($1) order by run_id,logical_turn_seq,generation`,
  decodeSpendAttempt,
);

type RunDetails = Pick<
  ItemRunSpend["runs"][number],
  "runId" | "part" | "program" | "model" | "startedAt" | "endedAt" | "state" | "reason"
> & {
  itemId: ItemId;
  conversation: RunConversation;
  changed: boolean;
  objection: boolean;
  task: string | null;
  interrupt: string | null;
};

// Before assembly the runtime resolution is what links a run to its item.
// A takeover outranks a round continuation, and both outrank ordinary starts and resumes.
export const spendRuns = declare<[readonly string[]], RunDetails>(
  "callback",
  `with linked as (
    select project_id,item_id,run_id,provider as program,head_revision is not null as changed
    from public.runs where item_id=any($1)
    union
    select p.project_id,p.item_id,f.run_id,null,false from public.stage_runtime_pins p
    join public.activity_results a on a.result->>'stageRuntimeRef'=p.stage_runtime_ref
      and a.operation='releases.resolveRuntime.v1'
    join public.run_fences f on f.project_id=p.project_id and a.workflow_id='run/'||f.run_id
    where p.item_id=any($1) and not exists (
      select from public.runs r where (r.project_id,r.run_id)=(f.project_id,f.run_id))
  )
  select l.item_id,l.run_id,l.program,l.changed,s.model,s.part,s.task,coalesce(s.objection,false) as objection,
    f.run_state#>>'{interrupt,kind}' as interrupt,f.run_state->>'tag' as state,f.run_state->>'reason' as reason,
    first.recorded_at as started_at,last.recorded_at as ended_at,c.decision as conversation
  from linked l join public.run_fences f using(project_id,run_id)
  left join lateral (
    select v.launch_content->>'model' as model,
      coalesce(v.launch_content#>>'{research,kind}',v.launch_content#>>'{delegation,variant}',
        v.launch_content#>>'{review,focus}') as task,
      v.launch_content#>'{workspace,earlier,objection}' is not null as objection,
      case when v.launch_content#>>'{delegation,variant}'='helper' then 'helped'
           when v.launch_content ? 'review' then 'reviewed'
           when v.launch_content ? 'research' then 'planned'
           when v.launch_content->>'writer'='true' then 'wrote' end as part
    from public.session_assemblies a join public.visible_launch_content v using(project_id,session_id)
    where (a.project_id,a.run_id)=(l.project_id,l.run_id)
    order by a.generation desc limit 1
  ) s on true
  left join lateral (
    select a.result->>'recordedAt' as recorded_at from public.activity_results a
    where a.workflow_id='run/'||l.run_id and a.operation='session.recordTransition.v1' and a.result->>'revision'='1'
    order by a.effect_seq limit 1
  ) first on true
  left join lateral (
    select a.result->>'recordedAt' as recorded_at from public.activity_results a
    where a.workflow_id='run/'||l.run_id and a.operation='session.recordTransition.v1'
      and f.run_state->>'tag' in ('completed','cancelled','failed','superseded')
      and a.result->>'revision'=f.revision::text
    order by a.effect_seq desc limit 1
  ) last on true
  left join lateral (
    select decision from public.run_conversations c
    where (c.project_id,c.run_id)=(l.project_id,l.run_id)
    order by case
      when c.decision in ('started','live_resumed','resumed') then 2
      when c.decision = 'round_resumed' then 1
      else 0
    end,c.logical_turn_seq desc,c.generation desc limit 1
  ) c on true
  order by started_at nulls last,public.run_began_at(l.run_id),l.run_id`,
  ({
    item_id: itemId,
    changed,
    objection,
    task,
    interrupt,
    run_id: runId,
    program,
    model,
    part,
    started_at: startedAt,
    ended_at: endedAt,
    conversation = null,
    state,
    reason,
  }) => {
    if (
      !validateItemId(itemId) ||
      typeof changed !== "boolean" ||
      typeof objection !== "boolean" ||
      (task !== null && !validateId(task)) ||
      (interrupt !== null && !validateId(interrupt)) ||
      !validateRunId(runId) ||
      (program !== null && !validateId(program)) ||
      (model !== null && typeof model !== "string") ||
      (part !== null && part !== "wrote" && part !== "reviewed" && part !== "planned" && part !== "helped") ||
      (startedAt !== null && !validateInstant(startedAt)) ||
      (endedAt !== null && !validateInstant(endedAt)) ||
      !validateRunConversation(conversation) ||
      !validateId(state) ||
      (reason !== null && !validateId(reason))
    )
      throw new Error("Invalid spend run");
    return {
      itemId,
      changed,
      objection,
      task,
      interrupt,
      runId,
      program,
      model,
      part,
      startedAt,
      endedAt,
      conversation,
      state,
      reason,
    };
  },
);
