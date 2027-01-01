import type {
  ItemId,
  ItemRunHistory,
  ProjectSpend,
  ReviewAnswer,
  RunId,
  SpendStart,
  SpendSubtotal,
} from "@acharapakha/factory-contracts";
import {
  formatUsd,
  type LimitSettings,
  type ModelPrice,
  priceAttempt,
  rollupSpend,
  type SpendTotal,
  sumUsage,
} from "@acharapakha/factory-domain/usage";
import { type ProjectContext, type Reads, readsAsOwner, readTogether } from "@acharapakha/factory-platform-db";

const LIST_LIMIT = 500;
type Rollup = ReturnType<typeof rollupSpend>;
type Prices = { readonly models: readonly ModelPrice[]; readonly checkedOn: string };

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
  { models, checkedOn }: Prices,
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

type Run = NonNullable<Awaited<ReturnType<Reads["itemRunSpendRows"]>>>["runs"][number];
type Verdict = ReviewAnswer["answer"];
const unknown = "not recorded";

function purpose(run: Run, history: { tryNumber: number | null; writers: number; reviews: number; objected: boolean }) {
  switch (run.part) {
    case "wrote": {
      const first = history.writers++ === 0;
      const repair = history.objected || run.objection;
      history.objected = false;
      if (run.task === "closing") return "combine the parts";
      if (run.task === "alone") return "finish alone";
      if (repair) return "repair after review";
      if (!first || history.tryNumber === null) return unknown;
      return history.tryNumber === 1 ? "first version" : "after a restart";
    }
    case "reviewed":
      if (run.task === "correctness" || run.task === "design") return `check ${run.task}`;
      history.reviews++;
      return ["first review", "second review", "third review"][history.reviews - 1] ?? `review ${history.reviews}`;
    case "helped":
      return "delegated part";
    case "planned":
      if (run.task === "brief") return "prepare brief";
      if (run.task === "report") return "prepare report";
      if (run.task === "test") return "reproduce bug";
      if (run.task === "triage") return "assess bug";
  }
  return unknown;
}

function result(run: Run, verdict: Verdict | undefined, noAttempts: boolean) {
  if (noAttempts && ["failed", "cancelled", "superseded", "stopped"].includes(run.state)) return "never started";
  if (run.state === "stopped" || run.interrupt === "stop") return "cut off by a stop";
  if (run.state === "cancelled") return "cancelled";
  if (run.state === "superseded") return "replaced";
  if (run.state === "failed") {
    if (run.reason === "recovery_exhausted") return "recovery failed";
    if (run.reason === "provision_failed") return "setup failed";
    if (run.reason === "auth_isolation_unsupported") return "isolation unavailable";
    return "failed";
  }
  if (run.state === "completed") {
    if (verdict) return verdict === "approve" ? "passed" : "objected";
    if (run.part === "reviewed") return unknown;
    if (run.part === "wrote" && run.changed) return "change ready";
    return "completed";
  }
  return unknown;
}

/** Split the ticket's existing estimate by run, including runs with no model usage. */
export async function itemRunSpend(
  context: ProjectContext,
  itemId: ItemId,
  { models, checkedOn }: Prices,
): Promise<ItemRunHistory | undefined> {
  if (!readsAsOwner(context)) return undefined;
  return readTogether(context, async (read) => {
    const rows = await read.itemRunSpendRows(itemId);
    if (!rows) return undefined;
    const { starts, runs, attempts } = rows;
    const { projectId } = context;
    const { total } = rollupSpend({ projectId, starts, attempts }, models);
    const histories = new Map(
      starts.map(({ itemId, ticket }) => [
        itemId,
        { tryNumber: ticket?.tryNumber ?? null, writers: 0, reviews: 0, objected: false },
      ]),
    );
    const verdicts = new Map<RunId, Verdict>();
    for (const id of new Set(runs.filter((run) => run.part === "reviewed").map((run) => run.itemId))) {
      for (const { runId, answer } of await read.reviews(id)) verdicts.set(runId, answer.answer);
    }
    const byRun = Map.groupBy(attempts, ({ runId }) => runId);
    return {
      projectId,
      itemId,
      priceListDate: checkedOn,
      starts: starts.length,
      total: subtotal(total),
      runs: runs.map((run) => {
        const history = histories.get(run.itemId);
        if (!history) throw new Error("Run without a spend start");
        const verdict = verdicts.get(run.runId);
        if (verdict === "ask_owner") history.objected = true;
        const { runId, program, model, part, startedAt, endedAt, state, reason } = run;
        const parts = (byRun.get(run.runId) ?? []).map((attempt) => ({
          counts: attempt.counts,
          usage: priceAttempt(attempt, models),
        }));
        const usage = sumUsage(parts.map(({ usage }) => usage));
        const counted = parts.filter(({ counts, usage }) => counts && !usage.missingCounts);
        const countsComplete = usage.missingCounts === 0;
        const sum = (field: "newInputTokens" | "cachedInputTokens" | "outputTokens") =>
          countsComplete || counted.length
            ? String(counted.reduce((n, { counts }) => n + BigInt(counts?.[field] ?? 0), 0n))
            : null;
        return {
          runId,
          program,
          model,
          part,
          startedAt,
          endedAt,
          state,
          reason,
          conversation: run.conversation,
          tryNumber: history.tryNumber,
          purpose: purpose(run, history),
          result: result(run, verdict, parts.length === 0),
          newInputTokens: sum("newInputTokens"),
          cachedInputTokens: sum("cachedInputTokens"),
          outputTokens: sum("outputTokens"),
          pricedUsd: parts.length > usage.unpricedAttempts || parts.length === 0 ? formatUsd(usage.pricedUsd) : null,
          atMost: usage.atMost,
          countsComplete,
          unpriced: countsComplete && usage.unpricedAttempts > 0,
        };
      }),
    };
  });
}
