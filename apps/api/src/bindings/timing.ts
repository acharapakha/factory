import { validateItemId } from "@acharapakha/factory-contracts";
import { workTiming } from "@acharapakha/factory-features/session/api";
import { readsAsOwner } from "@acharapakha/factory-platform-db";
import { open, type Repositories } from "./commands.ts";
import type { Binding } from "./http.ts";

/** Only the project's owner sees where the time of its work went. A member and a stranger get the same refusal. */
export function timingBindings(db: Repositories): readonly Binding[] {
  return [
    [
      "GetWorkTiming",
      async (caller, _input, { projectId, id }) => {
        const context = await open(db, caller, projectId);
        if (!context || !readsAsOwner(context) || !validateItemId(id)) return undefined;
        return workTiming(context, id);
      },
    ],
  ];
}
