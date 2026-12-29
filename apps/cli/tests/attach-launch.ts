// Observe the actual exec arguments on systems where the process list is private.
import { afterEach, mock, spyOn } from "bun:test";
import type { ChildProcess } from "node:child_process";
import { subscribe } from "node:diagnostics_channel";
import fs from "node:fs";

afterEach(() => {
  mock.restore();
});

const directories = spyOn(fs, "mkdtempDisposableSync");
process.env.FACTORY_TOKEN = "synthetic-viewer";
if (process.env.CLEAR_LOGIN) {
  subscribe("undici:request:create", () => {
    delete process.env.FACTORY_TOKEN;
    delete process.env.FACTORY_API_URL;
  });
}
subscribe("tracing:child_process.spawn:start", (message) => {
  const { process: child, options } = message as {
    process: ChildProcess;
    options: { args: string[]; envPairs: string[] };
  };
  if (
    options.args.length !== 4 ||
    !options.args[1]?.endsWith("/apps/viewer/src/main.ts") ||
    options.args.slice(2).join(" ") !== "proj-1 run-1" ||
    options.envPairs.some((pair) => !/^(TERM|NODE_CHANNEL_FD|NODE_CHANNEL_SERIALIZATION_MODE)=/.test(pair)) ||
    [...options.args, ...options.envPairs].some((value) => value.includes("synthetic-viewer"))
  )
    throw new Error("unexpected viewer arguments or environment");
  child.once("spawn", () => {
    const root = directories.mock.calls[0]?.result?.path;
    if (!root) throw new Error("missing viewer directory");
    process.stdout.write(`Viewer pid ${child.pid} root ${root} cli ${process.pid}\n`);
  });
});
