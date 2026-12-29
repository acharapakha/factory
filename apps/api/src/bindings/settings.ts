import { validateProjectSettingsQuery } from "@acharapakha/factory-contracts";
import { readEffectiveSettings } from "@acharapakha/factory-features/projects/api";
import { ProvisionError } from "@acharapakha/factory-platform-db";
import type { Repositories } from "./commands.ts";
import { type Binding, OperationProblem } from "./http.ts";
import { type Env, installedDefaults } from "./project-operator.ts";

export function settingsBinding(db: Repositories, env: Env): Binding {
  return [
    "GetEffectiveSettings",
    async (caller, input, { projectId }) => {
      if (!projectId || !validateProjectSettingsQuery(input)) throw new OperationProblem("invalid_request");
      try {
        return await readEffectiveSettings(db, caller, projectId, input.key, () => installedDefaults(env));
      } catch (error) {
        if (error instanceof ProvisionError && error.code === "not_owner") return undefined;
        throw new OperationProblem("POLICY_STORE_UNAVAILABLE");
      }
    },
  ];
}
