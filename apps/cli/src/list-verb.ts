import {
  commandLine,
  PROGRAM,
  reasonText,
  type TakeoverActor,
  type TrackerStatus,
  WORK_LIST_PAGE_SIZE,
} from "@acharapakha/factory-contracts/words";
import type { Client, createCommands } from "./commands.ts";
import { READ_CHANGE } from "./diff-verb.ts";
import type { Verb } from "./index.ts";
import { openApprovals } from "./open-approvals.ts";
import {
  age,
  endWord,
  listNotMoving,
  listSummary,
  takeoverBy,
  trackerLine,
  withTrackerStatus,
  workText,
} from "./status-text.ts";

type Row = Awaited<ReturnType<Client["listWork"]>>["items"][number];

const TITLE_LIMIT = 100;

/** The ticket's key and its title. The title comes from outside, so it stands quoted on one line. */
function heading({ ticket: { key, title } }: Row): string {
  if (title === undefined) return key;
  const signs = [...title];
  return `${key} ${JSON.stringify(signs.length > TITLE_LIMIT ? `${signs.slice(0, TITLE_LIMIT).join("")}...` : title)}`;
}

/** The ticket's line, and below it why it ended without a delivery, if the server says so. */
function endedLines(row: Row, end: string, observation?: TrackerStatus, actor?: TakeoverActor): string[] {
  const { itemId, status, lastTransitionAt: at } = row.status;
  const line = `${heading(row)}: ${end}${status === "taken_over" ? takeoverBy(actor) : ""}${at === undefined ? "" : ` ${age(at)} ago`}. Item: ${itemId}`;
  const { endReason } = row.reason;
  const undelivered = status === "failed" || status === "cancelled";
  const tracker = trackerLine(withTrackerStatus(row.status, observation));
  return [
    line,
    ...(undelivered && endReason !== undefined ? [`  Reason: ${reasonText(endReason)}`] : []),
    ...(tracker ? [`  ${tracker}`] : []),
  ];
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
        let openCount: number | undefined;
        let openShown = 0;
        let observations: readonly (TrackerStatus | undefined)[] = [];
        let actors: readonly (TakeoverActor | undefined)[] = [];
        const page = await scope.client.listWork(after === undefined ? {} : { cursor: after }, {
          ...call,
          onWorkListOpenCount: (shown, total) => {
            openShown = shown;
            openCount = total;
          },
          onTrackerStatuses: (rows) => {
            observations = rows;
          },
          onTakeoverActors: (rows) => {
            actors = rows;
          },
        });
        if (observations.length !== page.items.length) observations = [];
        if (actors.length !== page.items.length) actors = [];
        // Only an open ticket shows approvals, and a failed read of the inbox would lose the whole list.
        const anyOpen = page.items.some((row) => endWord(row.status) === undefined);
        const approvalsOf = anyOpen ? await openApprovals(scope, call) : () => null;
        const readable = scope.operations.includes(READ_CHANGE);
        const open: string[] = [];
        const ended: string[] = [];
        for (const [index, row] of page.items.entries()) {
          const end = endWord(row.status);
          if (end !== undefined) {
            const lines = endedLines(row, end, observations[index], actors[index]);
            // Delivery or cleanup can still keep an item open for admission after its work ends.
            if (index < openShown) open.push(lines.join("\n"));
            else ended.push(...lines);
            continue;
          }
          const { status: work, reason, progress } = row;
          // Time, tokens and a review are more questions to the server for each item, so only the status of one item has them.
          const facts = { work, reason, progress, review: {}, approvals: approvalsOf(work.itemId), usage: null };
          const text = workText({ ...facts, reports: scope.reports, readable, project, summaryOnly: true });
          open.push([heading(row), ...text.split("\n").map((line) => `  ${line}`)].join("\n"));
        }
        const openOmitted = (openCount ?? 0) - openShown;
        const openSummary =
          openOmitted > 0
            ? `${openCount} open items in total. ${openOmitted} ${openOmitted === 1 ? "is" : "are"} omitted from this page. See all open item IDs with ${commandLine(project, "admission")}.`
            : openCount !== undefined && openCount > WORK_LIST_PAGE_SIZE
              ? `${openCount} open items.`
              : undefined;
        const parts = [
          ...open,
          ...(openSummary === undefined ? [] : [openSummary]),
          ...(ended.length ? [["Ended:", ...ended.map((line) => `  ${line}`)].join("\n")] : []),
          ...(page.next === undefined ? [] : [`Older items: ${commandLine(project, "list", "--after", page.next)}`]),
        ];
        const items = page.items.map((row, index) => {
          const { status: work, reason, progress } = row;
          const openApprovals = approvalsOf(work.itemId)?.length ?? null;
          const facts = { work, reports: scope.reports, reason, progress, openApprovals };
          const clock = Date.now();
          const { now, next } = listSummary(facts, clock);
          const stalled = listNotMoving(facts, clock);
          return {
            ...row,
            status: withTrackerStatus(work, observations[index], actors[index]),
            now,
            next,
            ...(stalled && { notMoving: stalled }),
          };
        });
        // A cursor comes from an earlier ticket, so an empty page behind it doesn't mean that none was started.
        const nothing =
          after === undefined
            ? `No ticket of this project was started yet. Start one: ${commandLine(project, "start", "<ticket>")}`
            : "There are no older items.";
        return {
          status: "ok",
          data: {
            ...page,
            items,
            ...(openCount !== undefined && { openCount }),
            ...(openOmitted > 0 && { openOmitted }),
          },
          text: parts.length ? parts.join("\n\n") : nothing,
        };
      });
    },
  };
}
