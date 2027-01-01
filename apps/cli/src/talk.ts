import { randomUUID } from "node:crypto";
import { ApiError } from "@acharapakha/factory-contracts/sdk";
import { commandLine, PROGRAM, quoted } from "@acharapakha/factory-contracts/words";
import { type Client, type createCommands, receiptOutcome } from "./commands.ts";
import type { Verb } from "./index.ts";
import { ID } from "./receipt-store.ts";

type Commands = ReturnType<typeof createCommands>;

type Conversation = Awaited<ReturnType<Client["getWriterConversation"]>>;
const states = { pending: "Not yet received", received: "Received", cancelled: "Not received" };
function received({ state, runId }: { state: "pending" | "received" | "cancelled"; runId: string }) {
  if (state === "received") return `Reached the agent on run ${runId}.`;
  return state === "pending"
    ? "Waiting for the next writer turn. The writer has yet to confirm receipt."
    : "Not received. No writer can confirm delivery for this item.";
}

function lines(entry: Conversation["entries"][number]): string[] {
  switch (entry.variant) {
    case "remark":
      return [`You  ${quoted(entry.text)}  ${received(entry)}`];
    case "answer":
      return [`You chose option ${entry.optionId.slice(1)} for question ${entry.askId}.  ${states[entry.state]}`];
    case "question":
      return [
        `Writer  ${quoted(entry.text)}`,
        ...entry.options.map((label, index) => `  ${index + 1}  ${quoted(label)}`),
        `  Question ${entry.id}. ${entry.state === "open" ? `Waiting for you until ${entry.waitUntil}.` : entry.state === "answered" ? "Answered." : "Cancelled."}`,
      ];
  }
}

export function talkVerb(commands: Commands): Verb {
  return {
    name: "talk",
    summary: "Read the conversation with the writer of <item>.",
    async run({ args, project }) {
      const [id] = args;
      if (!id || !ID.test(id) || args.length !== 1) return { status: "usage", message: `use ${PROGRAM} talk <item>` };
      return commands.read(project, [], async ({ client, operations }, call) => {
        if (operations.includes("GetWriterConversation")) {
          const data = await client.getWriterConversation(id, call);
          const writer = data.runId ? `Writer: ${data.runId}` : "No current writer.";
          const text = [writer, ...(data.entries.length ? data.entries.flatMap(lines) : ["No messages yet."])];
          if (operations.includes("AnswerAsk"))
            for (const entry of data.entries)
              if (entry.variant === "question" && entry.state === "open")
                text.push(`  ${commandLine(project, "answer", id, entry.id)}`);
          return { status: "ok", data, text: text.join("\n") };
        }
        if (!operations.includes("GetWriterTalk")) return { status: "refused", code: "operation_unavailable" };
        const data = await client.getWriterTalk(id, call);
        const remarks = data.entries.map((entry) => `You  ${quoted(entry.text)}  ${received(entry)}`);
        return { status: "ok", data, text: remarks.join("\n") || "No remarks yet." };
      });
    },
  };
}

export function steerVerb(commands: Commands): Verb {
  return {
    name: "steer",
    summary: 'Give the writer of <item> a remark: "<text>".',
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
          const entry = entries.find((e) => e.id === known.result.id);
          if (known.result.kind !== "citation" || entry?.text !== text)
            return { status: "refused", code: "IDEMPOTENCY_CONFLICT", commandId };
          return { ...known, note: `Already recorded. ${received(entry)}` };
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
        if (result.status !== "applied") return result;
        const latest = await scope.client.getWriterTalk(id, call).catch(() => undefined);
        const entry = latest?.entries.find((e) => e.id === result.result.id);
        const delivery = entry
          ? received(entry)
          : "Delivery status is unavailable. Read the writer conversation to check again.";
        return { ...result, note: `Recorded. ${delivery}` };
      });
    },
  };
}

export function answerVerb(commands: Commands): Verb {
  return {
    name: "answer",
    summary: "Show a writer's question and answer with its option number.",
    options: { "command-id": { type: "string" } },
    async run({ args, options, project, show, ask, terminal }) {
      const [item, askId, number] = args;
      const commandId = options["command-id"] ?? randomUUID();
      if (
        !item ||
        !ID.test(item) ||
        !askId ||
        !ID.test(askId) ||
        args.length > 3 ||
        typeof commandId !== "string" ||
        !ID.test(commandId)
      )
        return { status: "usage", message: `use ${PROGRAM} answer <item> <question> [<number>] [--command-id <id>]` };
      return commands.read(project, ["GetWriterConversation", "AnswerAsk", "GetCommand"], async (scope, call) => {
        const { pipelineId, entries } = await scope.client.getWriterConversation(item, call);
        const question = entries.find((e) => e.variant === "question" && e.id === askId);
        if (question?.variant !== "question") return { status: "refused", code: "unknown_question" };
        const preview = lines(question);
        if (number === undefined && !terminal) return { status: "ok", data: question, text: preview.join("\n") };
        show(preview, { question });
        const choice = number ?? (await ask("Option number: ")).trim();
        if (!question.options.some((_, i) => choice === String(i + 1)))
          return { status: "refused", code: "unknown_option", sentence: "Choose one of the numbers shown." };
        const result = await commands.submit({
          project: scope.project,
          commandId,
          operation: "AnswerAsk",
          input: { pipelineId, askId, revision: question.revision, optionId: `o${choice}` },
          send: (client, commandId, { pipelineId, askId, revision, optionId }, request) =>
            client.answerAsk(
              pipelineId,
              {
                commandId,
                expectedRevision: revision,
                schemaId: "urn:factory:human-desk:AnswerAsk:1",
                payload: { askId, replyTo: askId, choice: { variant: "option", optionId } },
              },
              request,
            ),
        });
        return result.status === "applied" ? { ...result, note: "Recorded. This answer grants no approval." } : result;
      });
    },
  };
}
