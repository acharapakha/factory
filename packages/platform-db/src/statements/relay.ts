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
  receiptKey: string | null;
  intent: ({ kind: "dispatch" } & Dispatch) | { kind: "wake"; topic: string; eventId: string };
}

export const claim = declare<[string, number], Claim>(
  "callback",
  `with due as (
    select project_id,id from public.outbox
    where project_id=$1 and state=1 and next_try<=statement_timestamp()
      and (claim_until is null or claim_until<=statement_timestamp())
    order by next_try,id limit 1 for update skip locked
  )
  update public.outbox o set claim_id=gen_random_uuid(),
    claim_until=clock_timestamp()+$2*interval '1 millisecond',attempt_count=attempt_count+1
  from due where o.project_id=due.project_id and o.id=due.id
  returning o.id,claim_id,attempt_count,extract(epoch from (statement_timestamp()-created_at))::float8 age,
    kind,topic,event_id,target_ref,contract,payload,preconditions,dedupe_key,receipt_key`,
  ({
    id,
    claim_id: nonce,
    attempt_count: attempt,
    age,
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
      const base = { id, nonce, attempt, age, receiptKey };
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

export const lockReceipt = declare<[string], CommandReceipt>(
  "callback",
  "select receipt from public.command_receipts where command_key=$1 for update",
  ({ receipt }) => {
    if (!validateCommandReceipt(receipt)) throw new Error("Invalid command receipt");
    return receipt;
  },
);
export const saveReceipt = declare<[string, string], boolean>(
  "callback",
  "update public.command_receipts set receipt=$2 where command_key=$1 returning true",
  () => true,
);

export const dead = declare<[number], { id: string; code: string }>(
  "callback",
  "select id,failure_code from public.outbox where state=3 order by created_at,id limit $1",
  ({ id, failure_code: code }) => {
    if (typeof id !== "string" || typeof code !== "string") throw new Error("Invalid dead dispatch");
    return { id, code };
  },
);
