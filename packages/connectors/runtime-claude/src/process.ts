// One run of the program in its own process group, so that stopping it reaches every process it started.

import { spawn } from "node:child_process";
import { once } from "node:events";
import { setTimeout as delay } from "node:timers/promises";
import { RuntimeFault } from "@acharapakha/factory-ports/worker-runtime";
import type { Environment } from "./settings.ts";

/** How long the program gets to end by itself after an interrupt. */
const GRACE_MS = 1_000;
/** How long killed processes get to disappear. */
const GONE_MS = 5_000;

export interface Running {
  /** Standard output. Standard error is dropped unread: it can hold account details. */
  readonly output: AsyncIterable<Uint8Array>;
  /** Settles when the program and all its children are gone. Null: ended by a signal. */
  readonly ended: Promise<number | null>;
  /** Interrupts, then kills. Settles like `ended`. */
  stop(): Promise<void>;
}

export interface Command {
  readonly path: string;
  readonly args: readonly string[];
  readonly env: Environment;
  readonly cwd: string;
  readonly input: string;
}

/** Signals the whole group. False when no process is left in it. */
function signalGroup(id: number, signal: NodeJS.Signals | 0): boolean {
  try {
    process.kill(-id, signal);
    return true;
  } catch (error) {
    // macOS answers EPERM for a group that holds only processes already dead but not yet collected.
    return error instanceof Error && "code" in error && error.code === "EPERM";
  }
}

export async function launch(command: Command): Promise<Running> {
  const child = spawn(command.path, command.args, {
    cwd: command.cwd,
    env: command.env,
    stdio: ["pipe", "pipe", "ignore"],
    detached: true,
  });
  try {
    await once(child, "spawn");
  } catch {
    throw new RuntimeFault("fatal", "launch_failed");
  }
  const id = child.pid;
  if (id === undefined) throw new RuntimeFault("fatal", "launch_failed");

  let over = false;
  const ended = (async (): Promise<number | null> => {
    if (child.exitCode === null && child.signalCode === null) await once(child, "exit");
    over = true;
    // Children must not outlive the program, also after a normal end.
    const deadline = Date.now() + GONE_MS;
    while (signalGroup(id, "SIGKILL")) {
      if (Date.now() > deadline) throw new RuntimeFault("fatal", "process_left_behind");
      await delay(5);
    }
    return child.exitCode;
  })();
  ended.catch(() => {});

  // The program may end before it read everything; its exit then says why.
  child.stdin.on("error", () => {});
  child.stdin.end(command.input);

  let stopping: Promise<void> | undefined;
  const stop = async (): Promise<void> => {
    if (!over) signalGroup(id, "SIGINT");
    const grace = new AbortController();
    const kill = delay(GRACE_MS, undefined, { signal: grace.signal }).then(
      () => {
        if (!over) signalGroup(id, "SIGKILL");
      },
      () => {},
    );
    try {
      await ended;
    } finally {
      grace.abort();
      await kill;
    }
  };
  return {
    output: child.stdout,
    ended,
    stop: () => {
      stopping ??= stop();
      return stopping;
    },
  };
}
