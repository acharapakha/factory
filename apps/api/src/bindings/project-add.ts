import { validateCommandId, validateProjectId } from "@acharapakha/factory-contracts";
import { runChange } from "./project-change.ts";
import { type Env, SetupProblem, settingsUsage } from "./project-operator.ts";

export async function addPath(args: readonly string[], env: Env) {
  const [, projectId, key, path, flag, id] = args;
  const commandId = id ?? crypto.randomUUID();
  if (
    !validateProjectId(projectId) ||
    key !== "policy.protected_paths" ||
    !path ||
    (args.length !== 4 && !(args.length === 6 && flag === "--command-id")) ||
    !validateCommandId(commandId)
  )
    throw new SetupProblem(`Use ${settingsUsage}`);

  return runChange({ operation: "add_protected_path", projectId, commandId, path }, env);
}
