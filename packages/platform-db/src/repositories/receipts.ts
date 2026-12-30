import {
  type CommandReceipt,
  type Ref,
  validateCommandId,
  validateContract,
  validateId,
} from "@acharapakha/factory-contracts";
import { commandKey, digest, type JsonValue } from "@acharapakha/factory-contracts/digest";
import type { ProjectContext } from "../bindings.ts";
import { COMMAND_RECEIPT_INITIAL, commandReceiptStep } from "../machines/command_receipt.generated.ts";
import { accept, deliveredCommand, receipt, receiptByKey, recordChannel } from "../statements/delivery.ts";
import { handover, lockStarts } from "../statements/intakes.ts";
import { pendingShipment } from "../statements/items.ts";
import * as relay from "../statements/relay.ts";
import type { Tx } from "../transaction.ts";
import { rejectNul, repository } from "./activity.ts";
import { enqueueIntent } from "./outbox.ts";
import { conflict } from "./refusal.ts";

export type CommandRequest = Pick<
  CommandReceipt,
  "operationName" | "originalSchemaId" | "causation" | "servingBuild"
> & {
  commandId: string;
  target: string;
  preconditions: JsonValue;
  payload: JsonValue;
};
/** What a command came to within the transaction that stores its receipt. */
export type Disposed =
  { variant: "applied"; resultingRef: Ref } | { variant: "declined"; decline: NonNullable<CommandReceipt["decline"]> };

function proposal(ctx: ProjectContext, request: CommandRequest) {
  const { actor, principalScopeId } = repository(ctx);
  const { projectId } = ctx;
  const { commandId, operationName, target, preconditions, payload, originalSchemaId, causation, servingBuild } =
    structuredClone(request);
  if (!principalScopeId || !validateCommandId(commandId)) throw new Error("Authenticated project command required");
  rejectNul({ operationName, target, preconditions, payload, originalSchemaId, causation, servingBuild });
  const { instanceId } = actor;
  const proposed: CommandReceipt = {
    projectId,
    principalScopeId,
    instanceId,
    actor,
    commandId,
    operationName,
    originalSchemaId,
    normalizedInputDigest: digest({ operationName, target, preconditions, payload }),
    causation,
    servingBuild,
    disposition: "accepted",
    acceptedAt: new Date().toISOString(),
  };
  const checked = commandReceiptStep(
    COMMAND_RECEIPT_INITIAL,
    "validated",
    () => validateContract("urn:factory:commands:CommandReceipt:1", proposed, { projectId }).ok,
  );
  if (checked?.to !== "checking") throw new Error("Invalid project command");
  return { key: commandKey({ variant: "project", projectId, principalScopeId, instanceId, commandId }), proposed };
}

/** The stored receipt of this very command, or undefined for a new one. Another input under the same ID conflicts. */
async function lookup(tx: Tx, proposed: CommandReceipt): Promise<CommandReceipt | undefined> {
  const { projectId, principalScopeId, instanceId, commandId, normalizedInputDigest } = proposed;
  const [previous] = await tx.query(receipt, principalScopeId, commandId);
  if (!previous) return undefined;
  if (
    previous.projectId !== projectId ||
    previous.instanceId !== instanceId ||
    previous.principalScopeId !== principalScopeId ||
    previous.commandId !== commandId
  )
    throw new Error("Receipt unavailable");
  const next = commandReceiptStep("checking", "looked_up", (guard) =>
    guard === "existing_other_digest"
      ? previous.normalizedInputDigest !== normalizedInputDigest
      : guard === "existing_match_disclosure_ok",
  );
  if (next?.to !== "replayed") conflict();
  return previous;
}

/** Moves an accepted receipt to its end, once. */
export async function settleReceipt(tx: Tx, projectId: string, key: string, answer: Disposed): Promise<CommandReceipt> {
  const next = commandReceiptStep(
    "accepted",
    answer.variant === "applied" ? "consumer_accepted" : "consumer_declined",
    () => true,
  );
  if (next?.to !== answer.variant) throw new Error("Invalid receipt transition");
  const detail = answer.variant === "declined" ? answer.decline : answer.resultingRef;
  const [saved] = await tx.query(relay.settleReceipt, key, next.to, JSON.stringify(detail));
  if (
    saved?.disposition !== next.to ||
    saved.projectId !== projectId ||
    !validateContract("urn:factory:commands:CommandReceipt:1", saved, { projectId }).ok
  )
    throw new Error("Invalid consumer receipt");
  return saved;
}

/**
 * Stores the receipt, then runs `act` in the same transaction, once per command. Without an answer from `act` the
 * receipt stays accepted, and the relay settles it.
 */
