import { type ClientPrincipal, type CommandReceipt, validateId } from "@acharapakha/factory-contracts";
import type { JsonValue } from "@acharapakha/factory-contracts/digest";
import {
  type CommandRequest,
  isOwner,
  type openRepositories,
  type ProjectContext,
  readReceipt,
  StorageRefusal,
} from "@acharapakha/factory-platform-db";
import { isChat } from "./chat-login.ts";
import { type Binding, OperationProblem } from "./http.ts";

export type Repositories = Pick<ReturnType<typeof openRepositories>, "resolveScope">;

/** The project as this caller may open it. A missing project and a forbidden one are both undefined. */
export async function open(
  db: Repositories,
  caller: ClientPrincipal,
  projectId: string | undefined,
): Promise<ProjectContext | undefined> {
  const scope = await db.resolveScope(caller, projectId ?? "");
  return scope.ok ? scope.value : undefined;
}

/** `open` for a command. Only the project's owner gives one, in person: no member, no agent and no connector. */
export async function openForOwner(...[db, caller, projectId]: Parameters<typeof open>) {
  if (!caller.verifiedOwnerChannel) return undefined;
  const context = await open(db, caller, projectId);
  return context && isOwner(context) ? context : undefined;
}

/** As `openForOwner`, and also for a chat of the project's owner. Only what a chat may do asks for this one. */
export const openForOwnerOrChat = (...[db, caller, projectId]: Parameters<typeof open>) =>
  (isChat(caller) ? open : openForOwner)(db, caller, projectId);

/** The parts of a command that the HTTP binding has already checked against its schema. */
export function readCommand(input: unknown) {
  if (!input || typeof input !== "object" || !("commandId" in input && "schemaId" in input && "payload" in input))
    throw new Error("Invalid command");
  const { commandId, schemaId, payload } = input;
  const expectedRevision = "expectedRevision" in input ? input.expectedRevision : undefined;
  if (
    typeof commandId !== "string" ||
    typeof schemaId !== "string" ||
    (expectedRevision !== undefined && !validateId(expectedRevision))
  )
    throw new Error("Invalid command");
  return { commandId, schemaId, payload, expectedRevision };
}

/** What the receipt of a command is made of. */
export function commandRequest(
  operationName: string,
  target: string,
  { commandId, schemaId, expectedRevision }: ReturnType<typeof readCommand>,
  payload: { readonly [field: string]: JsonValue },
  servingBuild: string,
): CommandRequest {
  return {
    commandId,
    operationName,
    target,
    preconditions: expectedRevision === undefined ? {} : { expectedRevision },
    payload,
    originalSchemaId: schemaId,
    causation: { variant: "root", correlationId: commandId },
    servingBuild,
  };
}

/** Runs what stores a command. Other input under a used command ID becomes the HTTP conflict. */
export async function storeCommand<T extends CommandReceipt | null | { receipt: CommandReceipt }>(
  work: Promise<T>,
): Promise<T> {
  try {
    return await work;
  } catch (error) {
    if (error instanceof StorageRefusal && error.code === "IDEMPOTENCY_CONFLICT")
      throw new OperationProblem("IDEMPOTENCY_CONFLICT");
    throw error;
  }
}

/** Only the caller's own commands are found. */
export function commandBindings(db: Repositories): readonly Binding[] {
  return [
    [
      "GetCommand",
      async (caller, _input, { projectId, commandId = "" }) => {
        const context = await open(db, caller, projectId);
        return context && readReceipt(context, { commandId });
      },
    ],
  ];
}
