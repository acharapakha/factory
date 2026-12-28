import { validateAnswerAsk, validateItemId, validateSubmitSteer } from "@acharapakha/factory-contracts";
import { writerConversation } from "@acharapakha/factory-features/human-desk/api";
import { answerAsk, postRemark, StorageRefusal, writerTalk } from "@acharapakha/factory-platform-db";
import {
  commandRequest,
  openForOwner,
  openForOwnerOrChat,
  type Repositories,
  readCommand,
  storeCommand,
} from "./commands.ts";
import { type Binding, OperationProblem } from "./http.ts";

export function talkBindings(db: Repositories, build: string): readonly Binding[] {
  const read =
    (load: typeof writerConversation | typeof writerTalk): Binding[1] =>
    async (caller, _input, { projectId, id }) => {
      if (!validateItemId(id)) return;
      const context = await openForOwnerOrChat(db, caller, projectId);
      if (!context) return;
      try {
        const result = await load(context, id);
        if (result === null) throw new OperationProblem("POLICY_STORE_UNAVAILABLE");
        return result;
      } catch (error) {
        // A posted question can be addressed to a different owner.
        if (error instanceof StorageRefusal && error.code === "invalid_request") return;
        throw error;
      }
    };
  return [
    [
      "AnswerAsk",
      async (caller, input, { projectId, id }, _stepUp, check) => {
        if (!validateItemId(id)) return;
        const context = await openForOwner(db, caller, projectId);
        if (!context) return;
        const command = readCommand(input);
        const { payload } = command;
        if (!validateAnswerAsk(payload) || payload.askId !== payload.replyTo || payload.choice.variant !== "option")
          throw new OperationProblem("invalid_request");
        await check?.();
        return storeCommand(
          answerAsk(
            context,
            commandRequest("AnswerAsk", id, command, { ...payload, choice: { ...payload.choice } }, build),
          ),
        );
      },
    ],
    ["GetWriterTalk", read(writerTalk)],
    ["GetWriterConversation", read(writerConversation)],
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
        await check?.();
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
