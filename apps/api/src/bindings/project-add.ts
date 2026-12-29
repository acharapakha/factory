import { validateProjectId } from "@acharapakha/factory-contracts";
import { changeOptions, runChange } from "./project-change.ts";
import { type Env, SetupProblem, settingsUsage } from "./project-operator.ts";

export async function changeSetting(words: readonly string[], env: Env) {
  const { args, commandId, yes } = changeOptions(words);
  const [action, projectId, key, path] = args;
  if (!validateProjectId(projectId)) throw new SetupProblem(`Use ${settingsUsage}`);
  if (action === "allow-questions") {
    const revision = Number(key);
    if (args.length !== 3 || !Number.isSafeInteger(revision) || revision < 1 || String(revision) !== key)
      throw new SetupProblem(`Use ${settingsUsage}`);
    return runChange({ operation: "allow_questions", projectId, commandId, expectedRevision: revision }, env, yes);
  }
  if (args.length !== 4 || key !== "policy.protected_paths" || !path) throw new SetupProblem(`Use ${settingsUsage}`);
  return runChange({ operation: "add_protected_path", projectId, commandId, path }, env, yes);
}
