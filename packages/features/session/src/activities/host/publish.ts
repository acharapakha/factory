import { isDeepStrictEqual } from "node:util";
import { type ActivityBatch, BATCH_SIZE, type TimingSample, WINDOW_SIZE } from "../../samples.ts";
import { liveAnswers } from "./live.ts";
import type { TurnObservation } from "./observer.ts";

/** Each run has its own activity batches, heartbeat and ordered output queue. */
export function publishTurns(options: { url: string; key: string; projectId: string }) {
  const post = liveAnswers({ ...options, timeoutMs: 1_000 });
  const runs = new Map<string, ReturnType<typeof publisher>>();
  return (update: TurnObservation) => {
    const { runId } = update.fence;
    let send = runs.get(runId);
    if (!send) {
      if (update.output) return;
      send = publisher(post, () => runs.delete(runId));
      runs.set(runId, send);
    }
    return send(update);
  };
}

/** The program can run twice in one turn, so what the first go still sends stays ahead of the second. */
function publisher(post: ReturnType<typeof liveAnswers>, idle: () => void) {
  let turn: ActivityBatch | undefined;
  let sendingOutput = Promise.resolve();
  let timing: TimingSample | undefined;
  let finished = false;
  let busy = false;
  let timer: NodeJS.Timeout | undefined;
  let next = 0;
  let heartbeat = 0;

  function send() {
    if (busy) return;
    clearTimeout(timer);
    let request: Promise<true>;
    if (timing) {
      request = post.timing(timing);
      timing = undefined;
    } else if (turn) {
      const now = performance.now();
      const due = turn.rows.length || !turn.batch ? next : heartbeat;
      if (now < due) {
        timer = setTimeout(send, Math.ceil(due - now));
        return;
      }
      next = now + 250;
      heartbeat = now + 2_000;
      turn.batch++;
      request = post.activity({ ...turn, rows: turn.rows.splice(0, BATCH_SIZE) });
      if (finished) turn = undefined;
    } else {
      const last = sendingOutput;
      void last.then(() => {
        if (last === sendingOutput && !turn && !timing && !busy) idle();
      });
      return;
    }
    busy = true;
    // Lose the sent batch on failure. A later heartbeat has its own number.
    function settled() {
      busy = false;
      send();
    }
    void request.then(settled, settled);
  }

  return ({ logicalTurn, fence, startedAtMs, role, rows, timing: final, output }: TurnObservation) => {
    if (output) {
      // Preserve message order. The worker acknowledges only settled posts, so its mailbox bounds this queue.
      const current = turn;
      sendingOutput = sendingOutput.then(async () => {
        if (!current || turn !== current || finished) return;
        await post.output({ logicalTurn, fence, ...output }).catch(() => {});
      });
      return sendingOutput;
    }
    if (
      !turn ||
      finished ||
      turn.startedAtMs !== startedAtMs ||
      !isDeepStrictEqual(turn.logicalTurn, logicalTurn) ||
      !isDeepStrictEqual(turn.fence, fence)
    ) {
      turn = { logicalTurn, fence, startedAtMs, role, rows: [], batch: 0 };
      finished = false;
    }
    if (final) {
      timing = { logicalTurn, fence, ...final };
      finished = true;
    }
    // A terminal update can close many interrupted calls. Keep the end in the last post.
    const limit = finished ? BATCH_SIZE : WINDOW_SIZE;
    turn.rows = turn.rows.concat(rows.slice(-limit)).slice(-limit);
    send();
  };
}
