import { type CommandReceipt, validateCommandReceipt, validateContract } from "@acharapakha/factory-contracts";
import { declare } from "./declare.ts";

export const accept = declare<[string, string, string, string, string, string], boolean>(
  "callback",
  `insert into public.command_receipts(project_id,principal_scope_id,command_id,command_key,input_digest,receipt)
 values ($1,$2,$3,$4,decode($5,'hex'),$6) on conflict do nothing returning true`,
  () => true,
);
export const recordChannel = declare<[string, string, string], void>(
  "callback",
  "insert into public.command_channels(project_id,command_key,channel) values ($1,$2,$3)",
  () => undefined,
);
function decodeReceipt({ receipt }: Readonly<Record<string, unknown>>): CommandReceipt {
  if (!validateCommandReceipt(receipt) || !validateContract("urn:factory:commands:CommandReceipt:1", receipt).ok)
    throw new Error("Invalid receipt");
  return receipt;
}
export const receipt = declare<[string, string], CommandReceipt>(
  "callback",
  "select receipt from public.command_receipts where principal_scope_id=$1 and command_id=$2",
  decodeReceipt,
);
export const receiptByKey = declare<[string], CommandReceipt>(
  "callback",
  "select receipt from public.command_receipts where command_key=$1",
  decodeReceipt,
);
export interface DeliveredCommand {
  readonly receipt: CommandReceipt;
  /** Whose workflow gets the command. */
  readonly target: string;
  readonly payload: unknown;
}
export const deliveredCommand = declare<[string], DeliveredCommand>(
  "callback",
  `select c.receipt,o.target_ref,o.payload from public.command_receipts c
 join public.outbox o on o.receipt_key=c.command_key and o.kind=1 where c.command_key=$1`,
  ({ receipt, target_ref: target, payload }) => {
    if (typeof target !== "string") throw new Error("Invalid outbox row");
    return { receipt: decodeReceipt({ receipt }), target, payload };
  },
);
type Delivery = [
  string,
  number,
  string,
  string | null,
  string | null,
  string | null,
  string | null,
  string | null,
  string | null,
  string | null,
];
export const enqueue = declare<Delivery, boolean>(
  "callback",
  `insert into public.outbox(project_id,id,kind,dedupe_key,event_id,topic,target_ref,contract,payload,receipt_key,preconditions,state,created_at,next_try,attempt_count)
 values ($1,gen_random_uuid(),$2,$3,$4,$5,$6,$7,$8,$9,$10,1,statement_timestamp(),statement_timestamp(),0)
 on conflict (project_id,kind,target_ref,topic,dedupe_key) do nothing returning true`,
  () => true,
);
// A relay may have advanced the delivery state. Compare just the immutable request.
export const sameDelivery = declare<Delivery, boolean>(
  "callback",
  `select true from public.outbox where project_id=$1 and kind=$2 and dedupe_key=$3
   and (event_id,topic,target_ref,contract,payload,receipt_key,preconditions)
    is not distinct from ($4,$5,$6,$7,$8,$9,$10)`,
  () => true,
);
export const consume = declare<[string, string, string], boolean>(
  "callback",
  "insert into public.inbox(project_id,consumer,event_id) values ($1,$2,$3) on conflict do nothing returning true",
  () => true,
);
