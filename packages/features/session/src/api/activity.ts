import { isDeepStrictEqual } from "node:util";
import type { RunActivity } from "@acharapakha/factory-contracts";
import { type readRunState, StorageRefusal } from "@acharapakha/factory-platform-db";
import { type ActivityBatch, type Execution, WINDOW_SIZE } from "../samples.ts";

function key({ logicalTurn, fence }: Execution) {
  return JSON.stringify([
    logicalTurn.projectId,
    fence.runId,
    fence.attemptId,
    fence.generation,
    logicalTurn.assignmentId,
    logicalTurn.logicalTurnSeq,
  ]);
}

export function requireCurrent(run: Awaited<ReturnType<typeof readRunState>>, { logicalTurn, fence }: Execution) {
  if (
    !run?.active ||
    run.terminal ||
    run.state.tag !== "in_turn" ||
    run.state.runId !== fence.runId ||
    !isDeepStrictEqual(run.fence, fence) ||
    !isDeepStrictEqual(run.state.turn, logicalTurn) ||
    !isDeepStrictEqual(run.turn, { logicalTurn, fence })
  )
    throw new StorageRefusal("attempt_superseded");
}

type Snapshot = Pick<RunActivity, "role" | "startedAt" | "freshness" | "rows">;
interface Window extends Snapshot {
  batch: number;
  sequence: number;
  received: number;
  expiry: NodeJS.Timeout;
}

/** One bounded window per execution. Keep sequence numbers through silence so a replay cannot revive a turn. */
export function activityBuffer() {
  const turns = new Map<string, Window>();

  function current(id: string, expiring = false) {
    const turn = turns.get(id);
    if (!turn) return;
    const remaining = turn.received + 6_000 - performance.now();
    if (remaining <= 0) {
      turn.rows = [];
      if (turn.freshness === "running") turn.freshness = "stale";
    } else if (expiring) {
      turn.expiry = setTimeout(current, Math.ceil(remaining), id, true).unref();
    }
    return turn;
  }

  function remove(id: string) {
    clearTimeout(turns.get(id)?.expiry);
    turns.delete(id);
  }

  function publish(update: ActivityBatch, received = performance.now()) {
    // A delayed database answer cannot turn an old heartbeat into a fresh one.
    const remaining = received + 6_000 - performance.now();
    if (remaining <= 0) return;
    const id = key(update);
    const previous = current(id);
    const { batch, rows, role } = update;
    const startedAt = new Date(update.startedAtMs).toISOString();
    if (
      previous &&
      (previous.freshness === "finished" ||
        previous.batch >= batch ||
        previous.role !== role ||
        previous.startedAt !== startedAt ||
        (rows[0] && rows[0].sequence <= previous.sequence))
    )
      return;

    const last = rows.at(-1);
    const finished = last?.phase === "turn" && last.status !== "working";
    remove(id);
    turns.set(id, {
      batch,
      role,
      startedAt,
      received,
      expiry: setTimeout(current, Math.ceil(remaining), id, true).unref(),
      sequence: last?.sequence ?? previous?.sequence ?? 0,
      freshness: finished ? "finished" : "running",
      rows: [...(previous?.rows ?? []), ...rows].slice(-WINDOW_SIZE),
    });
    if (turns.size > 10) {
      const oldest = turns.keys().next();
      if (!oldest.done) remove(oldest.value);
    }
  }

  /** The caller supplies the reservation from a fresh, authorized read. */
  function read(execution: Execution): Snapshot | undefined {
    const turn = current(key(execution));
    if (!turn) return undefined;
    const { role, startedAt, freshness, rows } = turn;
    return { role, startedAt, freshness, rows: rows.slice() };
  }
  return { publish, read };
}
