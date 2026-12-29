import type { AnswerSuggestion, ChangeSummary, ResearchReport, SuggestionList } from "@acharapakha/factory-contracts";
import { readSuggestions } from "@acharapakha/factory-domain/work";
import { type ItemTiming, type ProjectContext, type Reads, readTogether } from "@acharapakha/factory-platform-db";
import { divideTiming, OVER, type TimedItem } from "./timing.ts";

/** Present the suggestions from one verified report in the agent's order. */
export function retroSuggestions(
  report: ResearchReport,
  { resultDigest, labels }: Pick<SuggestionList["suggestions"][number], "resultDigest" | "labels">,
  answers: readonly AnswerSuggestion[],
): SuggestionList["suggestions"] {
  return (readSuggestions(report.body.findings) ?? []).map((suggestion, index) => {
    const number = index + 1;
    const choice = answers.find((answer) => answer.number === number)?.choice;
    const state =
      choice === "accept"
        ? suggestion.kind === "setting"
          ? "done"
          : "accepted"
        : choice === "decline"
          ? "declined"
          : "open";
    return {
      id: `${report.itemId}.${number}`,
      suggestion: { ...suggestion, happened: [...suggestion.happened] },
      resultDigest,
      labels,
      state,
    };
  });
}

const PAGE = 100;
const RETURNS = ["sent_back", "automatic_return", "review_return"] as const;

/** The stored facts of one try of a ticket. */
export interface RetroItem extends TimedItem {
  /** The same for every try of one ticket. */
  readonly ticket: string;
  readonly endReason: string | null;
  readonly startMs: number;
  /** Null while the try isn't over, or if its end was never stored. */
  readonly endMs: number | null;
  readonly timing: ItemTiming;
  readonly attempts: readonly { readonly counts: Awaited<ReturnType<Reads["itemAttemptUsage"]>>[number]["counts"] }[];
  readonly returns: readonly { readonly kind: (typeof RETURNS)[number] }[];
  readonly joins: number;
  /** The change that the try would ship, as last stored. */
  readonly summary: ChangeSummary | null;
}

/** A value over the tries that recorded it, and how many those are. Null if none did. */
export interface Recorded {
  readonly value: number | null;
  readonly tries: number;
}

export interface RetroNumbers {
  readonly tickets: number;
  readonly tries: number;
  readonly delivered: number;
  readonly cancelled: number;
  readonly failed: readonly { readonly reason: string | null; readonly tries: number }[];
  readonly returns: Readonly<Record<(typeof RETURNS)[number], number>>;
  readonly joins: number;
  /** The median time from a try's start to its end. */
  readonly medianMs: Recorded;
  /** The sums of the waits. */
  readonly waitingMs: { readonly owner: Recorded; readonly checks: Recorded; readonly place: Recorded };
  readonly tokens: Recorded;
  /** Of the delivered changes. */
  readonly addedLines: Recorded;
}

const endedIn = (endMs: number | null, from: number, to: number): endMs is number =>
  endMs !== null && endMs >= from && endMs < to;

const sum = (values: readonly number[]) => values.reduce((total, value) => total + value, 0);

function recorded(values: readonly (number | null | undefined)[], of: (known: number[]) => number = sum): Recorded {
  const known = values.filter((value) => typeof value === "number");
  return { value: known.length ? of(known) : null, tries: known.length };
}

function median(values: number[]): number {
  const sorted = values.toSorted((a, b) => a - b);
  const half = sorted.length >> 1;
  const high = sorted[half] as number;
  return sorted.length % 2 ? high : Math.round(((sorted[half - 1] as number) + high) / 2);
}

/** Unknown if any attempt never reported. Cache writes are part of the new input. */
function tokensOf({ attempts }: RetroItem): number | null {
  if (!attempts.length) return null;
  let total = 0;
  for (const { counts } of attempts) {
    if (!counts) return null;
    total += counts.newInputTokens + counts.cachedInputTokens + counts.outputTokens;
  }
  return total;
}

/** Counts the tries of tickets that ended from `from` up to, but not at, `to`. Times are epoch milliseconds. */
export function retroNumbers(items: readonly RetroItem[], from: number, to: number): RetroNumbers {
  const ended = items.flatMap((item) => {
    const { startMs, endMs } = item;
    if (!endedIn(endMs, from, to)) return [];
    const { totalMs, buckets } = divideTiming(item.timing, item, startMs, endMs, endMs);
    const delivered = item.status === "delivered" || item.status === "closed";
    return [{ ...item, delivered, totalMs, waits: new Map(buckets.map(({ kind, ms }) => [kind, ms])) }];
  });
  const waited = (kind: "approval" | "ci" | "slot") => recorded(ended.map(({ waits }) => waits.get(kind)));
  const failed = Map.groupBy(
    ended.filter(({ status }) => status === "failed"),
    ({ endReason }) => endReason,
  );
  const returns = ended.flatMap((item) => item.returns);
  const [sentBack, automatic, review] = RETURNS.map((kind) => returns.filter((one) => one.kind === kind).length);
  return {
    tickets: new Set(ended.map(({ ticket }) => ticket)).size,
    tries: ended.length,
    delivered: ended.filter(({ delivered }) => delivered).length,
    cancelled: ended.filter(({ status }) => status === "cancelled").length,
    failed: [...failed].map(([reason, tries]) => ({ reason, tries: tries.length })),
    returns: { sent_back: sentBack ?? 0, automatic_return: automatic ?? 0, review_return: review ?? 0 },
    joins: sum(ended.map(({ joins }) => joins)),
    medianMs: recorded(
      ended.map(({ totalMs }) => totalMs),
      median,
    ),
    waitingMs: { owner: waited("approval"), checks: waited("ci"), place: waited("slot") },
    tokens: recorded(ended.map(tokensOf)),
    addedLines: recorded(
      ended.map(({ delivered, summary }) =>
        delivered && summary && !summary.truncated ? sum(summary.files.map(({ additions }) => additions)) : null,
      ),
    ),
  };
}

