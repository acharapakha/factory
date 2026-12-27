import { isAbsolute } from "node:path";
import { startProxy } from "./bindings/tunnels.ts";

const print = (entry: object) => process.stdout.write(`${JSON.stringify(entry)}\n`);
try {
  const settingsFile = process.env.FACTORY_PROXY_SETTINGS ?? "";
  if (!isAbsolute(settingsFile)) throw new Error("FACTORY_PROXY_SETTINGS must be an absolute path");
  if (process.argv.length > 2) throw new Error("Unexpected arguments");
  // Run networks are attached while the proxy runs, so it listens on every address and checks where a caller arrived.
  const proxy = await startProxy({ settingsFile, host: "0.0.0.0", port: 8080, log: print });
  for (const signal of ["SIGINT", "SIGTERM"]) process.on(signal, () => void proxy.stop());
} catch (error) {
  process.stderr.write(`Proxy stopped: ${error instanceof Error ? error.message : "unknown error"}\n`);
  process.exitCode = 1;
}
