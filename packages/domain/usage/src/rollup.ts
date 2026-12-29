import type { ItemId } from "@acharapakha/factory-contracts";
import type { ModelPrice } from "./prices.ts";
import {
  type AttemptUsage,
  assessLimit,
  type LimitSettings,
  priceAttempt,
  sumUsage,
  type UsageTotal,
} from "./usage.ts";

interface Start {
  readonly itemId: ItemId;
  readonly workType: string | null;
  readonly ticket: {
    readonly connectorId: string;
    readonly sourceObjectId: string;
    readonly ticketIdentifier: string;
    readonly tryNumber: number;
  } | null;
  readonly settings: LimitSettings | null;
}

interface Attempt extends AttemptUsage {
  readonly itemId: ItemId;
  readonly runId: string;
  readonly turn: number;
  /** UTC instants from storage. Older reports have neither. */
  readonly decidedAt: string | null;
  readonly receivedAt: string | null;
  readonly pending: boolean;
}

/** One project snapshot with toISOString() timestamps and each ticket's starts in try number order. */
export interface SpendRows {
  readonly projectId: string;
  readonly starts: readonly Start[];
  readonly attempts: readonly Attempt[];
}

export interface SpendTotal extends UsageTotal {
  readonly reports: number;
  readonly receiptDatedReports: number;
  readonly pendingAttempts: number;
  readonly missingAttempts: number;
  readonly legacyTurnsWithoutReports: number;
}

function sum(parts: readonly SpendTotal[]): SpendTotal {
  const count = (
    field: "reports" | "receiptDatedReports" | "pendingAttempts" | "missingAttempts" | "legacyTurnsWithoutReports",
  ) => parts.reduce((total, part) => total + part[field], 0);
  return {
    ...sumUsage(parts),
    reports: count("reports"),
    receiptDatedReports: count("receiptDatedReports"),
    pendingAttempts: count("pendingAttempts"),
    missingAttempts: count("missingAttempts"),
    legacyTurnsWithoutReports: count("legacyTurnsWithoutReports"),
  };
}

interface Monthly {
  readonly month: string | null;
  readonly total: SpendTotal;
}

function summarize(parts: readonly Monthly[]) {
  const months = Array.from(
    Map.groupBy(parts, (part) => part.month),
    ([month, group]) => ({
      month,
      total: sum(group.map((part) => part.total)),
    }),
  );
  return { total: sum(months.map((part) => part.total)), months };
}

function byMonth(attempts: readonly Attempt[], models: readonly ModelPrice[]) {
  const parts: Monthly[] = [];
  const legacy = new Set<string>();
  for (const attempt of attempts) {
    const { counts, decidedAt, receivedAt, pending } = attempt;
    // Before metering we can identify a turn with a gap, but not how many calls were made.
    const gap = counts === null && !pending && decidedAt === null;
    if (gap) {
      const key = JSON.stringify([attempt.runId, attempt.turn]);
      if (legacy.has(key)) continue;
      legacy.add(key);
    }
    const usage = priceAttempt(attempt, models);
    const reported = usage.missingCounts === 0;
    parts.push({
      month: (decidedAt ?? receivedAt)?.slice(0, 7) ?? null,
      total: {
        ...usage,
        reports: reported ? 1 : 0,
        receiptDatedReports: reported && decidedAt === null && receivedAt !== null ? 1 : 0,
        pendingAttempts: pending ? 1 : 0,
        missingAttempts: !reported && !pending && !gap ? 1 : 0,
        legacyTurnsWithoutReports: gap ? 1 : 0,
      },
    });
  }
  return summarize(parts);
}

function limitFor({ settings, workType }: Start): LimitSettings | null {
  if (
    settings?.cap.variant === "off" &&
    (workType === "ticket_without_validation" || workType === "ticket_with_review")
  )
    return { ...settings, softTokenBudget: 500_000 };
  return settings;
}

/** A restart gets its own limit. Only the combined totals cross start boundaries. */
export function rollupSpend({ projectId, starts, attempts }: SpendRows, models: readonly ModelPrice[]) {
  const byItem = Map.groupBy(attempts, (attempt) => attempt.itemId);
  const seen = new Set<ItemId>();
  const items = starts.map((start) => {
    if (seen.has(start.itemId)) throw new Error("Duplicate spend start");
    seen.add(start.itemId);
    const spend = byMonth(byItem.get(start.itemId) ?? [], models);
    byItem.delete(start.itemId);
    const settings = limitFor(start);
    return {
      itemId: start.itemId,
      ticket: start.ticket,
      ...spend,
      settings,
      assessment: settings ? assessLimit(spend.total, settings) : null,
    };
  });
  if (byItem.size > 0) throw new Error("Missing spend start");
  const grouped = Map.groupBy(
    items,
    ({ ticket }) => ticket && JSON.stringify([ticket.connectorId, ticket.sourceObjectId]),
  );
  const unlinked = grouped.get(null) ?? [];
  grouped.delete(null);
  const combine = (group: typeof items) => summarize(group.flatMap((item) => item.months));
  const tickets = Array.from(grouped.values(), (group) => {
    const ticket = group.at(-1)?.ticket;
    if (!ticket) throw new Error("Missing ticket identity");
    const { connectorId, sourceObjectId, ticketIdentifier } = ticket;
    return { connectorId, sourceObjectId, ticketIdentifier, starts: group, ...combine(group) };
  });
  return { projectId, ...combine(items), tickets, unlinked };
}
