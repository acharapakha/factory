import { parentPort, workerData } from "node:worker_threads";
import { observeTurns, publishTurns } from "../src/activities/host/index.ts";

const mode: unknown = workerData;
const publish = typeof mode === "object" ? publishTurns(workerData) : undefined;
observeTurns((update) => {
  parentPort?.postMessage(update);
  if (publish) return publish(update);
  // Outside the callback's own promise, so nothing catches it and the worker dies.
  if (mode === "crash")
    setImmediate(() => {
      throw new Error("the observer crashed");
    });
  if (mode === "pending") return new Promise<void>(() => {});
  if (mode !== "broken") return;
  if (!update.rows.length) throw new Error("failed on start");
  if (update.rows[0]?.sequence === 1) return Promise.reject(new Error("failed on first row"));
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0);
});
