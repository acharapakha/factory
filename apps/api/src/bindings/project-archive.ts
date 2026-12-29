import { formats, validateProjectId } from "@acharapakha/factory-contracts";
import { changeOptions, runChange } from "./project-change.ts";
import { type Env, SetupProblem } from "./project-operator.ts";

/** Called only by the local launcher in the process holding the exclusive start lock. */
export async function archiveCommand(words: readonly string[], env: Env) {
  const { args, commandId, yes } = changeOptions(words);
  const [projectId] = args;
  if (args.length !== 1 || !validateProjectId(projectId) || !formats.uuid(projectId))
    throw new SetupProblem("Use project archive <project UUID> [--command-id <id>] [--yes <digest>].");
  return runChange({ operation: "archive", projectId, commandId }, env, yes);
}
