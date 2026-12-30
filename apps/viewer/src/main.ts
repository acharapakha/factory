import { once } from "node:events";
import { watch } from "./bindings/watch.ts";

const stop = new AbortController();
const cancel = () => stop.abort("closed");
for (const event of ["disconnect", "SIGINT", "SIGTERM", "SIGHUP"]) process.on(event, cancel);

try {
  const [projectId, runId] = process.argv.slice(2);
  if (!process.connected || !projectId || !runId) throw new Error();
  const [binding]: unknown[] = await once(process, "message", { signal: stop.signal });
  const {
    baseUrl,
    token,
    root,
    commands = false,
  } = binding as { baseUrl: string; token: string; root: string; commands?: boolean };
  const result = await watch({ baseUrl, token, projectId, commands }, runId, root, stop);
  if (result !== "closed" && stop.signal.reason !== "closed") {
    process.exitCode = 1;
    if (process.connected) process.send?.(result);
  }
} catch {
  if (stop.signal.reason !== "closed") process.exitCode = 1;
} finally {
  cancel();
  if (process.connected) process.disconnect?.();
}
