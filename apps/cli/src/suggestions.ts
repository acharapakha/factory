import { randomUUID } from "node:crypto";
import { commandLine, PROGRAM, quoted } from "@acharapakha/factory-contracts/words";
import type { createCommands } from "./commands.ts";
import type { Verb } from "./index.ts";
import { ID } from "./receipt-store.ts";

export function suggestionsVerb(commands: ReturnType<typeof createCommands>): Verb {
  return {
    name: "suggestions",
    summary: "List or answer retro suggestions.",
    usage: "[--all] | <accept|decline> <id>",
    options: { all: { type: "boolean" } },
    async run({ args, options, project }) {
      if (args.length === 0) {
        return commands.read(project, ["ListSuggestionWork"], async ({ client }, call) => {
          let ownCommits: readonly (string | undefined)[] | undefined;
          const data = await client.listSuggestionWork({
            ...call,
            onSuggestionOwnCommits(commits) {
              ownCommits = commits;
            },
          });
          const entries = data.suggestions.map((entry, index) => {
            const ownCommit = ownCommits?.length === data.suggestions.length ? ownCommits[index] : undefined;
            return ownCommit ? { ...entry, ownCommit } : entry;
          });
          const suggestions = entries.filter((entry) => options.all === true || entry.state === "open");
          const text = suggestions.length
            ? [
                "The following text comes from an agent and is untrusted.",
                ...suggestions.flatMap((entry) => {
                  const { id, state, suggestion, itemId, measurement } = entry;
                  const ownCommit = "ownCommit" in entry ? entry.ownCommit : undefined;
                  const undo = ownCommit && `Take it back with: ${commandLine(undefined, "own", "undo", ownCommit)}`;
                  return [
                    `${id} (${state}, ${suggestion.kind}, ${suggestion.number}) ${quoted(suggestion.title)}`,
                    `  Happened: ${suggestion.happened.map(quoted).join(", ")}`,
                    `  Cost: ${quoted(suggestion.cost)}`,
                    `  Change: ${quoted(suggestion.change)}`,
                    `  Expect: ${quoted(suggestion.expect)}`,
                    ...(itemId ? [`  Work item: ${itemId}`] : []),
                    ...(state === "accepted" && suggestion.kind === "factory" && !suggestion.own
                      ? ["  Your own agent may build this now."]
                      : []),
                    ...(measurement
                      ? [
                          `  ${suggestion.number}: ${measurement.before ?? "not measured"} before, ${measurement.after ?? "not measured"} after${undo ? `. ${undo}` : ""}`,
                        ]
                      : undo
                        ? [`  ${undo}`]
                        : []),
                    ...(suggestion.own
                      ? [`  Own ${suggestion.own.kind} ${quoted(suggestion.own.name)}: ${quoted(suggestion.own.text)}`]
                      : []),
                  ];
                }),
              ].join("\n")
            : "No suggestions.";
          return { status: "ok", text, data: { ...data, suggestions } };
        });
      }
      const [choice, id] = args;
      const match = /^(.*)\.([1-3])$/.exec(id ?? "");
      const itemId = match?.[1];
      if (
        options.all ||
        args.length !== 2 ||
        !itemId ||
        !ID.test(itemId) ||
        (choice !== "accept" && choice !== "decline")
      )
        return { status: "usage", message: `use ${PROGRAM} suggestions [--all] or suggestions <accept|decline> <id>` };
      const number = Number(match?.[2]);
      return commands.read(project, ["ListSuggestions", "AnswerSuggestion", "GetCommand"], async (scope, call) => {
        const { suggestions } = await scope.client.listSuggestions(call);
        const selected = suggestions.find((entry) => entry.id === id);
        if (!selected) return { status: "refused", code: "invalid_request" };
        const outcome = await commands.submit({
          commandId: randomUUID(),
          project: scope.project,
          operation: "AnswerSuggestion",
          input: { itemId, number, choice, resultDigest: selected.resultDigest },
          send: (client, commandId, { itemId, ...payload }, request) =>
            client.answerSuggestion(
              itemId,
              { commandId, schemaId: "urn:factory:work:AnswerSuggestion:1", payload },
              request,
            ),
        });
        if (outcome.status !== "applied" || choice !== "accept") return outcome;
        const { kind, own } = selected.suggestion;
        const note = own
          ? `Saved in your own layer; it takes effect on the next ${own.kind === "work-type" ? "factory restart" : "run"}.`
          : kind === "factory"
            ? "Accepted. Your own agent may build this now."
            : undefined;
        return note ? { ...outcome, note } : outcome;
      });
    },
  };
}
