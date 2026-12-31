import { randomUUID } from "node:crypto";
import { ApiError } from "@acharapakha/factory-contracts/sdk";
import { commandLine, PROGRAM } from "@acharapakha/factory-contracts/words";
import { approvalCard, mergeOnly } from "./approval-card.ts";
import type { Client, createCommands } from "./commands.ts";
import type { Verb } from "./index.ts";
import { itemOfApproval } from "./open-approvals.ts";
import { ID } from "./receipt-store.ts";

const OPERATION = "SendBackApproval";
export const READ_RETURNS = "GetApprovalReturns";
export type Returns = Awaited<ReturnType<Client["getApprovalReturns"]>>;

/** Why a change can't go back, for each state that says so. */
const REFUSALS = {
  used_up: "return_used_up",
  unsupported: "return_unsupported",
  sent_back: "approval_closed",
  closed: "approval_closed",
} as const;

/**
 * Whether these changes can go back to the agent, by approval. One that the server can't answer for is left out, and
 * nothing is offered for it.
 */
export async function returnsOf(
  { client, operations }: { readonly client: Client; readonly operations: readonly string[] },
  approvalIds: readonly string[],
  call: Parameters<Client["getApprovalReturns"]>[1],
): Promise<ReadonlyMap<string, Returns>> {
  if (!operations.includes(READ_RETURNS)) return new Map();
  const found = await Promise.all(
    approvalIds.map(async (id) => {
      try {
        return [[id, await client.getApprovalReturns(id, call)] as const];
      } catch (error) {
        if (error instanceof ApiError) return [];
        throw error;
      }
    }),
  );
  return new Map(found.flat());
}

/** Has the work tried again with the owner's words. It can only stop a change from shipping, so it asks no question. */
export function sendBackVerb(commands: ReturnType<typeof createCommands>): Verb {
  return {
    name: "send-back",
    summary:
      'Send the change behind <approval> back to the agent, and say what should be different: "<note>". With --show-next the next version waits for you in any case.',
    options: { "command-id": { type: "string" }, "show-next": { type: "boolean" } },
    async run({ args, options, project, show }) {
      const [id, note] = args;
      const showNext = options["show-next"] === true;
      const commandId = options["command-id"] ?? randomUUID();
      if (
        args.length !== 2 ||
        !id ||
        !ID.test(id) ||
        !note?.trim() ||
        typeof commandId !== "string" ||
        !ID.test(commandId)
      )
        return {
          status: "usage",
          message: `use ${PROGRAM} send-back <approval> "<note>" [--show-next] [--command-id <id>]`,
        };
      return commands.read(project, ["GetApproval", READ_RETURNS, OPERATION, "GetCommand"], async (scope, call) => {
        const view = await scope.client.getApproval(id, call).catch((error: unknown) => {
          if (error instanceof ApiError && error.problem.code === "access_denied")
            show(["There is no approval with that ID for you."]);
          throw error;
        });
        show(approvalCard(view, project, { full: false, readable: false }));
        const returns = await scope.client.getApprovalReturns(id, call);
        // A named command can be one whose answer got lost. The server knows it and gives that answer again.
        if (returns.state !== "possible" && options["command-id"] === undefined)
          return { status: "refused", code: REFUSALS[returns.state] };
        const outcome = await commands.submit({
          project: scope.project,
          commandId,
          operation: OPERATION,
          input: { id, expectedDigest: view.scope.scopeDigest, note, ...(showNext && { showNext }) },
          send: (client, commandId, { id, ...payload }, request) =>
            client.sendBackApproval(
              id,
              { commandId, schemaId: "urn:factory:human-desk:SendBackApproval:1", payload },
              request,
            ),
        });
        if (outcome.status !== "applied") return outcome;
        const item = await itemOfApproval(scope.client, id, call);
        const closed = mergeOnly(view.scope.steps)
          ? "This request is closed. The pull request stays open and is not merged."
          : "This request is closed, and nothing of the change is pushed.";
        const next = showNext
          ? "and then the factory asks you again"
          : "and the factory asks you again unless a review may approve and finds your words followed";
        return {
          ...outcome,
          note: `Sent back. ${closed} The agent goes on from it with your words, ${next}. See how far it is with: ${commandLine(project, "status", item ?? "<item>")}`,
        };
      });
    },
  };
}
