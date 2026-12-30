import { randomUUID } from "node:crypto";
import { setTimeout as pause } from "node:timers/promises";
import { PROGRAM, quoted } from "@acharapakha/factory-contracts/words";
import type { Client, createCommands } from "./commands.ts";
import type { Verb } from "./index.ts";
import { itemOfTicket } from "./ticket-item.ts";

type Chat = Awaited<ReturnType<Client["getTicketChat"]>>;
export function chatCost(turns: Chat["turns"]) {
  const usage = turns.flatMap((t) => t.usage);
  const cost = usage.reduce((sum, u) => sum + (u.pricedUsd ?? 0), 0);
  const tokens = usage.reduce((sum, u) => sum + (u.input ?? 0) + (u.output ?? 0), 0);
  const missing = usage.some((u) => u.input === null || u.output === null);
  const price =
    usage.length && usage.every((u) => u.pricedUsd !== null)
      ? `${usage.some((u) => u.atMost) ? "at most " : ""}$${cost.toFixed(6)}`
      : "price unknown";
  return `Chat: ${usage.length && !missing ? `${tokens} tokens` : "tokens unknown"}, ${price}`;
}

export function askVerb(connect: (signal: AbortSignal) => ReturnType<typeof createCommands>): Verb {
  return {
    name: "ask",
    summary: "Ask a question about a ticket.",
    options: { "command-id": { type: "string" } },
    async run({ args, options, project }) {
      const [ticket, text] = args;
      const commandId = options["command-id"] ?? randomUUID();
      if (!ticket || !text?.trim() || args.length !== 2 || typeof commandId !== "string")
        return { status: "usage", message: `use ${PROGRAM} ask <ticket> "<question>" [--command-id <id>]` };
      const commands = connect(AbortSignal.timeout(30000));
      const clock = commands.clock ?? { now: () => performance.now(), pause };
      const end = clock.now() + 30000;
      return commands.read(project, ["ListWork", "AskTicket", "GetTicketChat"], async (scope, call) => {
        const { client } = scope;
        const id = await itemOfTicket(client, ticket, call);
        if (!id)
          return { status: "refused", code: "ticket_not_found", sentence: "No work has started for this ticket." };
        const result = await commands.submit({
          operation: "AskTicket",
          project: scope.project,
          commandId,
          input: { id, text },
          send: (api, commandId, input, request) =>
            api.askTicket(
              input.id,
              { commandId, schemaId: "urn:factory:human-desk:AskTicket:1", payload: { text: input.text } },
              request,
            ),
        });
        if (result.status === "declined" && result.reason === "already_answering")
          return { status: "refused", code: result.reason, sentence: "A question is already being answered." };
        if (result.status !== "applied") return result;
        while (clock.now() < end) {
          const chat = await client.getTicketChat(id, { ...call, timeoutMs: Math.ceil(end - clock.now()) });
          const turn = chat.turns.find((t) => t.id === result.result.id);
          if (turn?.failure) return { status: "refused", code: "question_failed", sentence: turn.failure };
          if (turn?.answer) {
            const labels = [...new Set(turn.sources.map((s) => s.label))];
            return {
              status: "ok",
              data: turn,
              text: [
                quoted(turn.answer),
                ...(labels.length ? [`Based on: ${labels.join(", ")}`] : []),
                chatCost([turn]),
              ].join("\n"),
            };
          }
          await clock.pause(Math.min(350, end - clock.now()));
        }
        return { status: "refused", code: "question_timeout", sentence: "The agent did not answer within 30 seconds." };
      });
    },
  };
}
