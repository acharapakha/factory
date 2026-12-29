// Worker thread of check C7: bundles each workflow zone with Temporal's real bundler and
// replies over its message port with the files webpack resolved into each bundle. It runs apart
// from the gate so `boundaries check` never loads the bundler and stays alive across calls
// in a fixture run so webpack is not cold-started per fixture.
//
// message: `{ zones: [{ zone, entry }], modules: [dir] }`, where `entry` is the absolute
// path of the workflow or contracts export target and `modules` are extra folders to resolve packages from.
// reply: `{ results: [{ zone, entry, modules: [absolute path], others: [module], error? }] }` or `{ error }`.

import { parentPort } from "node:worker_threads";
import { type BundleRequest, collectBundleModules } from "./bundle-modules.ts";

function isRequest(value: unknown): value is BundleRequest {
  const zones: unknown = typeof value === "object" && value !== null ? Reflect.get(value, "zones") : undefined;
  const modules: unknown = typeof value === "object" && value !== null ? Reflect.get(value, "modules") : undefined;
  return (
    Array.isArray(zones) &&
    zones.every((z) => typeof Reflect.get(z, "zone") === "string" && typeof Reflect.get(z, "entry") === "string") &&
    Array.isArray(modules) &&
    modules.every((m) => typeof m === "string")
  );
}

const port = parentPort;
if (port === null) throw new Error("bundle-worker requires a parent port");
port.on("message", async (message: unknown) => {
  if (!isRequest(message)) {
    port.postMessage({ error: "bundle-worker: expected { zones: [{ zone, entry }], modules: [dir] }" });
    return;
  }
  try {
    port.postMessage({ results: await collectBundleModules(message) });
  } catch (error) {
    port.postMessage({ error: error instanceof Error ? error.message : String(error) });
  }
});
