import { CONVERSATION_REPORTS } from "@acharapakha/factory-contracts/words";
import { chatCost } from "./ask.ts";
import type { Client } from "./commands.ts";
import type { MonthlyReport, Report } from "./spend-verb.ts";

type Start = Report["unlinked"][number];
const percent = new Intl.NumberFormat("en-US", { style: "percent", maximumSignificantDigits: 17 });

const prices = (date: string) => `Estimates in USD at Claude list prices on ${date} (subscription equivalent).`;
const countOf = (count: number, name: string, many = `${name}s`) => `${count} ${count === 1 ? name : many}`;

function tokens(count: string): string {
  if (count.includes(".")) return `${count} tokens`;
  const value = BigInt(count);
  return `${value.toLocaleString("en-US")} ${value === 1n ? "token" : "tokens"}`;
}

/** The upper bound covers only the reports that could be priced. */
function subtotal(value: Report["total"]): string {
  const {
    pricedUsd,
    atMost,
    unpricedAttempts,
    pendingAttempts,
    missingAttempts,
    legacyTurnsWithoutReports,
    receiptDatedReports,
  } = value;
  const parts: string[] = [];
  if (pricedUsd === null) parts.push("cost unavailable");
  else {
    const partial = unpricedAttempts || pendingAttempts || missingAttempts || legacyTurnsWithoutReports;
    parts.push(`${partial ? "priced subtotal " : ""}${atMost ? "at most " : ""}$${pricedUsd}`);
  }
  parts.push(value.tokens === null ? "no usage reported" : tokens(value.tokens));
  if (unpricedAttempts) parts.push(countOf(unpricedAttempts, "unpriced attempt"));
  if (pendingAttempts) parts.push(countOf(pendingAttempts, "pending report"));
  if (missingAttempts) parts.push(countOf(missingAttempts, "missing report"));
  if (legacyTurnsWithoutReports) parts.push(`${countOf(legacyTurnsWithoutReports, "older turn")} without reports`);
  if (receiptDatedReports) parts.push(`${countOf(receiptDatedReports, "report")} dated by receipt`);
  return parts.join(", ");
}

type RunReport = Awaited<ReturnType<Client["getItemRunHistory"]>>;
type Run = RunReport["runs"][number];

function elapsed({ startedAt, endedAt }: Run): string {
  if (!startedAt || !endedAt) return "not recorded";
  const ms = Date.parse(endedAt) - Date.parse(startedAt);
  if (ms < 0) return "not recorded";
  if (ms < 60_000) return `${ms / 1000}s`;
  return `${Math.floor(ms / 60_000)}m ${Math.floor((ms % 60_000) / 1000)}s`;
}

function runPrice(run: Run): string {
  const price = run.pricedUsd === null ? "" : `${run.atMost ? "≤" : ""}$${run.pricedUsd}`;
  const gap = !run.countsComplete ? "counts missing" : run.unpriced ? "unpriced" : "";
  return [price, gap].filter(Boolean).join(" + ") || "not recorded";
}

function conversationText(run: Run, prior?: Run): string {
  const { conversation } = run;
  if (!conversation) return "not recorded";
  if (conversation === "started") return "A new conversation started";
  if (conversation === "live_resumed") return "The agent continued its live conversation";
  if (conversation === "program_changed" && prior?.program && run.program && prior.program !== run.program)
    return CONVERSATION_REPORTS.provider_changed;
  return CONVERSATION_REPORTS[conversation];
}

function sameAssignment(earlier: Run, current: Run): boolean {
  if (earlier.tryNumber !== current.tryNumber || earlier.part !== current.part) return false;
  if (earlier.state !== "completed" && earlier.conversation === null) return false;
  // Only the second review assignment carries design focus; the primary assignment covers unfocused and correctness reviews.
  if (current.part === "reviewed") return (earlier.purpose === "check design") === (current.purpose === "check design");
  if (current.part === "planned") return earlier.purpose === current.purpose;
  return true;
}

