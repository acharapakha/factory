import { type SpawnOptions, spawn as startProcess } from "node:child_process";
import { type EventEmitter, once } from "node:events";
import fs from "node:fs";
import net from "node:net";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import type { createCommands } from "./commands.ts";
import type { Outcome, Verb } from "./index.ts";
import { ID } from "./receipt-store.ts";

const viewer = fileURLToPath(new URL("../../viewer/src/main.ts", import.meta.url));
const signals = ["SIGINT", "SIGTERM", "SIGHUP"] as const;

/** tmux leaves its socket file behind, so only a refused connection shows that its server has ended. */
const serves = (socket: string) =>
  new Promise<boolean>((resolve) => {
    const probe = net.createConnection(socket, () => {
      probe.destroy();
      resolve(true);
    });
    probe.once("error", (error: NodeJS.ErrnoException) =>
      resolve(error.code !== "ECONNREFUSED" && error.code !== "ENOENT"),
    );
  });

interface ViewerChild extends EventEmitter {
  readonly exitCode: number | null;
  readonly signalCode: NodeJS.Signals | null;
  readonly killed: boolean;
  kill(): boolean;
  send(binding: { baseUrl: string; token: string; root: string; commands?: true }): boolean;
}

type SpawnViewer = (command: string, args: string[], options: SpawnOptions) => ViewerChild;

async function show(
  project: string,
  run: string,
  { baseUrl, token }: { baseUrl: string; token: string },
  commands: boolean,
  spawn: SpawnViewer = startProcess,
): Promise<Outcome> {
  const unavailable = { status: "refused", code: "viewer_unavailable" } as const;
  if (!fs.existsSync(viewer)) return unavailable;

  // The parent can still remove the private directory if the viewer dies.
  using root = fs.mkdtempDisposableSync("/tmp/factory-view-");
  const child = spawn(process.execPath, [viewer, project, run], {
    shell: false,
    env: { TERM: process.env.TERM },
    stdio: ["inherit", "ignore", "ignore", "ipc"],
  });
  let cancelled = false;
  const cancel = () => {
    cancelled = true;
    if (child.exitCode === null && child.signalCode === null) child.kill();
  };
  for (const signal of signals) process.on(signal, cancel);
  try {
    const closed = once(child, "close");
    let reason: unknown;
    child.once("message", (message) => {
      reason = message;
    });
    child.send({ baseUrl, token, root: fs.realpathSync(root.path), ...(commands && { commands: true }) });
    const [exit] = await closed;
    if (exit === 0 || (child.killed && child.signalCode === "SIGTERM")) {
      return { status: "ok", text: "View closed.", data: {} };
    }
    if (reason === "run_ended") return { status: "ok", text: "This run has already ended.", data: {} };
    if (reason === "viewer_unavailable") return unavailable;
    if (reason === "access_denied" || reason === "attempt_superseded" || reason === "request_failed") {
      return { status: "refused", code: reason };
    }
    if (reason === undefined) {
      // On a crash tmux still owns the terminal until its server shuts down.
      const [socket] = fs.globSync(`${root.path}/view-*/tmux`);
      const deadline = performance.now() + 2_000;
      while (socket && !cancelled && performance.now() < deadline && (await serves(socket))) await delay(10);
    }
    return { status: "refused", code: "viewer_ended" };
  } catch {
    return unavailable;
  } finally {
    cancel();
    for (const signal of signals) process.off(signal, cancel);
  }
}

export function attachVerb(commands: ReturnType<typeof createCommands>, spawnViewer?: SpawnViewer): Verb {
  return {
    name: "attach",
    usage: "<run>",
    summary: "Watch <run> read-only in tmux. Press Ctrl-B d to leave.",
    async run({ project, args, terminal, options }) {
      const [run] = args;
      if (args.length !== 1 || !run || !ID.test(run)) return { status: "usage", message: "name one run ID" };
      if (!terminal || options.json) return { status: "usage", message: "attach needs a terminal without --json" };
      return commands.read(project, ["GetRunActivity"], (scope, _, binding) =>
        show(scope.project, run, binding, scope.operations.includes("GetRunCommand"), spawnViewer),
      );
    },
  };
}
