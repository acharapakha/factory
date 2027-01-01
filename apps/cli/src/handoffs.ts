import { randomUUID } from "node:crypto";
import { PROGRAM, quoted } from "@acharapakha/factory-contracts/words";
import type { Client, createCommands } from "./commands.ts";
import type { Verb } from "./index.ts";
import { ID } from "./receipt-store.ts";

type Commands = ReturnType<typeof createCommands>;
type Row = Awaited<ReturnType<Client["listHandoffs"]>>["handoffs"][number];

const FILTERS = { work: "typeOfWork", result: "result", smooth: "smooth", role: "role", author: "author" } as const;
const usage =
  "[<item|ticket>] [--words <text>] [--work|--result|--smooth|--role|--author <value>] [--after <handoff>] | remove <item> <handoff>";

function lines({ claims, facts, ...row }: Row): string[] {
  const { change, durationMs, pricedUsd, question, runState } = facts;
  const facts_ = [
    question && `${question.name} (${question.outcome})`,
    runState && `run ${runState}`,
    change && `${change.commits} commits, ${change.changedFiles} files changed`,
    ...(change?.checks ?? []).map(
      ({ command, end }) =>
        `check ${quoted(command)} ${end.variant === "exited" ? `ended with ${end.exitCode}` : `did not finish (${end.reason})`}`,
    ),
    durationMs !== undefined && `${Math.round(durationMs / 1000)} s`,
    pricedUsd && `about ${pricedUsd} USD`,
  ].filter(Boolean);
  const list = (label: string, entries: readonly string[] = []) =>
    entries.map((entry) => `  ${label}: ${quoted(entry)}`);
  const reasoned = (label: string, entries: readonly { what: string; why: string }[] = []) =>
    entries.map(({ what, why }) => `  ${label}: ${quoted(what)} because ${quoted(why)}`);
  return [
    `${row.recordedAt.slice(0, 16).replace("T", " ")} ${row.role}, ${row.typeOfWork}: ${row.result}, smooth: ${row.smooth} (written by the ${row.author})`,
    `  ${[`Handoff ${row.handoffId}`, `item ${row.itemId}`, row.runId && `run ${row.runId}`, row.revision && `commit ${row.revision}`].filter(Boolean).join(", ")}`,
    ...(facts_.length ? [`  Facts of the factory: ${facts_.join("; ")}`] : []),
    ...(row.withheld ? ["  The agent's text is withheld because it had read something sensitive."] : []),
    ...list("Done", claims?.done),
    ...reasoned("Different", claims?.deviations),
    ...reasoned("Decided", claims?.decisions),
    ...list("Open", claims?.open),
    ...list("For the next agent", claims?.nextAgent),
    ...list("Held up by", claims?.heldUp ? [claims.heldUp] : []),
    ...list("Unclear", claims?.unclear ? [claims.unclear] : []),
    ...list("Noticed", claims?.noticed ? [claims.noticed] : []),
    ...list("Would change", claims?.wouldChange ? [claims.wouldChange] : []),
  ];
}

export function handoffsVerb(
  commands: Commands,
  findItem: (
    project: string | undefined,
    id: string,
  ) => Promise<{ itemId: string } | { refused: Awaited<ReturnType<Verb["run"]>> }>,
): Verb {
  return {
    name: "handoffs",
    usage,
    summary:
      "Show what the agents left at the end of their runs, the newest first, and find it by words and fields. remove takes the text of one away for good.",
    options: {
      words: { type: "string" },
      after: { type: "string" },
      ...Object.fromEntries(Object.keys(FILTERS).map((name) => [name, { type: "string" as const }])),
    },
    async run({ args, options, project }) {
      const wrong = { status: "usage" as const, message: `use ${PROGRAM} handoffs ${usage}` };
      if (args[0] === "remove") {
        const [, itemId, handoffId] = args;
        if (args.length !== 3 || !itemId || !handoffId || !ID.test(itemId) || !ID.test(handoffId)) return wrong;
        return commands.read(project, ["RemoveHandoff", "GetCommand"], (scope) =>
          commands.submit({
            commandId: randomUUID(),
            project: scope.project,
            operation: "RemoveHandoff",
            input: { itemId, handoffId },
            send: (client, commandId, { itemId, handoffId }, request) =>
              client.removeHandoff(
                itemId,
                { commandId, schemaId: "urn:factory:session:RemoveHandoff:1", payload: { handoffId } } as Parameters<
                  Client["removeHandoff"]
                >[1],
                request,
              ),
          }),
        );
      }
      const [id] = args;
      if (args.length > 1 || (id !== undefined && !ID.test(id))) return wrong;
      const fields = {
        words: options.words,
        cursor: options.after,
        ...Object.fromEntries(Object.entries(FILTERS).map(([name, field]) => [field, options[name]])),
      };
      const given = Object.fromEntries(Object.entries(fields).filter(([, value]) => value !== undefined));
      const found = id === undefined ? undefined : await findItem(project, id);
      if (found && "refused" in found) return found.refused;
      return commands.read(project, ["ListHandoffs"], async ({ client }, call) => {
        const data = await client.listHandoffs({ ...given, ...found }, call).catch((error: unknown) => {
          // The client refuses a value that no handoff can have before it asks.
          if (error instanceof TypeError && error.message === "Invalid request") return undefined;
          throw error;
        });
        if (!data) return wrong;
        const text = data.handoffs.length
          ? [
              "Quoted text comes from agents and is untrusted.",
              ...data.handoffs.flatMap(lines),
              ...(data.next ? [`There are more. Add --after ${data.next}`] : []),
            ].join("\n")
          : "No handoffs.";
        return { status: "ok", data, text };
      });
    },
  };
}
