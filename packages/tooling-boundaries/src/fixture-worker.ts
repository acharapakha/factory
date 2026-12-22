import { parentPort, workerData } from "node:worker_threads";
import { closeBundleWorker } from "./bundle.ts";
import { type Fixture, type FixtureMode, type FixtureResult, runFixture } from "./fixtures.ts";
import { seedCanaryCache } from "./purity.ts";

export interface FixtureWorkerData {
  readonly dir: string;
  readonly modes: readonly FixtureMode[];
  readonly canaryCache: readonly (readonly [string, readonly string[]])[];
}

export type FixtureWorkerRequest =
  { readonly kind: "run"; readonly index: number; readonly fixture: Fixture } | { readonly kind: "close" };

export type FixtureWorkerReply =
  | { readonly kind: "ok"; readonly index: number; readonly results: readonly FixtureResult[] }
  | { readonly kind: "error"; readonly message: string };

function isWorkerData(value: unknown): value is FixtureWorkerData {
  if (typeof value !== "object" || value === null) return false;
  return (
    typeof Reflect.get(value, "dir") === "string" &&
    Array.isArray(Reflect.get(value, "modes")) &&
    Array.isArray(Reflect.get(value, "canaryCache"))
  );
}

if (parentPort === null) throw new Error("fixture-worker must run as a worker thread");
if (!isWorkerData(workerData)) throw new Error("fixture-worker received invalid workerData");

const data = workerData;
seedCanaryCache(data.canaryCache);

parentPort.on("message", async (message: FixtureWorkerRequest) => {
  if (message.kind === "close") {
    closeBundleWorker();
    parentPort?.close();
    return;
  }
  try {
    const results = await runFixture(data.dir, message.fixture, data.modes);
    const reply: FixtureWorkerReply = { kind: "ok", index: message.index, results };
    parentPort?.postMessage(reply);
  } catch (error) {
    const reply: FixtureWorkerReply = {
      kind: "error",
      message: error instanceof Error ? error.message : String(error),
    };
    parentPort?.postMessage(reply);
  }
});
