import { randomUUID } from "node:crypto";
import { ApiError } from "@acharapakha/factory-contracts/sdk";
import { quoted } from "./change-text.ts";
import { type createCommands, receiptOutcome } from "./commands.ts";
import type { Verb } from "./index.ts";
import { PROGRAM } from "./program.ts";
import { ID } from "./receipt-store.ts";

type Commands = ReturnType<typeof createCommands>;

export function talkVerb(commands: Commands): Verb {
  return {
    name: "talk",
    summary: "Read the remarks for <item> and see which ones the writer received.",
    async run({ args, project }) {
      const [id] = args;
      if (!id || !ID.test(id) || args.length !== 1) return { status: "usage", message: `use ${PROGRAM} talk <item>` };
      return commands.read(project, ["GetWriterTalk"], async ({ client }, call) => {
        const data = await client.getWriterTalk(id, call);
        const states = { pending: "Not yet received", received: "Received", cancelled: "Not received" };
        const lines = data.entries.map(({ text, state }) => `You  ${quoted(text)}  ${states[state]}`);
        return { status: "ok", data, text: lines.join("\n") || "No remarks yet." };
      });
    },
  };
}

export function steerVerb(commands: Commands): Verb {
  return {
    name: "steer",
    summary: 'Give the writer of <item> a remark for its next turn: "<text>".',
    options: { "command-id": { type: "string" } },
    async run({ args, options, project }) {
      const [id, text] = args;
      const commandId = options["command-id"] ?? randomUUID();
      if (
        !id ||
        !ID.test(id) ||
        !text?.trim() ||
        args.length !== 2 ||
        typeof commandId !== "string" ||
        !ID.test(commandId)
      )
        return { status: "usage", message: `use ${PROGRAM} steer <item> "<text>" [--command-id <id>]` };
      return commands.read(project, ["GetWriterTalk", "SubmitSteer", "GetCommand"], async (scope, call) => {
        // The first post may have advanced the revision, even on another device.
        const receipt =
          options["command-id"] === undefined
            ? undefined
            : await scope.client.getCommand(commandId, call).catch((error: unknown) => {
                if (error instanceof ApiError && error.problem.code === "access_denied") return undefined;
                throw error;
              });
        const { revision, runId, entries } = await scope.client.getWriterTalk(id, call);
        if (receipt) {
          const known = receiptOutcome(receipt, { commandId, project: scope.project, operation: "SubmitSteer" });
          if (known.status !== "applied") return known;
          if (known.result.kind !== "citation" || !entries.some((e) => e.id === known.result.id && e.text === text))
            return { status: "refused", code: "IDEMPOTENCY_CONFLICT", commandId };
          return { ...known, note: "Already recorded." };
        }
        if (!runId) return { status: "refused", code: "writer_finished" };
        const result = await commands.submit({
          project: scope.project,
          commandId,
          operation: "SubmitSteer",
          input: { id, text, revision, runId },
          send: (client, commandId, input, request) =>
            client.submitSteer(
              input.id,
              {
                commandId,
                schemaId: "urn:factory:work:SubmitSteer:1",
                expectedRevision: input.revision,
                payload: {
                  variant: "direct",
                  text: input.text,
                  target: { variant: "run", runId: input.runId },
                  reviewedThrough: 0,
                },
              },
              request,
            ),
        });
        return result.status === "applied"
          ? { ...result, note: "Recorded. The writer will see this on its next turn." }
          : result;
      });
    },
  };
}
