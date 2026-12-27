import { parentPort, workerData } from "node:worker_threads";
import { observeTurns } from "../src/activities/host/index.ts";

const mode: unknown = workerData;
observeTurns((update) => {
  parentPort?.postMessage(update);
  if (mode === "pending") return new Promise<void>(() => {});
  if (mode !== "broken") return;
  if (!update.rows.length) throw new Error("failed on start");
  if (update.rows[0]?.sequence === 1) return Promise.reject(new Error("failed on first row"));
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0);
});
