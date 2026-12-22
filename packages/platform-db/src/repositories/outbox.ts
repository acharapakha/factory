import { validateContract, validateId } from "@acharapakha/factory-contracts";
import { canonicalJson, type JsonValue } from "@acharapakha/factory-contracts/digest";
import { OUTBOX_DISPATCH_INITIAL } from "../machines/outbox_dispatch.generated.ts";
import { OUTBOX_WAKE_INITIAL } from "../machines/outbox_wake.generated.ts";
import { enqueue, sameDelivery } from "../statements/delivery.ts";
import type { Tx } from "../transaction.ts";

export type Intent =
  | { kind: "wake"; eventId: string; topic: string }
  | {
      kind: "dispatch";
      dedupeKey: string;
      target: string;
      contract: string;
      payload: JsonValue;
      preconditions?: JsonValue;
    };

export async function enqueueIntent(tx: Tx, project: string, intent: Intent, receiptKey: string | null = null) {
  const store = async (...values: NonNullable<typeof enqueue.parameters>) => {
    if (!(await tx.query(enqueue, ...values))[0] && !(await tx.query(sameDelivery, ...values))[0])
      throw new Error("IDEMPOTENCY_CONFLICT");
  };
  if (
    intent.kind === "wake" &&
    OUTBOX_WAKE_INITIAL === "pending" &&
    validateId(intent.eventId) &&
    validateId(intent.topic)
  ) {
    await store(project, 2, intent.eventId, intent.eventId, intent.topic, null, null, null, null, null);
  } else if (
    intent.kind === "dispatch" &&
    OUTBOX_DISPATCH_INITIAL === "pending" &&
    validateId(intent.target) &&
    validateId(intent.dedupeKey) &&
    validateContract(intent.contract, intent.payload, { projectId: project }).ok
  ) {
    await store(
      project,
      1,
      intent.dedupeKey,
      null,
      null,
      intent.target,
      intent.contract,
      canonicalJson(intent.payload),
      receiptKey,
      intent.preconditions === undefined ? null : canonicalJson(intent.preconditions),
    );
  } else throw new Error("Invalid outbox intent");
}
