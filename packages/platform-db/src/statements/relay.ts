import { type CommandReceipt, validateCommandReceipt } from "@acharapakha/factory-contracts";
import { declare } from "./declare.ts";

export interface Dispatch {
  readonly id: string;
  readonly target: string;
  readonly contract: string;
  readonly payload: unknown;
  readonly preconditions: unknown;
  readonly dedupeKey: string;
}
interface Claim {
  id: string;
  nonce: string;
  attempt: number;
  age: number;
  retryAge: number;
  ended: boolean;
  neverSent: boolean;
  openStart: boolean;
  receiptKey: string | null;
  intent: ({ kind: "dispatch" } & Dispatch) | { kind: "wake"; topic: string; eventId: string };
}

/**
 * A command waits for the start of its item and of its runs. Sent before the item's, it would find no workflow and be
 * refused for good. Sent before a run's, it could end the item while that run is on its way.
 */
export const claim = declare<[string, number, number | null], Claim>(
  "callback",
  `with due as (
    select project_id,id,delivery_outcome from public.outbox c
    where project_id=$1 and state=1 and ($3::smallint is null or kind=$3) and next_try<=statement_timestamp()
      and (claim_until is null or claim_until<=statement_timestamp())
      and (contract is distinct from 'urn:factory:pipeline:OwnerCommand:1' or not exists (
        select from public.outbox s where s.project_id=c.project_id and s.state=1
        and ((s.contract='urn:factory:pipeline:BoundIntakeSignal:1' and s.target_ref=c.target_ref)
          or (s.contract='urn:factory:session:RunStart:1' and s.payload->>'itemId'=c.target_ref))
      ))
    order by next_try,id limit 1 for update skip locked
  )
  update public.outbox o set claim_id=gen_random_uuid(),delivery_outcome=null,
    claim_until=clock_timestamp()+$2*interval '1 millisecond',attempt_count=attempt_count+1
  from due where o.project_id=due.project_id and o.id=due.id
  returning o.id,claim_id,attempt_count,due.delivery_outcome,extract(epoch from (statement_timestamp()-created_at))::float8 age,
    case when contract='urn:factory:pipeline:OwnerCommand:1' and payload->>'variant'='cancel' and not payload ? 'runId'
      then extract(epoch from (statement_timestamp()-(select max(s.delivered_at) from public.outbox s
        where s.project_id=o.project_id and s.target_ref=o.target_ref and s.delivered_at>o.created_at
          and s.contract='urn:factory:pipeline:BoundIntakeSignal:1')))::float8 end as cancel_age,
    kind,topic,event_id,target_ref,contract,payload,preconditions,dedupe_key,receipt_key,
    contract in ('urn:factory:pipeline:BoundIntakeSignal:1','urn:factory:session:RunStart:1') and exists (
      select from public.items_projection i where i.project_id=o.project_id
      and i.item_id=case contract when 'urn:factory:session:RunStart:1' then o.payload->>'itemId' else o.target_ref end
      and (i.status in ('failed','closed','cancelled') or
        (i.status='delivered' and not coalesce(o.preconditions->'start' ? 'recovery',false)))
    ) as ended,
    contract='urn:factory:pipeline:BoundIntakeSignal:1' and exists (
      select from public.intakes i where i.project_id=o.project_id and i.item_id=o.target_ref
        and i.try_number is not null and (i.record->>'disposition'<>'dismissed' or o.preconditions->'start' ? 'recovery')
    ) as open_start`,
  ({
    id,
    claim_id: nonce,
    attempt_count: attempt,
    delivery_outcome: outcome,
    age,
    cancel_age,
    ended,
    open_start,
    kind,
    topic,
    event_id: eventId,
    target_ref: target,
    contract,
    payload,
    preconditions,
    dedupe_key: dedupeKey,
    receipt_key: receiptKey,
  }) => {
    if (
      typeof id === "string" &&
      typeof nonce === "string" &&
      typeof attempt === "number" &&
      typeof age === "number" &&
      (receiptKey === null || typeof receiptKey === "string")
    ) {
      const neverSent =
        contract === "urn:factory:pipeline:BoundIntakeSignal:1" && (attempt === 1 || outcome === "never_sent");
      const openStart = !ended && open_start === true;
      const retryAge = typeof cancel_age === "number" ? cancel_age : age;
      const base = { id, nonce, attempt, age, retryAge, receiptKey, ended: ended === true, neverSent, openStart };
      if (kind === 1 && typeof target === "string" && typeof contract === "string" && typeof dedupeKey === "string")
        return { ...base, intent: { kind: "dispatch", id, target, contract, payload, preconditions, dedupeKey } };
      if (kind === 2 && typeof topic === "string" && typeof eventId === "string")
        return { ...base, intent: { kind: "wake", topic, eventId } };
    }
    throw new Error("Invalid outbox row");
  },
);

export const finish = declare<
  [string, string, string, number, number, string | null, string | null, boolean, boolean],
  boolean
>(
  "callback",
  `with held as (
    select project_id,id from public.outbox where project_id=$1 and id=$2 and claim_id=$3 and state=1
    for update skip locked
  )
  update public.outbox o set claim_id=null,claim_until=null,state=$4,
  next_try=clock_timestamp()+$5*interval '1 second',delivery_outcome=$6,failure_code=$7,
  published_at=case when $8 then clock_timestamp() end,
  delivered_at=case when $9 then clock_timestamp() end
  from held where o.project_id=held.project_id and o.id=held.id and claim_until>clock_timestamp() returning true`,
  () => true,
);

export const settleReceipt = declare<[string, string, string], CommandReceipt>(
  "callback",
  "select public.settle_receipt($1,$2,$3) as receipt",
  ({ receipt }) => {
    if (!validateCommandReceipt(receipt)) throw new Error("Invalid command receipt");
    return receipt;
  },
);

interface RelayProblem {
  id: string;
  kind: "wake" | "dispatch";
  state: "pending" | "dead";
  code: string | null;
  outcome: string | null;
}

export const problems = declare<[number], RelayProblem>(
  "callback",
  `select id,kind,state,failure_code,delivery_outcome from public.outbox
    where state=3 or (state=1 and created_at<=statement_timestamp()-interval '1 minute')
    order by created_at,id limit $1`,
  ({ id, kind, state, failure_code: code, delivery_outcome: outcome }) => {
    if (
      typeof id !== "string" ||
      (kind !== 1 && kind !== 2) ||
      (state !== 1 && state !== 3) ||
      (code !== null && typeof code !== "string") ||
      (outcome !== null && typeof outcome !== "string")
    )
      throw new Error("Invalid outbox problem");
    return { id, kind: kind === 1 ? "dispatch" : "wake", state: state === 1 ? "pending" : "dead", code, outcome };
  },
);
