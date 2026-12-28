import { commandLine, PROGRAM, reasonText } from "@acharapakha/factory-contracts/words";
import type { Client, createCommands } from "./commands.ts";
import { READ_CHANGE } from "./diff-verb.ts";
import type { Verb } from "./index.ts";
import { openApprovals } from "./open-approvals.ts";
import { age, endWord, summary, workText } from "./status-text.ts";

type Row = Awaited<ReturnType<Client["listWork"]>>["items"][number];

const TITLE_LIMIT = 100;

/** The ticket's key and its title. The title comes from outside, so it stands quoted on one line. */
function heading({ ticket: { key, title } }: Row): string {
  if (title === undefined) return key;
  const signs = [...title];
  return `${key} ${JSON.stringify(signs.length > TITLE_LIMIT ? `${signs.slice(0, TITLE_LIMIT).join("")}...` : title)}`;
}

/** The line of an ended ticket and, under one that failed or was cancelled, the stored reason. */
function endedLines(row: Row, end: string): string[] {
  const { status, itemId, lastTransitionAt: at } = row.status;
  const line = `${heading(row)}: ${end}${at === undefined ? "" : ` ${age(at)} ago`}. Item: ${itemId}`;
  const { endReason } = row.reason;
  // A delivered or closed item can have a stored code too, and its line stands alone.
  if ((status !== "failed" && status !== "cancelled") || endReason === undefined) return [line];
  return [line, `  Reason: ${reasonText(endReason)}`];
}

export function listVerb(commands: ReturnType<typeof createCommands>): Verb {
  return {
    name: "list",
    summary: "List the items of the project, open ones first and then the newest.",
    options: { after: { type: "string" } },
    async run({ args, options, project }) {
      const { after } = options;
      if (args.length || (after !== undefined && (typeof after !== "string" || !/^[A-Za-z0-9_-]{1,512}$/.test(after))))
        return { status: "usage", message: `use ${PROGRAM} list [--after <cursor>]` };
      return commands.read(project, ["ListWork"], async (scope, call) => {
        const page = await scope.client.listWork(after === undefined ? {} : { cursor: after }, call);
        // Only an open ticket shows approvals, and a failed read of the inbox would lose the whole list.
        const anyOpen = page.items.some((row) => endWord(row.status) === undefined);
        const approvalsOf = anyOpen ? await openApprovals(scope, call) : () => null;
        const readable = scope.operations.includes(READ_CHANGE);
        const open: string[] = [];
        const ended: string[] = [];
        for (const row of page.items) {
          const end = endWord(row.status);
          if (end !== undefined) {
            ended.push(...endedLines(row, end));
            continue;
          }
          const { status: work, reason, progress } = row;
          // Time, tokens and a review are more questions to the server for each item, so only the status of one item has them.
          const facts = { work, reason, progress, review: {}, approvals: approvalsOf(work.itemId), usage: null };
          const text = workText({ ...facts, readable, project, summaryOnly: true });
          open.push([heading(row), ...text.split("\n").map((line) => `  ${line}`)].join("\n"));
        }
        const parts = [
          ...open,
          ...(ended.length ? [["Ended:", ...ended.map((line) => `  ${line}`)].join("\n")] : []),
          ...(page.next === undefined ? [] : [`Older items: ${commandLine(project, "list", "--after", page.next)}`]),
        ];
        const items = page.items.map((row) => {
          const { status: work, reason, progress } = row;
          const openApprovals = approvalsOf(work.itemId)?.length ?? null;
          const { now, next } = summary({ work, reason, progress, openApprovals }, Date.now());
          return { ...row, now, next };
        });
        // A cursor comes from an earlier ticket, so an empty page behind it doesn't mean that none was started.
        const nothing =
          after === undefined
            ? `No ticket of this project was started yet. Start one: ${commandLine(project, "start", "<ticket>")}`
            : "There are no older items.";
        return { status: "ok", data: { ...page, items }, text: parts.length ? parts.join("\n\n") : nothing };
      });
    },
  };
}
