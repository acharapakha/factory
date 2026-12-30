import { isDeepStrictEqual } from "node:util";
import type { RunActivity, RunId } from "@acharapakha/factory-contracts";
import { type ProjectContext, readRunState } from "@acharapakha/factory-platform-db";
import { type ActivityBatch, type Execution, WINDOW_SIZE } from "../samples.ts";

export function key({ logicalTurn, fence }: Execution) {
  return JSON.stringify([
    logicalTurn.projectId,
    fence.runId,
    fence.attemptId,
    fence.generation,
    logicalTurn.assignmentId,
    logicalTurn.logicalTurnSeq,
  ]);
}

export function isCurrent(run: Awaited<ReturnType<typeof readRunState>>, { logicalTurn, fence }: Execution) {
  return (
    run?.active &&
    !run.terminal &&
    run.state.tag === "in_turn" &&
    run.state.runId === fence.runId &&
    isDeepStrictEqual(run.fence, fence) &&
    isDeepStrictEqual(run.state.turn, logicalTurn) &&
    isDeepStrictEqual(run.turn, { logicalTurn, fence })
  );
}

/** A commit can release the reservation before the workflow changes phase. Then only the phase is still known. */
export async function readRunActivity(
  context: ProjectContext,
  runId: RunId,
  activity: ReturnType<typeof activityBuffer>,
): Promise<RunActivity | undefined> {
  const run = await readRunState(context, runId);
  if (!run || run.state.runId !== runId) return undefined;
  const { generation, attemptId } = run.fence;
  const turn = run.turn && isCurrent(run, run.turn) ? run.turn : null;
  const snapshot = turn && activity.read(turn);
  return {
    projectId: context.projectId,
    runId,
    generation,
    attemptId: generation === 0 ? null : attemptId,
    phase: run.state.tag,
    turn: turn?.logicalTurn.logicalTurnSeq ?? null,
    asOf: new Date().toISOString(),
    ...(snapshot ?? { role: null, startedAt: null, freshness: "absent", rows: [] }),
  };
}

type Snapshot = Pick<RunActivity, "role" | "startedAt" | "freshness" | "rows">;
interface Window extends Snapshot {
  batch: number;
  sequence: number;
  received: number;
  lastEventAt: string | undefined;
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
    const window = current(id);
    const { batch, rows, role } = update;
    const startedAt = new Date(update.startedAtMs).toISOString();
    if (window?.startedAt && (window.startedAt > startedAt || window.role !== role)) return;
    // A correction can launch again under the same reservation, with its own sequence.
    const previous = window?.startedAt === startedAt ? window : undefined;
    if (
      previous &&
      (previous.freshness === "finished" ||
        previous.batch >= batch ||
        (rows[0] && rows[0].sequence <= previous.sequence))
    )
      return;

    const last = rows.at(-1);
    const finished = last?.phase === "turn" && last.status !== "working";
    const eventMs = last && update.startedAtMs + last.elapsedMs;
    const lastEventAt =
      eventMs !== undefined && eventMs < Date.UTC(10000, 0) ? new Date(eventMs).toISOString() : previous?.lastEventAt;
    remove(id);
    turns.set(id, {
      batch,
      role,
      startedAt,
      received,
      lastEventAt,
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
  function agentActivity(execution: Execution) {
    const turn = turns.get(key(execution));
    if (!turn?.startedAt) return;
    const { startedAt, lastEventAt } = turn;
    const finished = turn.freshness === "finished";
    return { startedAt, lastEventAt, finished, changedAt: finished ? (lastEventAt ?? startedAt) : startedAt };
  }

  return { publish, read, agentActivity };
}
