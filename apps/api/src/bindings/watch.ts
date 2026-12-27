import { validateRunId } from "@acharapakha/factory-contracts";
import { readRunActivity } from "@acharapakha/factory-features/session/api";
import { openForOwner, type Repositories } from "./commands.ts";
import type { Binding } from "./http.ts";
import type { runnerSettings } from "./runner.ts";

/** Sharing observations between polls must never share the caller's authority. */
export function watchBindings(
  db: Repositories,
  { projectIds, activity }: NonNullable<ReturnType<typeof runnerSettings>>,
): readonly Binding[] {
  return [
    [
      "GetRunActivity",
      async (caller, _input, { projectId, id }) => {
        const context = await openForOwner(db, caller, projectId);
        if (!context || !projectIds.includes(context.projectId) || !validateRunId(id)) return undefined;
        return readRunActivity(context, id, activity);
      },
    ],
  ];
}
