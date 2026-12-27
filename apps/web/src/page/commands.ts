// The only place that makes a command to copy. Whatever is in one runs in the owner's terminal.

import { commandLine, missingWorkflowCommand } from "@acharapakha/factory-contracts/words";

/** The one shape of all IDs in the factory's contracts. No sign in it means anything to a shell. */
const ID = /^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$/;
export const isId = (text: string): boolean => ID.test(text);
const DIGEST = /^sha256:[0-9a-f]{64}$/;

/** The command for a request that was read here. The terminal refuses it once the request has another digest. */
export function approveCommand(projectId: string, approvalId: string, digest: string): string | undefined {
  const command = commandFor(projectId, "approve", approvalId);
  return command && DIGEST.test(digest) ? `${command} --digest ${digest}` : undefined;
}

/** The command, or undefined when an ID is not one: it can come from the page's address or from an answer. */
export function commandFor(
  projectId: string,
  ...[verb, id, revision, missing]:
    | ["list", id?: undefined]
    | ["cancel", id: string, revision: string | undefined, missing?: boolean]
    | ["status" | "approve" | "reject" | "diff" | "resume" | "start", id: string]
): string | undefined {
  if (!isId(projectId) || (id !== undefined && !isId(id))) return undefined;
  if (verb === "cancel") {
    if (revision === undefined || !isId(revision)) return undefined;
    return missing
      ? missingWorkflowCommand(projectId, id, revision)
      : commandLine(projectId, verb, id, "--revision", revision);
  }
  return id === undefined ? commandLine(projectId, verb) : commandLine(projectId, verb, id);
}
