// For the operator's project commands alone. The directory needs the login that owns the schema.
import { openRepositoriesFor } from "./repositories/activity.ts";
import { openStore } from "./store.ts";
import type { Options } from "./transaction.ts";

export type { CheckProjectChange, ProjectChangeRequest } from "./repositories/project-change.ts";
export { openDirectory } from "./repositories/projects.ts";

/** Opens a project for its owner while it is being set up. Every other scope refuses it until it is active. */
export function openSetupRepositories(options: Options) {
  const { close, resolveScope } = openRepositoriesFor(openStore(options, "setup"));
  return { close, resolveScope };
}
