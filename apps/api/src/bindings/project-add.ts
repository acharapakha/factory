import { validateCommandId, validateProjectId } from "@acharapakha/factory-contracts";
import { runChange } from "./project-change.ts";
import { type Env, SetupProblem, settingsUsage } from "./project-operator.ts";

export async function changeSetting(args: readonly string[], env: Env) {
  if (args[0] === "allow-questions") {
    const [, projectId, revision, flag, id] = args;
    const commandId = id ?? crypto.randomUUID();
    const expectedRevision = Number(revision);
    if (
      !validateProjectId(projectId) ||
      !Number.isSafeInteger(expectedRevision) ||
      expectedRevision < 1 ||
      String(expectedRevision) !== revision ||
      !(args.length === 3 || (args.length === 5 && flag === "--command-id")) ||
      !validateCommandId(commandId)
    )
      throw new SetupProblem(`Use ${settingsUsage}`);
    return runChange({ operation: "allow_questions", projectId, commandId, expectedRevision }, env);
  }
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
