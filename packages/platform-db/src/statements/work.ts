// An item can end before a call is settled. A verified step can still carry applied=unknown.
export const effects = `select operation_id,proposal->'scope'->>'itemId' as item_id,state,
    coalesce(tags,'{}') as tags from public.operations o
    left join (
      select operation_id,array_agg(receipt->>'tag' order by ordinal) as tags from public.steps s
      where coalesce(receipt->>'tag','') not in ('proposed','authorized','denied','verified','abandoned')
        or (receipt->>'applied'='unknown' and receipt->>'tag'<>'verified')
        or exists(select from public.step_invocations i where i.operation_id=s.operation_id
          and i.step_id=s.step_id and i.state not in ('released','consumed'))
      group by operation_id
    ) pending using(operation_id)
    where state not in ('complete','refused','compensated','superseded_by_route','abandoned') or tags is not null`;

// A plan alone holds nothing. A sent step can outlive its traversal and even its item.
export const shipments = `select operation_id,item_id from (${effects}) e where state<>'planned' or cardinality(tags)>0`;

// A recorded outcome does not free the ticket, build or slot until both kinds of work are gone.
export const retained = (turns = true) => `
  ${turns ? "select item_id from public.stage_turns where active union all" : ""}
  select item_id from (${shipments}) s where item_id is not null`;

// A dead first claim was refused or expired before the send. Later claims need explicit proof.
export const unsent = "(o.attempt_count=1 or o.delivery_outcome='never_sent')";

// Include new starts and leased rows. The relay's problem list omits the first minute.
export const deliveries = `select id,kind,state,target_ref,contract,failure_code,delivery_outcome
    from public.outbox o where state<>2 and (state=3 and kind=1 and (
      (contract='urn:factory:pipeline:OwnerCommand:1' and exists(
        select from public.command_receipts c where c.command_key=o.receipt_key and c.receipt->>'disposition'='declined'))
      or (contract='urn:factory:pipeline:BoundIntakeSignal:1' and exists(
        select from public.intakes i where i.item_id=o.target_ref and i.intake_id=o.dedupe_key
          and (${unsent} or i.record->>'disposition'='dismissed')))
      or (contract in ('urn:factory:pipeline:PipelineApprovalResolved:1','urn:factory:pipeline:BoundIntakeSignal:1')
        and exists(select from public.items_projection p where p.item_id=o.target_ref and p.status in ('closed','failed','cancelled')))
    )) is not true`;
