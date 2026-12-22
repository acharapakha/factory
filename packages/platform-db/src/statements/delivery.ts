import { type CommandReceipt, validateCommandReceipt, validateContract } from "@acharapakha/factory-contracts";
import { declare } from "./declare.ts";

export const accept = declare<[string, string, string, string, string, string], boolean>(
  "callback",
  `insert into public.command_receipts(project_id,principal_scope_id,command_id,command_key,input_digest,receipt)
 values ($1,$2,$3,$4,decode($5,'hex'),$6) on conflict do nothing returning true`,
  () => true,
);
export const receipt = declare<[string, string], CommandReceipt>(
  "callback",
  "select receipt from public.command_receipts where principal_scope_id=$1 and command_id=$2",
  ({ receipt }) => {
    if (!validateCommandReceipt(receipt) || !validateContract("urn:factory:commands:CommandReceipt:1", receipt).ok)
      throw new Error("Invalid receipt");
    return receipt;
  },
);
export const enqueue = declare<
  [string, number, string, string | null, string | null, string | null, string | null, string | null, string | null],
  void
>(
  "callback",
  `insert into public.outbox(project_id,id,kind,dedupe_key,event_id,topic,target_ref,contract,payload,receipt_key,state,created_at,next_try,attempt_count)
 values ($1,gen_random_uuid(),$2,$3,$4,$5,$6,$7,$8,$9,1,statement_timestamp(),statement_timestamp(),0)`,
  () => {},
);
export const consume = declare<[string, string, string], boolean>(
  "callback",
  "insert into public.inbox(project_id,consumer,event_id) values ($1,$2,$3) on conflict do nothing returning true",
  () => true,
);