export function itemSpendText(report: RunReport, chat?: Awaited<ReturnType<Client["getTicketChat"]>>): string {
  const rows = [
    [
      "Try",
      "Start (UTC)",
      "Duration",
      "Role",
      "Purpose",
      "Program",
      "Model",
      "Result",
      "New",
      "Cached",
      "Out",
      "USD",
      "Conversation",
    ],
    ...report.runs.map((run, index) => [
      run.tryNumber?.toString() ?? "—",
      run.startedAt?.slice(0, 19).replace("T", " ") ?? "not recorded",
      elapsed(run),
      run.part ?? "not recorded",
      run.purpose,
      run.program ?? "not recorded",
      run.model === null ? "not recorded" : JSON.stringify(run.model),
      run.result,
      run.newInputTokens ?? "—",
      run.cachedInputTokens ?? "—",
      run.outputTokens ?? "—",
      runPrice(run),
      conversationText(
        run,
        report.runs.slice(0, index).findLast((earlier) => sameAssignment(earlier, run)),
      ),
    ]),
  ];
  const widths = (rows[0] ?? []).map((_, column) =>
    rows.reduce((width, row) => Math.max(width, row[column]?.length ?? 0), 0),
  );
  return [
    `${countOf(report.starts, "start")} at list prices on ${report.priceListDate}`,
    ...rows.map((row) =>
      row
        .map((cell, index) => cell.padEnd(widths[index] ?? 0))
        .join(" | ")
        .trimEnd(),
    ),
    `${chat ? "Work" : "Total"}: ${subtotal(report.total)}`,
    ...(chat ? [chatCost(chat.turns)] : []),
  ].join("\n");
}

function limitAmount({ unit, amount }: NonNullable<Start["limit"]>): string {
  if (unit === "USD") return `$${amount}`;
  if (unit === "tokens") return tokens(amount);
  return `${amount} ${unit}`;
}

function startLines(label: string, start: Start | MonthlyReport["unlinked"][number]): string[] {
  const line = `${label}: ${subtotal(start.total)}`;
  if (!("limit" in start)) return [line];
  const { limit, state, crossed } = start;
  const name = !limit ? "limit" : limit.hard ? "hard limit" : "soft limit";
  const lines = [limit ? `${line}, ${name} ${limitAmount(limit)}` : `${line}. Limit unavailable.`];
  const warnings = [];
  if (state === "reached") warnings.push(`${name} reached`);
  if (crossed.length)
    warnings.push(`thresholds reached at ${crossed.map((fraction) => percent.format(fraction)).join(", ")}`);
  else if (state === "warning") warnings.push("limit warning");
  if (state === "unknown" && limit) warnings.push("usage against the limit is unknown");
  else if (!["below", "warning", "reached", "unknown"].includes(state)) warnings.push(`the factory reports "${state}"`);
  if (warnings.length) lines.push(`  Warning: ${warnings.join(", ")}.`);
  return lines;
}

export function statusCosts(report: Report, itemId: string): string[] {
  const matches = (start: Start) => start.itemId === itemId;
  const ticket = report.tickets.find(({ starts }) => starts.some(matches));
  const start = (ticket?.starts ?? report.unlinked).find(matches);
  if (!start) return ["Cost unavailable."];
  return [
    ...startLines("This start", start),
    ...(ticket
      ? [
          `Whole ticket ${ticket.ticketIdentifier}: ${subtotal(ticket.total)} across ${countOf(ticket.starts.length, "start")}.`,
        ]
      : []),
    prices(report.priceListDate),
  ];
}

export function spendText(report: Report | MonthlyReport): string {
  const period = "month" in report ? ` in ${report.month} UTC` : "";
  const lines = [
    `Project ${report.projectId}${period}: ${report.total ? subtotal(report.total) : "No usage recorded."}`,
  ];
  lines.push(prices(report.priceListDate));
  if ("months" in report) {
    for (const { month, total } of report.months)
      lines.push(`  ${month ? `${month} UTC` : "Month unknown"}: ${subtotal(total)}`);
  } else if (report.undated) lines.push(`  Month unknown (excluded from this month): ${subtotal(report.undated)}`);
  for (const ticket of report.tickets) {
    lines.push(`Ticket ${ticket.ticketIdentifier}: ${subtotal(ticket.total)}`);
    for (const start of ticket.starts) lines.push(...startLines(`  Start ${start.tryNumber} (${start.itemId})`, start));
  }
  for (const start of report.unlinked) lines.push(...startLines(`Unlinked ${start.itemId}`, start));
  if (report.omitted)
    lines.push(
      `${countOf(report.omitted, "older entry", "older entries")} not listed. The project totals include them.`,
    );
  return lines.join("\n");
}
