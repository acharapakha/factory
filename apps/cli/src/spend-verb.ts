import { ApiError } from "@acharapakha/factory-contracts/sdk";
import { PROGRAM } from "@acharapakha/factory-contracts/words";
import type { Client, createCommands } from "./commands.ts";
import type { Verb } from "./index.ts";
import { itemSpendText, spendText } from "./spend-text.ts";

export type Report = Awaited<ReturnType<Client["getProjectSpend"]>>;

// Only the server can sum before rounding. Limits and warnings apply to the entire start.
function forMonth(report: Report, month: string) {
  const subtotal = ({ months }: Pick<Report, "months">) => months.find((entry) => entry.month === month)?.total;
  const undated = report.months.find((entry) => entry.month === null)?.total;
  const startsInMonth = (starts: Report["unlinked"]) =>
    starts.flatMap((start) => {
      const total = subtotal(start);
      return total ? [{ itemId: start.itemId, tryNumber: start.tryNumber, total }] : [];
    });
  return {
    projectId: report.projectId,
    priceListDate: report.priceListDate,
    month,
    total: subtotal(report) ?? null,
    ...(undated && { undated }),
    tickets: report.tickets.flatMap((ticket) => {
      const total = subtotal(ticket);
      if (!total) return [];
      const { connectorId, sourceObjectId, ticketIdentifier, starts } = ticket;
      return [{ connectorId, sourceObjectId, ticketIdentifier, total, starts: startsInMonth(starts) }];
    }),
    unlinked: startsInMonth(report.unlinked),
    // Counts all months: the report doesn't say in which month the entries left out fall.
    ...(report.omitted && { omitted: report.omitted }),
  };
}

export type MonthlyReport = ReturnType<typeof forMonth>;

export function spendVerb(commands: ReturnType<typeof createCommands>): Verb {
  return {
    name: "spend",
    summary:
      "Show estimated costs by month, ticket and start. Name an item to see runs across all starts of its ticket, or use --month YYYY-MM for one UTC month.",
    options: { month: { type: "string" } },
    async run({ args, options, project }) {
      const { month } = options;
      const [item] = args;
      if (
        args.length > 1 ||
        (month !== undefined &&
          (item !== undefined || typeof month !== "string" || !/^\d{4}-(0[1-9]|1[0-2])$/.test(month)))
      )
        return { status: "usage", message: `use ${PROGRAM} spend [<item> | --month YYYY-MM]` };
      return commands.read(project, [], async ({ client, operations }, call) => {
        if (item !== undefined) {
          const data = await client.getItemRunHistory(item, call).catch(async (error: unknown) => {
            if (!(error instanceof ApiError) || error.problem.code !== "access_denied") throw error;
            const report = await client.getItemRunSpend(item, call);
            return { ...report, runs: report.runs.map((run) => ({ ...run, conversation: null })) };
          });
          if (operations.includes("GetTicketChat")) {
            const chat = await client.getTicketChat(item, call).catch((error: unknown) => {
              if (error instanceof ApiError && error.problem.code === "access_denied") return;
              throw error;
            });
            if (chat?.turns.length)
              return {
                status: "ok",
                data: { ...data, chatUsd: chat.pricedUsd },
                text: itemSpendText(data, chat),
              };
          }
          return { status: "ok", data, text: itemSpendText(data) };
        }
        if (!operations.includes("GetProjectSpend")) return { status: "refused", code: "spend_unavailable" };
        const report = await client.getProjectSpend(call);
        const data = month === undefined ? report : forMonth(report, month);
        return { status: "ok", data, text: spendText(data) };
      });
    },
  };
}
