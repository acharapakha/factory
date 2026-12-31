import { setTimeout as delay } from "node:timers/promises";
import {
  type OwnerCommandDisposition,
  type ProblemCode,
  validateContract,
  validateId,
  validateOwnerCommand,
  validateOwnerCommandDisposition,
} from "@acharapakha/factory-contracts";
import { acceptMissingReason } from "@acharapakha/factory-contracts/words";
import type { ProjectContext } from "../bindings.ts";
import { type OutboxDispatchEventType, outboxDispatchStep } from "../machines/outbox_dispatch.generated.ts";
import { outboxWakeStep } from "../machines/outbox_wake.generated.ts";
import { receiptByKey, settledStepSignal } from "../statements/delivery.ts";
import * as sql from "../statements/relay.ts";
import { TransactionError, type Tx } from "../transaction.ts";
import { repository } from "./activity.ts";
import {
  type CanAbandon,
  confirmLost,
  hasRestart,
  holdLost,
  type LostMove,
  moveLost,
  type TurnReports,
  WORKFLOW_MISSING,
  type WorkflowPresence,
  type WorkflowTarget,
} from "./lost-items.ts";
import { settleReceipt } from "./receipts.ts";

type Claim = ReturnType<typeof sql.claim.decode>;
export type RelayAnswer =
  | "target_rejected"
  /** The target's workflow is closed, or the server knows none. No other refusal may answer this. */
  | "target_not_found"
  | "delivered"
  | "duplicate"
  | "uncertain"
  | "invalid_dispatch_contract"
  | "route_mismatch"
  | OwnerCommandDisposition;
interface DeliveryLimit {
  readonly signal: AbortSignal;
  readonly deadline: number;
}
export interface RelayTargets {
  decideItemEnd(facts: { ownerCancelled: true }): "cancelled" | "delivered" | "failed" | "warning";
  publishWake(topic: string, eventId: string, signal: AbortSignal): Promise<void>;
  check(intent: sql.Dispatch, limit: DeliveryLimit): Promise<RelayAnswer | "absent">;
  dispatch(intent: sql.Dispatch, limit: DeliveryLimit): Promise<RelayAnswer>;
  /** Without a host check, leave reservations of previously ended runs alone. */
  canAbandon?: CanAbandon;
  /** Share with the stage sweep so a blocked reservation is reported only once. */
  turnReports?: TurnReports;
  /** Reject when the server cannot be asked. */
  inspect(target: WorkflowTarget, limit: DeliveryLimit): Promise<WorkflowPresence>;
}

// Leave ample margin before Temporal drops history after seven days.
const maxAgeSeconds = 24 * 60 * 60;
const expired = (row: Claim) => !row.openStart && row.age >= maxAgeSeconds;
type Result = RelayAnswer | "publication_rejected" | "retry_exhausted" | typeof WORKFLOW_MISSING;
const invalid = "invalid_dispatch_contract";
interface Lost {
  readonly variant: "lost";
  readonly item: Exclude<Awaited<ReturnType<typeof confirmLost>>, string>;
  readonly to: LostMove;
}

