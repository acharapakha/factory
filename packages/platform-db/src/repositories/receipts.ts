import { type CommandReceipt, type Ref, validateCommandId, validateContract } from "@acharapakha/factory-contracts";
import { commandKey, digest, type JsonValue } from "@acharapakha/factory-contracts/digest";
import type { ProjectContext } from "../bindings.ts";
import { StorageRefusal } from "../errors.ts";
import { COMMAND_RECEIPT_INITIAL, commandReceiptStep } from "../machines/command_receipt.generated.ts";
import { accept, receipt } from "../statements/delivery.ts";
import type { Tx } from "../transaction.ts";
import { rejectNul, repository } from "./activity.ts";
import { enqueueIntent } from "./outbox.ts";

type Request = Pick<CommandReceipt, "operationName" | "originalSchemaId" | "causation" | "servingBuild"> & {
  commandId: string;
  target: string;
  preconditions: JsonValue;
  payload: JsonValue;
};
export type AppliedCommand = Request & { resultingRef: Ref };

function propose(ctx: ProjectContext, request: Request) {
  const { actor, principalScopeId } = repository(ctx);
  const { projectId } = ctx;
  const { commandId, operationName, target, preconditions, payload, originalSchemaId, causation, servingBuild } =
    structuredClone(request);
  if (!principalScopeId || !validateCommandId(commandId)) throw new Error("Authenticated project command required");
  rejectNul({ operationName, target, preconditions, payload, originalSchemaId, causation, servingBuild });
  const { instanceId } = actor;
  const receipt: CommandReceipt = {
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
  return { receipt, key: commandKey({ variant: "project", projectId, principalScopeId, instanceId, commandId }) };
}

/** The stored receipt of this caller's command, or null. */
export async function readReceipt(ctx: ProjectContext, commandId: string) {
  const { principalScopeId, run } = repository(ctx);
  if (!principalScopeId || !validateCommandId(commandId)) return null;
  return run(async (tx) => (await tx.query(receipt, principalScopeId, commandId))[0] ?? null);
}

/** The receipt of an earlier attempt at exactly this command, or null. The same ID with other input is refused. */
export async function findReceipt(ctx: ProjectContext, request: Request) {
  const { normalizedInputDigest } = propose(ctx, request).receipt;
  const stored = await readReceipt(ctx, request.commandId);
  if (stored && stored.normalizedInputDigest !== normalizedInputDigest)
    throw new StorageRefusal("idempotency_conflict", "IDEMPOTENCY_CONFLICT");
  return stored;
}

/** Stores a finished command inside the write that is its whole effect. Nothing is dispatched for it. */
export async function applyCommand(tx: Tx, ctx: ProjectContext, command: AppliedCommand): Promise<CommandReceipt> {
  const { receipt: proposed, key } = propose(ctx, command);
  const { projectId, principalScopeId, commandId, normalizedInputDigest } = proposed;
  const applied: CommandReceipt = {
    ...proposed,
    disposition: "applied",
    resultingRef: structuredClone(command.resultingRef),
  };
  if (!validateContract("urn:factory:commands:CommandReceipt:1", applied, { projectId }).ok)
    throw new Error("Invalid project command");
  const values = [key, normalizedInputDigest.slice(7), JSON.stringify(applied)] as const;
  if (!(await tx.query(accept, projectId, principalScopeId, commandId, ...values))[0])
    throw new StorageRefusal("idempotency_conflict", "IDEMPOTENCY_CONFLICT");
  return applied;
}

export async function acceptCommand(ctx: ProjectContext, request: Request): Promise<CommandReceipt> {
  const { run } = repository(ctx);
  const { receipt: proposed, key } = propose(ctx, request);
  const { projectId, principalScopeId, instanceId, commandId, normalizedInputDigest, originalSchemaId } = proposed;
  const { target, payload, preconditions } = structuredClone(request);
  const checked = commandReceiptStep(
    COMMAND_RECEIPT_INITIAL,
    "validated",
    () => validateContract("urn:factory:commands:CommandReceipt:1", proposed, { projectId }).ok,
  );
  if (checked?.to !== "checking") throw new Error("Invalid project command");
  return run(async (tx) => {
    const lookup = async () => (await tx.query(receipt, principalScopeId, commandId))[0];
    let previous = await lookup();
    if (!previous) {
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
        previous = await lookup();
        if (!previous) throw new Error("Receipt unavailable");
      }
    }
    if (
      previous &&
      (previous.projectId !== projectId ||
        previous.instanceId !== instanceId ||
        previous.principalScopeId !== principalScopeId ||
        previous.commandId !== commandId)
    )
      throw new Error("Receipt unavailable");
    const next = commandReceiptStep(
      checked.to,
      "looked_up",
      (guard) =>
        !!previous &&
        (guard === "existing_other_digest"
          ? previous.normalizedInputDigest !== normalizedInputDigest
          : guard === "existing_match_disclosure_ok"),
    );
    if (next?.to === "replayed" && previous) return previous;
    if (next?.to !== "accepted") throw new Error("IDEMPOTENCY_CONFLICT");
    await enqueueIntent(
      tx,
      projectId,
      { kind: "dispatch", dedupeKey: key, target, contract: originalSchemaId, payload, preconditions },
      key,
    );
    return structuredClone(proposed);
  });
}
