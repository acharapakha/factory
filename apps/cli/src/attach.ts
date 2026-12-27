import { spawn } from "node:child_process";
import { once } from "node:events";
import { existsSync, mkdtempDisposableSync, realpathSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { type createCommands, environmentBinding } from "./commands.ts";
import type { Outcome, Verb } from "./index.ts";
import { ID } from "./receipt-store.ts";

const viewer = fileURLToPath(new URL("../../viewer/src/main.ts", import.meta.url));
const signals = ["SIGINT", "SIGTERM", "SIGHUP"] as const;

async function show(project: string, run: string): Promise<Outcome> {
  const { baseUrl, token } = environmentBinding();
  const unavailable = { status: "refused", code: "viewer_unavailable" } as const;
  if (!existsSync(viewer)) return unavailable;

  // The parent can still remove the private directory if the viewer dies.
  using root = mkdtempDisposableSync("/tmp/factory-view-");
  const child = spawn(process.execPath, [viewer, project, run], {
    shell: false,
    env: { TERM: process.env.TERM },
    stdio: ["inherit", "ignore", "ignore", "ipc"],
  });
  const cancel = () => {
    if (child.connected) child.disconnect();
  };
  for (const signal of signals) process.on(signal, cancel);
  try {
    const closed = once(child, "close");
    let reason: unknown;
    child.once("message", (message) => {
      reason = message;
    });
    child.send({ baseUrl, token, root: realpathSync(root.path) });
    const [exit] = await closed;
    if (exit === 0) return { status: "ok", text: "View closed.", data: {} };
    if (reason === "access_denied" || reason === "attempt_superseded" || reason === "request_failed") {
      return { status: "refused", code: reason };
    }
    return unavailable;
  } catch {
    return unavailable;
  } finally {
    cancel();
    for (const signal of signals) process.off(signal, cancel);
  }
}

export function attachVerb(commands: ReturnType<typeof createCommands>): Verb {
  return {
    name: "attach",
    usage: "<run>",
    summary: "Watch <run> read-only in tmux. Press Ctrl-B d to leave.",
    async run({ project, args, terminal, options }) {
      const [run] = args;
      if (args.length !== 1 || !run || !ID.test(run)) return { status: "usage", message: "name one run ID" };
      if (!terminal || options.json) return { status: "usage", message: "attach needs a terminal without --json" };
      return commands.read(project, ["GetRunActivity"], (scope) => show(scope.project, run));
    },
  };
}
