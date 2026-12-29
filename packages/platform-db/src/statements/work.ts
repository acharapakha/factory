import { HANDLED } from "./effects.ts";

// A verified step can still carry applied=unknown.
const pending = `coalesce(receipt->>'tag','') not in ('proposed','authorized','denied','verified','abandoned')
  or (receipt->>'applied'='unknown' and receipt->>'tag'<>'verified' and not ${HANDLED})
  or exists(select from public.step_invocations i where (i.operation_id,i.step_id)=(s.operation_id,s.step_id)
    and i.state not in ('released','consumed'))`;
const unfinished = "state not in ('complete','refused','compensated','superseded_by_route','abandoned')";
const operation = "operation_id,proposal->'scope'->>'itemId' as item_id";
export const effects = `select ${operation},state,coalesce(tags,'{}') as tags from public.operations o
  left join (select project_id,operation_id,array_agg(receipt->>'tag' order by ordinal) as tags
    from public.steps s where ${pending} group by project_id,operation_id) pending using(project_id,operation_id)
  where ${unfinished} or tags is not null`;

// Only inventory needs the list of steps. A plan alone holds nothing.
export const shipments = `select ${operation} from public.operations o where (${unfinished} and state<>'planned')
  or exists(select from public.steps s where (s.project_id,s.operation_id)=(o.project_id,o.operation_id) and (${pending}))`;

/**
 * Shipments whose merge the broker has sent to the host's queue. They never merge past it, and it tests each on top of
 * those before it. So no order among them is needed here, also when an answer was lost or the change was taken out.
 */
export const queuedMerges = `select ${operation} from public.operations o
  where ${unfinished} and body->>'queued'='true'`;

// A recorded outcome does not free the ticket, build or slot until both kinds of work are gone.
export const retained = (turns = true) => `
  ${turns ? "select item_id from public.stage_turns where active union all" : ""}
  select item_id from (${shipments}) s where item_id is not null`;

// A dead first claim was refused or expired before the send. Later claims need explicit proof.
export const unsent = "(o.attempt_count=1 or o.delivery_outcome='never_sent')";

// During upgrades the human desk may not have been installed yet.
const closedStep = `or (contract='urn:factory:human-desk:HumanReportRef:1' and exists(
  select from public.human_steps h where h.step_id=o.target_ref and h.outcome is not null))`;
export const pendingDeliveries = (humanSteps: boolean) => `
  select id,kind,state,target_ref,contract,failure_code,delivery_outcome
    from public.outbox o where state<>2 and (state=3 and (
      kind=2 ${humanSteps ? closedStep : ""}
      or (contract='urn:factory:human-desk:HumanStepClosedSignal:1'
        and not exists(select from public.items_projection p where p.item_id=o.target_ref)
        and exists(select from public.intakes i where i.item_id=o.target_ref and i.try_number is not null
          and i.record->>'disposition'='dismissed'))
      or (contract='urn:factory:pipeline:OwnerCommand:1' and exists(
        select from public.command_receipts c where c.command_key=o.receipt_key and c.receipt->>'disposition'='declined'))
      or (contract='urn:factory:pipeline:BoundIntakeSignal:1' and exists(
        select from public.intakes i where i.item_id=o.target_ref and i.intake_id=o.dedupe_key
          and (${unsent} or i.record->>'disposition'='dismissed')))
      or (contract in ('urn:factory:human-desk:HumanStepClosedSignal:1','urn:factory:pipeline:PipelineApprovalResolved:1','urn:factory:pipeline:BoundIntakeSignal:1','urn:factory:pipeline:DirectionReceived:1')
        and exists(select from public.items_projection p where p.item_id=o.target_ref and p.status in ('closed','failed','cancelled')))
    )) is not true`;
export const deliveries = pendingDeliveries(true);