interface JoinBody {
  readonly request?: { readonly traversalId?: string; readonly number?: number };
  readonly result?: { readonly variant?: string; readonly headRevision?: string };
  readonly writerTraversalId?: string;
}

type ShipReads = Pick<Reads, "traversalRuns" | "stageFinal" | "delegation" | "changeSummary">;

/** The commit that a pass without a stored final one ships: that of its one writer that wasn't replaced. */
async function soleHead(read: ShipReads, runs: Awaited<ReturnType<Reads["traversalRuns"]>>) {
  const heads: string[] = [];
  for (const { runId, phase, headRevision } of runs)
    if (phase === "completed" && headRevision !== null && !(await read.delegation(runId))?.replaced)
      heads.push(headRevision);
  return heads.length === 1 ? heads[0] : undefined;
}

/**
 * The summary of what the try would ship, chosen as shipping chooses it. A joined commit is no run's, so the last join
 * counts first. A join of a pass that the route no longer has was of an earlier change. Without a join, the last writing
 * pass that had a run counts.
 */
export async function shippedSummary(
  read: ShipReads,
  itemId: string,
  route: readonly { readonly traversalId: string; readonly stageId: string }[],
  joins: readonly JoinBody[],
) {
  const passes = new Set<string | undefined>(route.map(({ traversalId }) => traversalId));
  const [last] = joins
    .filter((one) => passes.has(one.writerTraversalId) || passes.has(one.request?.traversalId))
    .toSorted((a, b) => (b.request?.number ?? 0) - (a.request?.number ?? 0));
  const joinedHead = last?.result?.headRevision;
  if (joinedHead) return read.changeSummary(itemId, joinedHead);
  for (const { traversalId, stageId } of route.toReversed()) {
    if (stageId === "review" || stageId === "ship") continue;
    const runs = await read.traversalRuns(itemId, traversalId);
    if (!runs.length) continue;
    const head = (await read.stageFinal(itemId, traversalId))?.headRevision ?? (await soleHead(read, runs));
    return head ? read.changeSummary(itemId, head) : null;
  }
  return null;
}

/**
 * The numbers of the period, from one snapshot. It answers any login that opened the project, since it gives only
 * counts and reason codes.
 */
export function readRetroNumbers(context: ProjectContext, from: number, to: number): Promise<RetroNumbers> {
  return readTogether(context, async (read) => {
    const items: RetroItem[] = [];
    // A ticket can end long after it started, so every start is looked at.
    let after: string | null = null;
    do {
      const page: Awaited<ReturnType<Reads["startedWork"]>> = await read.startedWork(after, PAGE);
      for (const { itemId, work } of page) {
        const { item, intake, movedAt } = work;
        if (!item || !intake) continue;
        // An item is closed some time after its delivery, and its time ends with the delivery.
        const end = item.status === "closed" ? await read.deliveredAt(itemId) : movedAt;
        const endMs = end?.getTime() ?? null;
        if (!OVER.includes(item.status) || !endedIn(endMs, from, to)) continue;
        const { connectorInstanceId, sourceObjectId } = intake.record.sourceObject;
        const joins = ((await read.shipRecords("joined", itemId)) as JoinBody[]).filter(
          ({ result }) => result?.variant === "joined",
        );
        items.push({
          projectId: context.projectId,
          itemId,
          status: item.status,
          stageId: item.route.at(-1)?.stageId,
          ticket: JSON.stringify([connectorInstanceId, sourceObjectId]),
          endReason: item.endReason,
          startMs: Date.parse(intake.record.sourceEvent.observedAt),
          endMs,
          timing: await read.itemTiming(itemId),
          attempts: await read.itemAttemptUsage(itemId),
          returns: await read.returns(itemId),
          joins: joins.length,
          summary: await shippedSummary(read, itemId, item.route, joins),
        });
      }
      after = page.length === PAGE ? (page.at(-1)?.itemId ?? null) : null;
    } while (after !== null);
    return retroNumbers(items, from, to);
  });
}
