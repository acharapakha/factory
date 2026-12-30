import { validateRunId } from "@acharapakha/factory-contracts";
import {
  type activityBuffer,
  type outputBuffer,
  readRunActivity,
  readRunCommand,
  readRunOutput,
} from "@acharapakha/factory-features/session/api";
import { openForOwner, type Repositories } from "./commands.ts";
import type { Binding } from "./http.ts";

/** Sharing observations between polls must never share the caller's authority. */
export function watchBindings(
  db: Repositories,
  activity: ReturnType<typeof activityBuffer>,
  output: ReturnType<typeof outputBuffer>,
): readonly Binding[] {
  return [
    [
      "GetRunActivity",
      async (caller, _input, { projectId, id }) => {
        const context = await openForOwner(db, caller, projectId);
        if (!context || !validateRunId(id)) return undefined;
        return readRunActivity(context, id, activity);
      },
    ],
    [
      "GetRunOutput",
      async (caller, _input, { projectId, id }) => {
        const context = await openForOwner(db, caller, projectId);
        if (!context || !validateRunId(id)) return undefined;
        return readRunOutput(context, id, output);
      },
    ],
    [
      "GetRunCommand",
      async (caller, _input, { projectId, id }, _step, _check, clean) => {
        const context = await openForOwner(db, caller, projectId);
        if (!clean || !context || !validateRunId(id)) return undefined;
        return readRunCommand(context, id, output, clean);
      },
    ],
  ];
}