export async function disposeCommand(
  ctx: ProjectContext,
  request: CommandRequest,
  act: (tx: Tx, key: string) => Promise<Disposed | undefined>,
): Promise<CommandReceipt> {
  return repository(ctx).run((tx) => disposeWithin(tx, ctx, request, act));
}

/**
 * Accepts a command once `keep` has stored its request elsewhere. The command's ID is taken first, and if `keep` fails,
 * no receipt remains. `keep` gets no transaction.
 */
export function acceptCommandAfter(ctx: ProjectContext, request: CommandRequest, keep: () => Promise<void>) {
  return disposeCommand(ctx, request, async () => void (await keep()));
}

/** `disposeCommand` as a part of a transaction that already runs. */
export async function disposeWithin(
  tx: Tx,
  ctx: ProjectContext,
  request: CommandRequest,
  act: (tx: Tx, key: string) => Promise<Disposed | undefined>,
): Promise<CommandReceipt> {
  const { key, proposed } = proposal(ctx, request);
  const { projectId, principalScopeId, commandId, normalizedInputDigest } = proposed;
  const previous = await lookup(tx, proposed);
  if (previous) return previous;
  const [created] = await tx.query(
    accept,
    projectId,
    principalScopeId,
    commandId,
    key,
    normalizedInputDigest.slice(7),
    JSON.stringify(proposed),
  );
  if (!created) {
    const winner = await lookup(tx, proposed);
    if (!winner) throw new Error("Receipt unavailable");
    return winner;
  }
  if (commandReceiptStep("checking", "looked_up", () => false)?.to !== "accepted")
    throw new Error("Invalid receipt transition");
  // Only the first writer records its verified channel. A replay may come from another device.
  const { ownerChannel } = repository(ctx);
  if (ownerChannel !== undefined) await tx.query(recordChannel, projectId, key, ownerChannel);
  const answer = await act(tx, key);
  return answer ? settleReceipt(tx, projectId, key, answer) : proposed;
}

/** `dispatch` is what the target gets, when that is not the command's own payload. It is built from the delivery key. */
export async function acceptCommand(
  ctx: ProjectContext,
  request: CommandRequest,
  dispatch?: (key: string) => { contract: string; payload: JsonValue },
): Promise<CommandReceipt> {
  const { target, preconditions, payload, originalSchemaId } = structuredClone(request);
  return disposeCommand(ctx, request, async (tx, key) => {
    if (request.operationName === "ResumeWork" || request.operationName === "CancelWork") {
      await tx.query(lockStarts, ctx.projectId);
      const [held] = await tx.query(handover, target);
      if (
        held &&
        ((await tx.query(pendingShipment, target)).length ||
          !(
            typeof preconditions === "object" &&
            preconditions &&
            "handover" in preconditions &&
            preconditions.handover === held.folder
          ))
      )
        return {
          variant: "declined",
          decline: { code: "invalid_request", recovery: { variant: "ref", recoveryRef: "takeover_under_way" } },
        };
    }
    const sent = dispatch?.(key) ?? { contract: originalSchemaId, payload };
    await enqueueIntent(tx, ctx.projectId, { kind: "dispatch", dedupeKey: key, target, preconditions, ...sent }, key);
    return undefined;
  });
}

/** Stores that the command was refused before anything was done. */
export function declineCommand(
  ctx: ProjectContext,
  request: CommandRequest,
  decline: NonNullable<CommandReceipt["decline"]>,
) {
  return disposeCommand(ctx, request, async () => ({ variant: "declined", decline }));
}

/** The receipt of the same command if it was given before, so that a repeat does no work outside the database. */
export async function replayCommand(ctx: ProjectContext, request: CommandRequest): Promise<CommandReceipt | undefined> {
  const { proposed } = proposal(ctx, request);
  return repository(ctx).run((tx) => lookup(tx, proposed));
}

/** A stored command of the project with what its target gets. Undefined also for one that was never sent anywhere. */
export async function readDeliveredCommand(ctx: ProjectContext, commandKey: string) {
  if (!validateId(commandKey)) throw new Error("Invalid command key");
  return repository(ctx).run(async (tx) => (await tx.query(deliveredCommand, commandKey))[0]);
}

/** The caller's own command, or any command of the project by the key that its delivery carries. */
export async function readReceipt(
  ctx: ProjectContext,
  by: { commandId: string } | { commandKey: string },
): Promise<CommandReceipt | undefined> {
  const { principalScopeId, run } = repository(ctx);
  if ("commandKey" in by) {
    if (!validateId(by.commandKey)) throw new Error("Invalid command key");
    return run(async (tx) => (await tx.query(receiptByKey, by.commandKey))[0]);
  }
  if (!principalScopeId || !validateCommandId(by.commandId)) throw new Error("Authenticated project command required");
  return run(async (tx) => (await tx.query(receipt, principalScopeId, by.commandId))[0]);
}
