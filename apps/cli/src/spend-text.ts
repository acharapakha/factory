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
