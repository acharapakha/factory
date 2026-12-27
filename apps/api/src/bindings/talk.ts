import { validateItemId, validateSubmitSteer } from "@acharapakha/factory-contracts";
import { postRemark, writerTalk } from "@acharapakha/factory-platform-db";
import { commandRequest, openForOwner, type Repositories, readCommand, storeCommand } from "./commands.ts";
import { type Binding, OperationProblem } from "./http.ts";

export function talkBindings(db: Repositories, build: string): readonly Binding[] {
  return [
    [
      "GetWriterTalk",
      async (caller, _input, { projectId, id }) => {
        if (!validateItemId(id)) return;
        const context = await openForOwner(db, caller, projectId);
        return context && writerTalk(context, id);
      },
    ],
    [
      "SubmitSteer",
      async (caller, input, { projectId, id }, _stepUp, check) => {
        if (!validateItemId(id)) return;
        const context = await openForOwner(db, caller, projectId);
        if (!context) return;
        const command = readCommand(input);
        const { payload } = command;
        if (
          !validateSubmitSteer(payload) ||
          payload.variant !== "direct" ||
          payload.target.variant !== "run" ||
          payload.supersedes !== undefined ||
          !payload.text.trim() ||
          payload.text.includes("\0") ||
          !payload.text.isWellFormed()
        )
          throw new OperationProblem("invalid_request");
        await check?.(payload.text, payload.target.runId, command.expectedRevision);
        return storeCommand(
          postRemark(
            context,
            commandRequest("SubmitSteer", id, command, { ...payload, target: { ...payload.target } }, build),
          ),
        );
      },
    ],
  ];
}
