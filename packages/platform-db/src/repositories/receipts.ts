import { type CommandReceipt, validateCommandId, validateContract } from "@acharapakha/factory-contracts";
import { commandKey, digest, type JsonValue } from "@acharapakha/factory-contracts/digest";
import type { ProjectContext } from "../bindings.ts";
import { COMMAND_RECEIPT_INITIAL, commandReceiptStep } from "../machines/command_receipt.generated.ts";
import { accept, receipt } from "../statements/delivery.ts";
import { rejectNul, repository } from "./activity.ts";
import { enqueueIntent } from "./outbox.ts";

type Request = Pick<CommandReceipt, "operationName" | "originalSchemaId" | "causation" | "servingBuild"> & {
  commandId: string;
  target: string;
  preconditions: JsonValue;
  payload: JsonValue;
};
export async function acceptCommand(ctx: ProjectContext, request: Request): Promise<CommandReceipt> {
  const { actor, principalScopeId, run } = repository(ctx);
  const { projectId } = ctx;
  const { commandId, operationName, target, preconditions, payload, originalSchemaId, causation, servingBuild } =
    structuredClone(request);
  if (!principalScopeId || !validateCommandId(commandId)) throw new Error("Authenticated project command required");
  rejectNul({ operationName, target, preconditions, payload, originalSchemaId, causation, servingBuild });
  const { instanceId } = actor;
  const key = commandKey({ variant: "project", projectId, principalScopeId, instanceId, commandId });
  const normalizedInputDigest = digest({ operationName, target, preconditions, payload });
  const proposed: CommandReceipt = {
    projectId,
    principalScopeId,
    instanceId,
    actor,
    commandId,
    operationName,
    originalSchemaId,
    normalizedInputDigest,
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
