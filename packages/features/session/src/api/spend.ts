import type { ProjectSpend, SpendStart, SpendSubtotal } from "@acharapakha/factory-contracts";
import {
  formatUsd,
  type LimitSettings,
  type ModelPrice,
  rollupSpend,
  type SpendTotal,
} from "@acharapakha/factory-domain/usage";
import { type ProjectContext, readsAsOwner, readTogether } from "@acharapakha/factory-platform-db";

const LIST_LIMIT = 500;
type Rollup = ReturnType<typeof rollupSpend>;

function subtotal(usage: SpendTotal): SpendSubtotal {
  const {
    tokens,
    pricedUsd,
    atMost,
    reports,
    receiptDatedReports,
    pendingAttempts,
    missingAttempts,
    legacyTurnsWithoutReports,
  } = usage;
  // Pricing includes missing counts among unpriced attempts. On the wire each gap has just one category.
  const unpricedAttempts = usage.unpricedAttempts - usage.missingCounts;
  return {
    tokens: reports ? String(tokens) : null,
    pricedUsd: reports > unpricedAttempts ? formatUsd(pricedUsd) : null,
    atMost,
    reports,
    unpricedAttempts,
    receiptDatedReports,
    pendingAttempts,
    missingAttempts,
    legacyTurnsWithoutReports,
  };
}

function totals({ total, months }: Pick<Rollup, "total" | "months">) {
  return { total: subtotal(total), months: months.map(({ month, total }) => ({ month, total: subtotal(total) })) };
}

function limitOf(settings: LimitSettings | null): SpendStart["limit"] {
  if (!settings) return null;
  const { cap, softTokenBudget } = settings;
  if (cap.variant === "money") {
    const { currency, amount } = cap.limit;
    if (currency !== "USD" || amount.startsWith("-") || !/[1-9]/.test(amount)) return null;
    return { unit: "USD", amount, hard: true };
  }
  const tokens = cap.variant === "tokens" ? cap.limit : softTokenBudget;
  return tokens ? { unit: "tokens", amount: String(tokens), hard: cap.variant === "tokens" } : null;
}

function start(item: Rollup["unlinked"][number]): SpendStart {
  return {
    itemId: item.itemId,
    tryNumber: item.ticket?.tryNumber ?? null,
    ...totals(item),
    limit: limitOf(item.settings),
    state: item.assessment?.state ?? "unknown",
    crossed: [...(item.assessment?.crossed ?? [])],
  };
}

/** The owner's estimate from one snapshot. Round each subtotal only after grouping. */
export async function projectSpend(
  context: ProjectContext,
  { models, checkedOn }: { readonly models: readonly ModelPrice[]; readonly checkedOn: string },
): Promise<ProjectSpend | undefined> {
  if (!readsAsOwner(context)) return undefined;
  const report = rollupSpend(await readTogether(context, (read) => read.projectSpendRows()), models);
  const tickets = report.tickets.slice(0, LIST_LIMIT);
  const unlinked = report.unlinked.slice(0, LIST_LIMIT);
  const omitted = report.tickets.length - tickets.length + (report.unlinked.length - unlinked.length);
  return {
    projectId: context.projectId,
    priceListDate: checkedOn,
    ...totals(report),
    ...(omitted ? { omitted } : {}),
    tickets: tickets.map((ticket) => ({
      connectorId: ticket.connectorId,
      sourceObjectId: ticket.sourceObjectId,
      ticketIdentifier: ticket.ticketIdentifier,
      ...totals(ticket),
      starts: ticket.starts.map(start),
    })),
    unlinked: unlinked.map(start),
  };
}
