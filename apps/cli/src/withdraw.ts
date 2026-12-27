import { randomUUID } from "node:crypto";
import { ApiError } from "@acharapakha/factory-contracts/sdk";
import { PROGRAM } from "@acharapakha/factory-contracts/words";
import { approvalCard } from "./approval-card.ts";
import type { createCommands } from "./commands.ts";
import type { Verb } from "./index.ts";
import { ID } from "./receipt-store.ts";

const OPERATION = "WithdrawApproval";

/** Takes an approval back. It can only stop work, so it asks no question. */
export function withdrawVerb(commands: ReturnType<typeof createCommands>): Verb {
  return {
    name: "withdraw",
    summary: "Take back <approval>, as long as nothing was pushed under it.",
    options: { "command-id": { type: "string" } },
    async run({ args, options, project, show }) {
      const [id] = args;
      const commandId = options["command-id"] ?? randomUUID();
      if (args.length !== 1 || !id || !ID.test(id) || typeof commandId !== "string" || !ID.test(commandId))
        return { status: "usage", message: `use ${PROGRAM} withdraw <approval> [--command-id <id>]` };
      return commands.read(project, ["GetApproval", OPERATION, "GetCommand"], async (scope, call) => {
        const view = await scope.client.getApproval(id, call).catch((error: unknown) => {
          if (error instanceof ApiError && error.problem.code === "access_denied")
            show(["There is no approval with that ID for you."]);
          throw error;
        });
        show(approvalCard(view, project, { full: false, readable: false }));
        // A named command can be one whose answer got lost. The server knows it and gives that answer again.
        if (options["command-id"] === undefined) {
          if (view.withdrawal?.reason === "already_started")
            return { status: "refused", code: "approval_already_started" };
          if (view.state !== "approved") return { status: "refused", code: "approval_not_given" };
          if (!view.actions.some(({ operationId }) => operationId === OPERATION))
            return { status: "refused", code: "access_denied" };
        }
        const outcome = await commands.submit({
          project: scope.project,
          commandId,
          operation: OPERATION,
          input: { id, expectedDigest: view.scope.scopeDigest },
          send: (client, commandId, { id, expectedDigest }, request) =>
            client.withdrawApproval(
              id,
              { commandId, schemaId: "urn:factory:human-desk:WithdrawApproval:1", payload: { expectedDigest } },
              request,
            ),
        });
        return outcome.status === "applied"
          ? {
              ...outcome,
              note: "Taken back. Nothing is pushed or merged under this approval. The factory asks again, and then only the owner can approve.",
            }
          : outcome;
      });
    },
  };
}
