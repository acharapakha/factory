import { validateId } from "@acharapakha/factory-contracts";
import { live } from "../directory.ts";
import { declare } from "./declare.ts";
import { HANDLED } from "./effects.ts";
import { approvals, deliveries, humanSteps, runs, turns } from "./projects.ts";
import { OPEN_WORK } from "./releases.ts";

// A verified call can still have applied=unknown. Otherwise require proof of no effect,
// including for steps that were in flight when the operation ended. A late success
// stays on the broker attempt even when a probe had already released the invocation.
// The owner can have dealt with a found push by hand. Only their stored answer proves that, whatever the push did.
// A recheck that finds the write leaves the receipt as it is, so also look at what was seen last.
const settled = `case
  when o.state='planned' then s.receipt @> '{"tag":"proposed","attempts":0,"applied":"not_applied"}'
  when s.receipt->>'tag'='verified' then s.receipt->>'how' in ('probe','owner_adopted')
  when o.state='complete' then false
  when s.${HANDLED} then o.body->'pushAnswer'->>'answer'='by-hand'
    and s.receipt->>'decisionRef'=o.body->'pushAnswer'->>'decisionRef'
  else s.receipt->>'applied'='not_applied' and not calls.succeeded and not seen.present and (
    s.receipt->>'tag' in ('proposed','authorized','denied')
    or (s.receipt->>'tag' in ('needs_owner','abandoned')
        and s.receipt->>'cause' in ('retry_budget_spent','absent_past_budget')))
end`;

// A gate can reject an item after planning but before even requesting approval.
// A dispatch that never left can reset the receipt counter, so also check the broker's
// attempt history and even released invocations. The broker can refuse an attempt, or let it
// wait, before it reserves an invocation. Nothing was sent then.
const unsent = `o.state='planned'
  and not exists(select from jsonb_array_elements(case when jsonb_typeof(o.body->'attempts')='array' then o.body->'attempts' end) a
    where (a->'answer'->>'receiptState' in ('denied','proposed')) is not true)
  and exists(select from public.items_projection p where p.item_id=o.proposal->'scope'->>'itemId'
    and p.status in ('failed','closed','cancelled'))
  and not exists(select from (${approvals}) a where item_id=o.proposal->'scope'->>'itemId')
  and not exists(select from public.step_invocations i where i.operation_id=o.operation_id)`;

// The proposal names every expected step. Match by ordinal as well as ID so neither
// a missing row nor a substitute can pass. A missing JSON field must fail the proof.
const unresolved = `select o.operation_id from public.operations o
 cross join lateral (
   select count(*) as total, bool_and((
     s.ordinal>=0 and s.step_id=o.proposal->'steps'->s.ordinal->>'stepId'
     and s.step_id=o.body->'plan'->'steps'->s.ordinal->>'stepKey'
     and s.receipt=o.body->'plan'->'steps'->s.ordinal->'receipt'
     and s.receipt->>'stepKey'=s.step_id
     and s.receipt->>'applied' in ('not_applied','unknown')
     and s.receipt->'attempts' between '0'::jsonb and to_jsonb(calls.attempts)
     and ${settled}
   ) is true) as proven
   from public.steps s
   cross join lateral (
     select count(*) as attempts,count(*) filter (where a ? 'receipt')>0 as succeeded
     from jsonb_array_elements(case when jsonb_typeof(o.body->'attempts')='array' then o.body->'attempts' end) a
     where a->'request'->>'stepId'=s.step_id
   ) calls
   cross join lateral (
     select coalesce((array_agg(seen->'result'->>'variant' order by n desc))[1],'absent')<>'absent' as present
     from jsonb_array_elements(case when jsonb_typeof(o.body->'observations')='array' then o.body->'observations' end)
       with ordinality as probes(seen,n)
     where seen->>'stepId'=s.step_id
       and (seen->'result'->>'variant'<>'absent' or seen->'result'->'authoritative'='true'::jsonb)
   ) seen
   where s.operation_id=o.operation_id
 ) evidence
 where (
   (o.state in ('complete','refused','superseded_by_route','abandoned','compensated') or (${unsent}))
   and o.body->'plan'->>'tag'=o.state and jsonb_typeof(o.body->'attempts')='array'
   and jsonb_typeof(o.body->'observations')='array'
   and evidence.total>0 and evidence.proven
   and evidence.total=case when jsonb_typeof(o.proposal->'steps')='array' then jsonb_array_length(o.proposal->'steps') end
   and evidence.total=case when jsonb_typeof(o.body->'plan'->'steps')='array' then jsonb_array_length(o.body->'plan'->'steps') end
 ) is not true`;

const workKinds = ["item", "intake", "run", "dispatch", "wake", "turn", "human_step", "tracker_update"] as const;
const kinds = [...workKinds, "approval", "invocation", "operation", "binding"] as const;

/**
 * An ended item blocks only while its stage may still have a host to clean. The operations below prove its shipment.
 * A tracker update that needs the owner is never sent again, and its ticket may be gone. It must not block for good.
 * Run after locking the project. Only connector bindings live outside its tenant scope.
 */
export const blockers = declare<[], { kind: (typeof kinds)[number]; id: string }>(
  "private",
  `select case when intake_id is null then 'item' else 'intake' end as kind,coalesce(intake_id,item_id) as id
     from (${OPEN_WORK}) work where intake_id is not null or status not in ('failed','closed','cancelled')
       or item_id in (select item_id from public.stage_turns where active)
   union all select 'run',run_id from (${runs}) r
   union all select case when kind=1 then 'dispatch' else 'wake' end,id::text from (${deliveries}) d
   union all select 'turn',run_id from (${turns}) t
   union all select 'human_step',step_id from (${humanSteps}) h where not ended
   union all select 'tracker_update',item_id from public.tracker_updates where state in ('pending','sending','verifying')
   union all select 'approval',approval_id from (${approvals}) a
   union all select 'invocation',attempt_ref from public.step_invocations where state not in ('released','consumed')
   union all select 'operation',operation_id from (${unresolved}) effects
   union all select 'binding',encode(connector_instance_id,'hex') from public.connector_bindings
     where target_project_id=current_setting('app.project_id')::uuid and state=${live}
   order by kind,id`,
  (row) => {
    const kind = kinds.find((k) => k === row.kind);
    if (!kind || !validateId(row.id)) throw new Error("Invalid archive blocker");
    return { kind, id: row.id };
  },
);