/** Where storage takes an item for a command to the whole item whose workflow is gone. */
function lostMove(command: unknown): LostMove | undefined {
  if (!validateOwnerCommand(command) || ("runId" in command && command.runId)) return undefined;
  switch (command.variant) {
    case "cancel":
      return "cancelled";
    case "pause":
    case "stop":
      return "paused";
    case "resume":
      return "running";
    default:
      return undefined;
  }
}
async function deliver(
  ctx: ProjectContext,
  row: Claim,
  targets: RelayTargets,
  limit: DeliveryLimit,
  dispatchDeadline: number,
): Promise<Result | Lost> {
  const { intent, attempt, receiptKey } = row;
  if (intent.kind === "wake") {
    if (expired(row)) return "retry_exhausted";
    await targets.publishWake(intent.topic, intent.eventId, limit.signal);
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
  // Check Temporal read-only even before the first send. A failed read leaves proof that nothing was sent.
  if (row.neverSent && expired(row)) return "retry_exhausted";
  const prior =
    row.neverSent || attempt > 1 || row.ended ? await targets.check(structuredClone(intent), limit) : "absent";
  if (limit.signal.aborted) return "uncertain";
  // A completed item can still have an open workflow settling its last handlers.
  if (row.ended) return prior === "duplicate" ? prior : "target_rejected";
  if (prior === "absent" && expired(row)) return "retry_exhausted";
  if (prior === "absent" && row.openStart && !row.neverSent && row.age >= 6 * maxAgeSeconds) return "uncertain";
  if (prior === "absent" && row.openStart) {
    const [allowed] = await repository(ctx).run((tx) => tx.query(sql.canSendStart, row.id, row.nonce));
    if (!allowed || limit.signal.aborted) return "uncertain";
  }
  if (prior === "absent" && performance.now() >= dispatchDeadline) return "uncertain";
  // The timeout can win while dispatch is still in flight. Drop the proof before calling it.
  if (prior === "absent") row.neverSent = false;
  const result = prior === "absent" ? await targets.dispatch(intent, limit) : prior;
  if (typeof result === "object")
    return update &&
      validateOwnerCommandDisposition(result) &&
      validateContract("urn:factory:pipeline:OwnerCommandDisposition:1", result).ok
      ? result
      : invalid;
  // The owner cancels, pauses or resumes the whole item, and nobody is left to do it.
  const to = update ? lostMove(payload) : undefined;
  if (result === "target_not_found" && receiptKey && to && validateOwnerCommand(payload)) {
    if (isTakeover(intent)) return WORKFLOW_MISSING;
    const { expectedRevision, itemId } = payload;
    const { preconditions } = intent;
    // The owner's reason stays in the outbox. Only this exact decision about this item allows missing history.
    const acceptMissing =
      to === "cancelled" &&
      expectedRevision !== undefined &&
      typeof preconditions === "object" &&
      preconditions !== null &&
      "reason" in preconditions &&
      preconditions.reason === acceptMissingReason(itemId);
    const item = await confirmLost(ctx, itemId, acceptMissing, (workflow) => targets.inspect(workflow, limit), {
      canAbandon: targets.canAbandon,
      signal: limit.signal,
      reports: targets.turnReports,
    });
    if (typeof item === "object") {
      // Its workflow would have refused it for the same reasons.
      if (expectedRevision !== undefined && expectedRevision !== String(item.revision))
        return { variant: "declined", decline: { code: "stale_revision", recovery: { variant: "none" } } };
      if (to !== "cancelled" && item.status !== (to === "paused" ? "running" : "paused")) return result;
      return { variant: "lost", item, to };
    }
    return item === "not_lost" || (item === WORKFLOW_MISSING && to !== "cancelled") ? result : item;
  }
  if ((update || receiptKey) && (result === "delivered" || result === "duplicate")) return "uncertain";
  return result;
}

function isTakeover(intent: Claim["intent"]): boolean {
  if (intent.kind !== "dispatch" || intent.contract !== "urn:factory:pipeline:OwnerCommand:1") return false;
  const { preconditions } = intent;
  return (
    !!preconditions &&
    typeof preconditions === "object" &&
    "takeover" in preconditions &&
    preconditions.takeover === true
  );
}

async function settle(
  tx: Tx,
  key: string,
  answer: OwnerCommandDisposition,
  projectId: ProjectContext["projectId"],
  deliveryId: string,
) {
  return settleReceipt(
    tx,
    projectId,
    key,
    answer.variant === "declined"
      ? answer
      : {
          variant: "applied",
          resultingRef: {
            projectId,
            kind: "owner_command",
            id: answer.operationRef,
            schemaId: "urn:factory:pipeline:OwnerCommandDisposition:1",
            provenanceRef: deliveryId,
            labels: { sensitive: false, untrusted: false, sSources: [], uSources: [] },
          },
        },
  );
}

function dispatchEvent(result: Result): OutboxDispatchEventType {
  switch (result) {
    case "uncertain":
      return "stale";
    case invalid:
    case "route_mismatch":
      return "contract_validation_failed";
    case "duplicate":
      return "duplicate_rejected";
    case "target_rejected":
    case "retry_exhausted":
      return result;
    case "target_not_found":
    case WORKFLOW_MISSING:
      return "target_rejected";
    case "delivered":
      return "relay_delivered";
    case "publication_rejected":
      throw new Error("Invalid dispatch result");
    default:
      return result.variant === "applied" ? "relay_delivered" : "consumer_declined";
  }
}

function transition(kind: Claim["intent"]["kind"], result: Result) {
  if (kind === "wake") {
    switch (result) {
      case "delivered":
        return outboxWakeStep("pending", "relay_published", () => true);
      case "uncertain":
        return outboxWakeStep("pending", "stale", () => true);
      case "publication_rejected":
      case "retry_exhausted":
        return outboxWakeStep("pending", result, () => true);
      default:
        throw new Error("Invalid wake result");
    }
  }
  return outboxDispatchStep("pending", dispatchEvent(result), () => true);
}

// Receipts have a closed problem vocabulary. Keep the specific reason in delivery_outcome.
function declineCode(result: Result): ProblemCode {
  return result === "retry_exhausted" || result === "target_not_found" || result === WORKFLOW_MISSING
    ? "unroutable"
    : "invalid_request";
}

const states = { pending: 1, delivered: 2, published: 2, dead: 3 };

/** One short claim transaction and one fenced completion. The target runs between them. */
export async function relayOnce(
  ctx: ProjectContext,
  targets: RelayTargets,
  leaseMs = 60_000,
  kind?: "dispatch" | "wake",
) {
  if (!Number.isSafeInteger(leaseMs) || leaseMs < 1 || leaseMs > 300_000) throw new Error("Invalid relay lease");
  const { run } = repository(ctx);
  const dispatchDeadline = performance.now() + Math.ceil(leaseMs * 0.8);
  const [row] = await run((tx) =>
    tx.query(sql.claim, ctx.projectId, leaseMs, kind === "dispatch" ? 1 : kind === "wake" ? 2 : null),
  );
  if (!row) return null;
  const { id, attempt, nonce, receiptKey, intent, age, neverSent: noEarlierSend } = row;
  const controller = new AbortController();
  const remaining = Math.max(0, dispatchDeadline - performance.now());
  const limit = { signal: controller.signal, deadline: Date.now() + remaining };
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<"uncertain">((resolve) => {
    timer = setTimeout(() => {
      controller.abort();
      resolve("uncertain");
    }, remaining);
  });
  const answer = await Promise.race([deliver(ctx, row, targets, limit, dispatchDeadline), timeout])
    .catch((error: unknown) => {
      if (error instanceof Error && "nonRetryable" in error && error.nonRetryable === true)
        return intent.kind === "wake" ? ("publication_rejected" as const) : ("target_rejected" as const);
      return "uncertain" as const;
    })
    .finally(() => clearTimeout(timer));
  const settled = (given: Result) => {
    const rejected = row.openStart && (given === "target_rejected" || given === "target_not_found");
    if (rejected) given = "uncertain";
    const result = given === "uncertain" && expired(row) ? "retry_exhausted" : given;
    const next = transition(intent.kind, result);
    if (!next) throw new Error("Invalid relay transition");
    const state = next.to;
    const failure = receiptKey && state === "dead" ? declineCode(result) : null;
    const code = failure ?? (typeof result === "string" && (state === "dead" || state === "pending") ? result : null);
    const outcome =
      typeof result === "object" ? result.variant : state === "pending" || state === "published" ? null : result;
    // A refusal rules out this send alone. A timeout or lost reply rules out nothing.
    const refused = rejected || (state === "dead" && result !== "retry_exhausted");
    const undelivered = row.neverSent || (noEarlierSend && refused);
    // A dead first claim already proves non-delivery. Keep its specific refusal.
    const mark = undelivered && (state === "pending" || (state === "dead" && attempt > 1));
    return { result, state, failure, code, outcome: mark ? "never_sent" : outcome };
  };
  const complete = (answer: Result | Lost) =>
    run(async (tx) => {
      const takeover = receiptKey !== null && isTakeover(intent);
      const receipt = takeover ? (await tx.query(receiptByKey, receiptKey))[0] : undefined;
      // The workflow may have committed the takeover before the relay recovered its reply.
      if (receipt?.disposition === "applied") answer = { variant: "applied", operationRef: receiptKey ?? id };
      const lost = typeof answer === "object" && answer.variant === "lost" ? answer : undefined;
      // The receipt, the delivery and the move of the item are one commit.
      let held = lost && (await holdLost(tx, lost.item));
      // A restart that is queued already carries the old position, so its workflow has to take the command.
      if (lost && lost.to !== "cancelled" && (await hasRestart(tx, lost.item))) held = undefined;
      let end = settled(
        typeof answer !== "object" || answer.variant !== "lost"
          ? answer
          : held
            ? { variant: "applied", operationRef: receiptKey ?? id }
            : "uncertain",
      );
      // Closure can commit while the send is in flight. Only an already settled signal is redundant.
      if (
        receiptKey === null &&
        intent.kind === "dispatch" &&
        (end.result === "target_not_found" || end.result === "target_rejected" || end.result === "retry_exhausted") &&
        (await tx.query(settledStepSignal, id))[0]
      )
        end = settled("duplicate");
      const { result, state, failure, code, outcome } = end;
      const delay = state === "pending" ? Math.min(60, 2 ** (attempt - 1)) : 0;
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
      if (!saved) return { ...end, won: false };
      if (receiptKey && state !== "pending" && receipt?.disposition !== "declined") {
        if (typeof result === "object") {
          // A delegated takeover settles when the cancellation finishes, after the runs are kept.
          if (result.variant === "applied" && takeover) return { ...end, won: true };
          const receipt = await settle(tx, receiptKey, result, ctx.projectId, id);
          if (lost && held) {
            if (lost.to === "cancelled" && targets.decideItemEnd({ ownerCancelled: true }) !== "cancelled")
              throw new Error("Missing cancellation decision");
            await moveLost(tx, ctx, lost.item, held, receipt, receiptKey, lost.to);
          }
        } else if (failure)
          await settle(
            tx,
            receiptKey,
            {
              variant: "declined",
              decline: {
                code: failure,
                // Of all refusals only this one asks the owner to look at something.
                recovery: result === WORKFLOW_MISSING ? { variant: "ref", recoveryRef: result } : { variant: "none" },
              },
            },
            ctx.projectId,
            id,
          );
        else throw new Error("Missing command disposition");
      }
      return { ...end, won: true };
    });
  const { won, state, code, outcome } = await complete(answer).catch((error: unknown) => {
    // A writer holds the item or a run of it. Left as it is, the claim would block the next try until it expires.
    const contended = error instanceof TransactionError && error.code === "conflict";
    if (contended && typeof answer === "object" && answer.variant === "lost") return complete("uncertain");
    throw error;
  });
  return {
    id,
    kind: intent.kind,
    attempt,
    state: won ? state : ("lost_claim" as const),
    code: won ? code : null,
    outcome: won ? outcome : null,
    stale: age >= 60,
  };
}

export function listRelayProblems(ctx: ProjectContext, limit = 100) {
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > 100) throw new Error("Invalid relay limit");
  return repository(ctx).run((tx) => tx.query(sql.problems, limit));
}

