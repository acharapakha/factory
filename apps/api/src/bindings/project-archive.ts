import { formats, validateCommandId, validateProjectId } from "@acharapakha/factory-contracts";
import { runChange } from "./project-change.ts";
import { type Env, SetupProblem } from "./project-operator.ts";

/** Called only by the local launcher in the process holding the exclusive start lock. */
export async function archiveCommand(args: readonly string[], env: Env) {
  const [projectId, flag, id] = args;
  const commandId = id ?? crypto.randomUUID();
  if (
    !validateProjectId(projectId) ||
    !formats.uuid(projectId) ||
    !validateCommandId(commandId) ||
    !(args.length === 1 || (args.length === 3 && flag === "--command-id"))
  )
    throw new SetupProblem("Use project archive <project UUID> [--command-id <id>].");
  return runChange({ operation: "archive", projectId, commandId }, env);
}
