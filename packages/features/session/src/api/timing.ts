import type { WorkTiming } from "@acharapakha/factory-contracts";
import {
  type ItemTiming,
  type ProjectContext,
  readsAsOwner,
  readTogether,
  START_NOT_DELIVERED,
  type TimedTurn,
} from "@acharapakha/factory-platform-db";

type Bucket = WorkTiming["buckets"][number];
type Kind = "slot" | "approval" | "preparation" | "model" | "tool" | "ci";

/** The order of the buckets in an answer. `other` follows them. */
const KINDS: readonly Kind[] = ["slot", "approval", "preparation", "model", "tool", "ci"];
/** The stored intervals that have a bucket. The time of every other kind stays in `other`. */
const INTERVALS = new Map<string, Kind>([
  ["slot", "slot"],
  ["preparation", "preparation"],
  ["approval", "approval"],
  ["ci_pending", "ci"],
]);
/** The states of an item in which it is over. */
export const OVER: readonly string[] = ["delivered", "failed", "closed", "cancelled", "taken_over"];

/** What the item's own record says about it, apart from its times. */
export interface TimedItem {
  readonly projectId: WorkTiming["projectId"];
  readonly itemId: WorkTiming["itemId"];
  readonly status: WorkTiming["status"];
  /** The item's present or last stage. */
  readonly stageId?: string | undefined;
}

type Turn = Pick<TimedTurn, "runId" | "generation" | "attemptId" | "logicalTurnSeq">;
type Identity = { readonly [Part in keyof Turn]: Turn[Part] | null };
const turnKey = ({ runId, generation, attemptId, logicalTurnSeq }: Identity) =>
  JSON.stringify([runId, generation, attemptId, logicalTurnSeq]);

type Span = readonly [from: number, to: number];

/** Gives the span to the parts of it that are still free, and says how long those are. */
function claim(taken: Span[], [from, to]: Span): number {
  let free = to - from;
  let [low, high] = [from, to];
  for (let at = taken.length - 1; at >= 0; at--) {
    const [start, end] = taken[at] as Span;
    if (end < from || start > to) continue;
    free -= Math.max(0, Math.min(end, to) - Math.max(start, from));
    [low, high] = [Math.min(low, start), Math.max(high, end)];
    taken.splice(at, 1);
  }
  taken.push([low, high]);
  return free;
}

/**
 * Divides an item's time among the stored rows. Times are milliseconds since the epoch. `end` counts only for an item
 * that is over, and is null if it was never stored.
 */
export function divideTiming(
  rows: ItemTiming,
  item: TimedItem,
  start: number,
  end: number | null,
  now: number,
): WorkTiming {
  const over = OVER.includes(item.status);
  const known = over ? end : null;
  const until = Math.max(start, known ?? now);
  const gaps = new Set<WorkTiming["gaps"][number]>(over ? [] : ["incomplete"]);
  if ((known ?? now) < start) gaps.add("clock");

  /** The part of a row within the item's time, or undefined if the row lies outside it. */
  const cut = ({ startMs, endMs }: { startMs: number; endMs: number }): Span | undefined => {
    if (startMs < start || endMs > until) gaps.add("clock");
    const [from, to] = [Math.max(startMs, start), Math.min(endMs, until)];
    return from < to || (startMs === endMs && from === to) ? [from, to] : undefined;
  };

  const measured = new Map<Kind, number>();
  const add = (kind: Kind, ms: number) => measured.set(kind, (measured.get(kind) ?? 0) + ms);
  const taken: Span[] = [];
  let toolCalls = 0;
  // Turns go first, then preparations, then waits: each millisecond counts for the first row that claims it.
  for (const turn of [...rows.turns].sort((a, b) => a.startMs - b.startMs)) {
    const span = cut(turn);
    if (turn.incomplete) gaps.add("incomplete");
    else if (span) {
      const ms = claim(taken, span);
      const tool = Math.min(turn.toolMs, ms);
      add("model", ms - tool);
      add("tool", tool);
      toolCalls += turn.callCount;
    }
  }

  const sampled = new Set(rows.turns.map(turnKey));
  const waitsLast = [...rows.intervals].sort(
    (a, b) => Number(a.kind !== "preparation") - Number(b.kind !== "preparation") || a.startMs - b.startMs,
  );
  for (const row of waitsLast) {
    const span = cut(row);
    if (row.incomplete) gaps.add("incomplete");
    // A run's turn lies around the turn's own sample, so it only shows that there was a turn.
    if (row.kind === "run_turn" && !sampled.has(turnKey(row))) gaps.add("missing_sample");
    const kind = INTERVALS.get(row.kind);
    if (kind && span && !row.incomplete) add(kind, claim(taken, span));
  }
  // The wait for the owner isn't recorded yet.
  if (item.stageId === "ship" && !rows.intervals.some(({ kind }) => kind === "approval")) gaps.add("missing_sample");

  const totalMs = over && known === null ? null : until - start;
  const buckets: Bucket[] = KINDS.flatMap((kind) => {
    const ms = measured.get(kind);
    return ms === undefined ? [] : [{ kind, ms }];
  });
  const attributed = buckets.reduce((sum, { ms }) => sum + (ms ?? 0), 0);
  buckets.push({ kind: "other", ms: totalMs === null ? null : totalMs - attributed });
  return {
    projectId: item.projectId,
    itemId: item.itemId,
    startedAt: new Date(start).toISOString(),
    endedAt: known === null ? null : new Date(known).toISOString(),
    status: item.status,
    totalMs,
    buckets,
    toolCalls,
    coverage: !measured.size ? "none" : gaps.size || totalMs === null ? "partial" : "complete",
    gaps: [...gaps],
  };
}

/** How the owner's item spent its time, from one snapshot. */
export async function workTiming(context: ProjectContext, itemId: string): Promise<WorkTiming | undefined> {
  if (!readsAsOwner(context)) return undefined;
  const stored = await readTogether(context, async (read) => {
    const work = await read.work(itemId);
    if (!work?.intake) return undefined;
    // An item is closed some time after its delivery, and its time ends with the delivery.
    const endedAt = work.item?.status === "closed" ? await read.deliveredAt(itemId) : (work.movedAt ?? null);
    return { item: work.item, endedAt, intake: work.intake, rows: await read.itemTiming(itemId) };
  });
  if (!stored) return undefined;
  const { item, endedAt, intake, rows } = stored;
  // Only old dead starts count as undelivered. A pending start is still received.
  const refused =
    intake.record.disposition === "dismissed" ? intake.record.rejectionRef : intake.undelivered && START_NOT_DELIVERED;
  const status = item?.takenOverAt
    ? "taken_over"
    : (item?.status ?? (refused === "environment_refused" ? "cancelled" : refused ? "failed" : "received"));
  return divideTiming(
    rows,
    {
      projectId: context.projectId,
      itemId: itemId as WorkTiming["itemId"],
      status,
      stageId: item?.route.at(-1)?.stageId,
    },
    Date.parse(intake.record.sourceEvent.observedAt),
    item && OVER.includes(status) ? (endedAt?.getTime() ?? null) : null,
    Date.now(),
  );
}
