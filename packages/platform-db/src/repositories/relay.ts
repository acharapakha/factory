import {
  type OwnerCommandDisposition,
  validateContract,
  validateId,
  validateOwnerCommand,
  validateOwnerCommandDisposition,
} from "@acharapakha/factory-contracts";
import type { ProjectContext } from "../bindings.ts";
import { commandReceiptStep } from "../machines/command_receipt.generated.ts";
import { type OutboxDispatchEventType, outboxDispatchStep } from "../machines/outbox_dispatch.generated.ts";
import { outboxWakeStep } from "../machines/outbox_wake.generated.ts";
import * as sql from "../statements/relay.ts";
import type { Tx } from "../transaction.ts";
import { repository } from "./activity.ts";

type Claim = ReturnType<typeof sql.claim.decode>;
export type RelayAnswer =
  | "target_rejected"
  | "delivered"
  | "duplicate"
  | "uncertain"
  | "invalid_dispatch_contract"
  | "route_mismatch"
  | OwnerCommandDisposition;
export interface RelayTargets {
  publishWake(topic: string, eventId: string): Promise<void>;
  check(intent: sql.Dispatch): Promise<RelayAnswer | "absent">;
  dispatch(intent: sql.Dispatch): Promise<RelayAnswer>;
}

const invalid = "invalid_dispatch_contract";
async function deliver(
  ctx: ProjectContext,
  row: Claim,
  targets: RelayTargets,
  signal: AbortSignal,
): Promise<RelayAnswer> {
  const { intent, attempt, receiptKey } = row;
  if (intent.kind === "wake") {
    await targets.publishWake(intent.topic, intent.eventId);
    return "delivered";
  }
  const { contract, payload, dedupeKey, target } = intent;
  if (
    !validateId(target) ||
    !validateId(dedupeKey) ||
    !validateContract(contract, payload, { projectId: ctx.projectId }).ok
  )
    return invalid;
  const update = contract === "urn:factory:pipeline:OwnerCommand:1";
  if (receiptKey !== null && receiptKey !== dedupeKey) return invalid;
  if (update && (!validateOwnerCommand(payload) || payload.commandKey !== dedupeKey)) return invalid;
  // A process can die before recording even an uncertain answer.
  const prior = attempt > 1 ? await targets.check(structuredClone(intent)) : "absent";
  if (signal.aborted) return "uncertain";
  const result = prior === "absent" ? await targets.dispatch(intent) : prior;
  if (typeof result === "object")
    return update &&
      validateOwnerCommandDisposition(result) &&
      validateContract("urn:factory:pipeline:OwnerCommandDisposition:1", result).ok
      ? result
      : invalid;
  if (update && result === "delivered") return "uncertain";
  return result;
}

async function settle(tx: Tx, key: string, answer: OwnerCommandDisposition, projectId: string, deliveryId: string) {
  const [receipt] = await tx.query(sql.lockReceipt, key);
  if (!receipt || receipt.projectId !== projectId) throw new Error("Receipt unavailable");
  const next = commandReceiptStep(
    receipt.disposition,
    answer.variant === "applied" ? "consumer_accepted" : "consumer_declined",
    () => true,
  );
  if (next?.to !== answer.variant) throw new Error("Invalid receipt transition");
  // This reference names only the content-free Update result. Its source is this delivery.
  const saved = {
    ...receipt,
    disposition: next.to,
    ...(answer.variant === "declined"
      ? { decline: answer.decline }
      : {
          resultingRef: {
            projectId,
            kind: "owner_command",
            id: answer.operationRef,
            schemaId: "urn:factory:pipeline:OwnerCommandDisposition:1",
            provenanceRef: deliveryId,
            labels: { sensitive: false, untrusted: false, sSources: [], uSources: [] },
          },
        }),
  };
  if (
    !validateContract("urn:factory:commands:CommandReceipt:1", saved, { projectId }).ok ||
    !(await tx.query(sql.saveReceipt, key, JSON.stringify(saved)))[0]
  )
    throw new Error("Invalid consumer receipt");
}

function dispatchEvent(result: RelayAnswer): OutboxDispatchEventType {
  switch (result) {
    case "uncertain":
      return "stale";
    case invalid:
    case "route_mismatch":
      return "contract_validation_failed";
    case "duplicate":
      return "duplicate_rejected";
    case "target_rejected":
      return "target_rejected";
    case "delivered":
      return "relay_delivered";
    default:
      return result.variant === "applied" ? "relay_delivered" : "target_rejected";
  }
}

function transition(kind: Claim["intent"]["kind"], result: RelayAnswer) {
  if (kind === "wake")
    return outboxWakeStep("pending", result === "delivered" ? "relay_published" : "stale", () => true);
  return outboxDispatchStep("pending", dispatchEvent(result), () => true);
}

const states = { pending: 1, delivered: 2, published: 2, dead: 3 };

/** One short claim transaction and one fenced completion. The target runs between them. */
export async function relayOnce(ctx: ProjectContext, targets: RelayTargets, leaseMs = 60_000) {
  if (!Number.isSafeInteger(leaseMs) || leaseMs < 1 || leaseMs > 300_000) throw new Error("Invalid relay lease");
  const { run } = repository(ctx);
  const [row] = await run((tx) => tx.query(sql.claim, ctx.projectId, leaseMs));
  if (!row) return null;
  const { id, attempt, nonce, receiptKey, intent, age } = row;
  const deadline = new AbortController();
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<"uncertain">((resolve) => {
    timer = setTimeout(
      () => {
        deadline.abort();
        resolve("uncertain");
      },
      Math.ceil(leaseMs * 0.8),
    );
  });
  const result = await Promise.race([deliver(ctx, row, targets, deadline.signal), timeout])
    .catch(() => "uncertain" as const)
    .finally(() => clearTimeout(timer));
  const next = transition(intent.kind, result);
  if (!next) throw new Error("Invalid relay transition");
  const state = next.to;
  const delay = state === "pending" ? Math.min(60, 2 ** (attempt - 1)) : 0;
  const code = result === invalid || result === "route_mismatch" || result === "uncertain" ? result : null;
  const outcome = typeof result === "object" ? result.variant : state === "delivered" ? result : null;
  const won = await run(async (tx) => {
    const [saved] = await tx.query(
      sql.finish,
      ctx.projectId,
      id,
      nonce,
      states[state],
      delay,
      outcome,
      code,
      state === "published",
      state === "delivered",
    );
    if (!saved) return false;
    if (receiptKey && typeof result === "object") await settle(tx, receiptKey, result, ctx.projectId, id);
    return true;
  });
  return {
    id,
    kind: intent.kind,
    attempt,
    state: won ? state : ("lost_claim" as const),
    code: won ? code : null,
    stale: age >= 60,
  };
}

export function listDeadDispatches(ctx: ProjectContext, limit = 100) {
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > 100) throw new Error("Invalid dispatch limit");
  return repository(ctx).run((tx) => tx.query(sql.dead, limit));
}
