import { parentPort } from "node:worker_threads";
import type { TurnExecution } from "@acharapakha/factory-contracts";
import type { RuntimeEvent } from "@acharapakha/factory-ports/worker-runtime";
import type { OutputUpdate, Role } from "../../samples.ts";
import type { Values } from "./bindings.ts";
import { turnObservation, type Update } from "./observation.ts";

export interface TurnObservation extends Pick<TurnExecution, "logicalTurn" | "fence">, Update {
  output?: OutputUpdate;
  role: Role;
  startedAtMs: number;
}

/** Run in a dedicated worker. Even a callback that blocks its event loop cannot stall the runtime. */
export function observeTurns(
  callback: (update: TurnObservation) => void | Promise<void>,
  port: {
    on(event: "message", cb: (update: TurnObservation) => void): void;
    postMessage(answer: "observed"): void;
  } | null = parentPort,
) {
  if (!port) throw new Error("Observation requires a worker");
  port.on("message", async (update: TurnObservation) => {
    try {
      await callback(update);
    } catch {
      // Lose this observation. Never forward diagnostics from the observer.
    } finally {
      port.postMessage("observed");
    }
  });
}

/** Bound the worker's mailbox even when it stops reading. Reserve a final timing slot for each observed turn. */
export function observations(
  worker: import("node:events").EventEmitter & { unref(): void; postMessage(update: TurnObservation): void },
) {
  const limit = 200;
  let pending = 0;
  let reserved = 0;
  let open = true;
  worker.on("message", (answer: unknown) => {
    if (answer === "observed" && pending) pending--;
  });
  // A worker that failed or ended gets nothing more. The host goes on without it.
  worker.on("error", () => {
    open = false;
  });
  worker.once("exit", () => {
    open = false;
  });
  worker.unref();

  return ({ logicalTurn, fence }: TurnExecution, role: TurnObservation["role"], tools: readonly string[]) => {
    let observing = false;
    let ended = false;
    const startedAtMs = Date.now();
    const mapper = turnObservation(tools, startedAtMs, performance.now());
    function send(update: Update & { output?: OutputUpdate }) {
      // The scan of live text can finish after the turn's last event. Its place is given back by then.
      if (ended) return;
      if (update.timing) {
        ended = true;
        if (observing) reserved--;
      }
      if (!open || pending + reserved >= limit) return;
      if (!observing && !update.timing) {
        if (pending + reserved + 2 > limit) return;
        observing = true;
        reserved++;
      }
      try {
        worker.postMessage({ logicalTurn, fence, role, startedAtMs, ...update } satisfies TurnObservation);
        pending++;
      } catch {
        // A closed channel must not change the turn or its cleanup.
      }
    }
    send({ rows: [] });
    function observe(event: RuntimeEvent<Values>) {
      const update = mapper.observe(event, performance.now());
      if (update.rows.length) send(update);
    }
    function interrupt() {
      const update = mapper.interrupt(performance.now());
      if (update.timing) send(update);
    }
    const output = (update: OutputUpdate) => send({ rows: [], output: update });
    return { observe, output, interrupt, [Symbol.dispose]: interrupt };
  };
}
