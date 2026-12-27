import { validateRunId } from "@acharapakha/factory-contracts";
import { type activityBuffer, readRunActivity } from "@acharapakha/factory-features/session/api";
import { openForOwner, type Repositories } from "./commands.ts";
import type { Binding } from "./http.ts";

/** Sharing observations between polls must never share the caller's authority. */
export function watchBindings(db: Repositories, activity: ReturnType<typeof activityBuffer>): readonly Binding[] {
  return [
    [
      "GetRunActivity",
      async (caller, _input, { projectId, id }) => {
        const context = await openForOwner(db, caller, projectId);
        if (!context || !validateRunId(id)) return undefined;
        return readRunActivity(context, id, activity);
      },
    ],
  ];
}
