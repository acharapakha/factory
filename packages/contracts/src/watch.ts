import type { createClient } from "../documents/sdk.ts";
import type { ActivityRow } from "../generated/types/session/ActivityRow.ts";
import type { RunActivity } from "../generated/types/session/RunActivity.ts";
import { ApiError, type CallOptions, pause } from "./http.ts";

type EndReason = "unavailable" | "replaced" | "ended" | "denied" | "timeout" | "failed" | "cancelled";

export type ActivityEvent =
  | { kind: "snapshot"; snapshot: Omit<RunActivity, "rows"> }
  | { kind: "row"; row: ActivityRow }
  | { kind: "gap"; after: number; before: number }
  | { kind: "end"; reason: EndReason };

const terminal = new Set(["completed", "failed", "cancelled", "superseded"]);

function failure(error: unknown, signal: AbortSignal): EndReason {
  if (signal.aborted) return "cancelled";
  if (error instanceof DOMException && error.name === "TimeoutError") return "timeout";
  if (error instanceof ApiError && ["unauthenticated", "access_denied"].includes(error.problem.code)) return "denied";
  return "failed";
}

/** Every poll gives a header, even in silence. The first window and later additions follow as individual rows. */
export async function* watch(
  client: ReturnType<typeof createClient>,
  runId: string,
  clientSignal: AbortSignal | undefined,
  { signal: callSignal, timeoutMs = 1_000 }: CallOptions = {},
): AsyncGenerator<ActivityEvent, void> {
  const signal = AbortSignal.any([clientSignal, callSignal].filter((s) => s !== undefined));
  const call = { signal, timeoutMs };
  try {
    const capabilities = await client.getProjectCapabilities(call);
    signal.throwIfAborted();
    if (!capabilities.operations.includes("GetRunActivity")) {
      yield { kind: "end", reason: "unavailable" };
      return;
    }

    let attempt: Pick<RunActivity, "attemptId" | "generation"> | undefined;
    let turn: number | null = null;
    let sequence = 0;
    let stale = false;
    for (;;) {
      const { rows, ...snapshot } = await client.getRunActivity(runId, call);
      signal.throwIfAborted();
      const { attemptId, generation, freshness } = snapshot;
      if (attempt && (attemptId !== attempt.attemptId || generation !== attempt.generation)) {
        yield { kind: "end", reason: "replaced" };
        return;
      }
      if (terminal.has(snapshot.phase)) {
        yield { kind: "end", reason: "ended" };
        return;
      }
      // A watch opened before the first attempt can follow it into preparation.
      if (attemptId !== null) attempt ??= { attemptId, generation };
      if (turn !== snapshot.turn) {
        turn = snapshot.turn;
        sequence = 0;
        stale = false;
      }
      yield { kind: "snapshot", snapshot };
      signal.throwIfAborted();
      for (const row of rows) {
        if (row.sequence <= sequence) continue;
        // A lost heartbeat leaves a gap in observation even if no sequence was skipped.
        if (stale || row.sequence > sequence + 1) {
          yield { kind: "gap", after: sequence, before: row.sequence };
          signal.throwIfAborted();
          stale = false;
        }
        sequence = row.sequence;
        yield { kind: "row", row };
        signal.throwIfAborted();
      }
      if (freshness === "stale") stale = true;
      await pause(1_000, signal);
    }
  } catch (error) {
    yield { kind: "end", reason: failure(error, signal) };
  }
}