/** Reserve two pollers per target. Shutdown drains active calls under their existing deadlines. */
export async function pollRelay(
  context: ProjectContext,
  {
    busFor,
    ...delivery
  }: Omit<RelayTargets, "publishWake"> & {
    busFor(projectId: ProjectContext["projectId"]): {
      readonly projectId: string;
      publishWake: RelayTargets["publishWake"];
    };
  },
  signal: AbortSignal,
  report: (report: NonNullable<Awaited<ReturnType<typeof relayOnce>>>) => void,
  pause: (signal: AbortSignal) => Promise<void> = (signal) => delay(1000, undefined, { signal }),
) {
  const targets = {
    ...delivery,
    async publishWake(topic: string, eventId: string, signal: AbortSignal) {
      const bus = busFor(context.projectId);
      if (bus.projectId !== context.projectId)
        throw Object.assign(new Error("Relay project mismatch"), { nonRetryable: true });
      await bus.publishWake(topic, eventId, signal);
    },
  };
  const stop = new AbortController();
  const shutdown = AbortSignal.any([signal, stop.signal]);
  async function poll(kind: "dispatch" | "wake") {
    try {
      while (!shutdown.aborted) {
        const result = await relayOnce(context, targets, undefined, kind);
        if (result) report(result);
        else
          await pause(shutdown).catch((error) => {
            if (!shutdown.aborted) throw error;
          });
      }
    } finally {
      stop.abort();
    }
  }
  const results = await Promise.allSettled([poll("wake"), poll("wake"), poll("dispatch"), poll("dispatch")]);
  for (const result of results) if (result.status === "rejected") throw result.reason;
}
