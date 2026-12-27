import { parentPort, type Worker } from "node:worker_threads";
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
export function observeTurns(callback: (update: TurnObservation) => void | Promise<void>) {
  const port = parentPort;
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

/** Bound the worker's mailbox even when it stops reading. Reserve the last slot for timing. */
export function observations(worker: Worker) {
  const limit = 200;
  let pending = 0;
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
    const startedAtMs = Date.now();
    const mapper = turnObservation(tools, startedAtMs, performance.now());
    function send(update: Update & { output?: OutputUpdate }) {
      if (!open || pending >= (update.timing ? limit : limit - 1)) return;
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
