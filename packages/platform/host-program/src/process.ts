// One run of the program in its own process group, so that stopping it reaches every process it started.

import { type ChildProcessByStdio, spawn } from "node:child_process";
import { once } from "node:events";
import type { Readable, Writable } from "node:stream";
import { setTimeout as delay } from "node:timers/promises";
import { HostProblem } from "./problem.ts";
import type { Environment } from "./settings.ts";

/** How long the program gets to end by itself after an interrupt. */
const GRACE_MS = 1_000;
/** How long killed processes get to disappear. */
const GONE_MS = 5_000;
const WATCH_MS = 100;
const COMPLAINT_CHARACTERS = 64 * 1024;
/** More than any list the program prints. */
const BRIEF_BYTES = 16 * 1024 * 1024;

export interface Running {
  readonly output: AsyncIterable<Uint8Array>;
  /** For a start with input left open. Null closes the pipe. */
  send(input: string | null): void;
  /**
   * The start of standard error, so far, of a command that asked for it. It can hold account details: compare it with
   * fixed phrases, and never keep or report any of it.
   */
  complaint(): Promise<string>;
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
  /** Reads standard error. Otherwise it is dropped unread. */
  readonly complaint?: boolean;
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

/** Names Node copies into every child from its own environment. Named here as unset, they stay behind. */
const NOT_PASSED_ON = { NODE_V8_COVERAGE: undefined, NODE_OPTIONS: undefined };

/**
 * How the program ended. Null: by a signal, or `signal` came first. It then doesn't wait: a process that nothing ends
 * never settles `ended`, and `stop` says so.
 */
export async function exitCode(running: Running, signal: AbortSignal): Promise<number | null> {
  if (signal.aborted) return null;
  return await Promise.race([running.ended, once(signal, "abort").then(() => null)]);
}

/** Runs a short command to its end and gives what it printed. Undefined: it failed, took too long or was stopped. */
export async function runBriefly(command: Command, timeoutMs: number, stop?: AbortSignal): Promise<string | undefined> {
  const late = AbortSignal.timeout(timeoutMs);
  const signal = stop === undefined ? late : AbortSignal.any([stop, late]);
  if (signal.aborted) return undefined;
  const running = await launch(command);
  const abort = () => void running.stop().catch(() => {});
  signal.addEventListener("abort", abort, { once: true });
  if (signal.aborted) abort();
  try {
    const parts: Uint8Array[] = [];
    let size = 0;
    for await (const part of running.output) {
      size += part.length;
      if (size > BRIEF_BYTES) return undefined;
      parts.push(part);
    }
    return (await exitCode(running, signal)) === 0 ? Buffer.concat(parts).toString("utf8") : undefined;
  } finally {
    signal.removeEventListener("abort", abort);
    await running.stop();
  }
}

/** Whether `work` settles in time. Its own failure is left to whoever awaits it. */
export async function settles(work: Promise<unknown>, ms: number): Promise<boolean> {
  const timer = new AbortController();
  const late = delay(ms, false, { signal: timer.signal }).catch(() => false);
  const done = work.then(
    () => true,
    () => true,
  );
  try {
    return await Promise.race([done, late]);
  } finally {
    timer.abort();
  }
}

export async function launch(command: Omit<Command, "input"> & { readonly input: string | null }): Promise<Running> {
  const { path, args, cwd } = command;
  const options = { cwd, env: { ...NOT_PASSED_ON, ...command.env }, detached: true };
  const child: ChildProcessByStdio<Writable, Readable, Readable | null> = command.complaint
    ? spawn(path, args, { ...options, stdio: ["pipe", "pipe", "pipe"] })
    : spawn(path, args, { ...options, stdio: ["pipe", "pipe", "ignore"] });
  try {
    await once(child, "spawn");
  } catch {
    throw new HostProblem("fatal", "launch_failed");
  }
  const id = child.pid;
  if (id === undefined) throw new HostProblem("fatal", "launch_failed");
  const { stdout, stderr } = child;
  let complaint = "";
  const complained = stderr === null ? Promise.resolve() : once(stderr, "close").catch(() => {});
  stderr?.setEncoding("utf8");
  stderr?.on("data", (text: string) => {
    complaint += text.slice(0, COMPLAINT_CHARACTERS - complaint.length);
  });

  let over = false;
  const ended = (async (): Promise<number | null> => {
    if (child.exitCode === null && child.signalCode === null) await once(child, "exit");
    over = true;
    // Children must not outlive the program, also after a normal end.
    const deadline = Date.now() + GONE_MS;
    while (signalGroup(id, "SIGKILL")) {
      if (Date.now() > deadline) throw new HostProblem("fatal", "process_left_behind");
      await delay(5);
    }
    return child.exitCode;
  })();
  ended.catch(() => {});

  // The program may end before it read everything; its exit then says why.
  child.stdin.on("error", () => {});
  if (command.input !== null) child.stdin.end(command.input);

  let stopping: Promise<void> | undefined;
  const stop = async (): Promise<void> => {
    try {
      if (!over) signalGroup(id, "SIGINT");
      if (!(await settles(ended, GRACE_MS))) {
        if (!over) signalGroup(id, "SIGKILL");
        if (!(await settles(ended, 2 * GONE_MS))) throw new HostProblem("fatal", "process_left_behind");
      }
      await ended;
    } finally {
      // Nobody wants the rest, and a process that left the group could hold the pipe open.
      stdout.destroy();
      stderr?.destroy();
    }
  };

  // Once the program is gone, a reader that keeps waiting can only wait for a process outside the group.
  let reading = true;
  let held = false;
  const watch = async () => {
    await ended.catch(() => {});
    for (let quiet = 0; quiet < GONE_MS && !stdout.destroyed && !stdout.readableEnded; ) {
      await delay(WATCH_MS, undefined, { ref: false });
      quiet = reading ? quiet + WATCH_MS : 0;
    }
    if (stdout.destroyed || stdout.readableEnded) return;
    held = true;
    stdout.destroy();
    stderr?.destroy();
  };
  void watch();

  /** Ends when the pipe closes or the program is stopped, also while a stranger holds the pipe. */
  async function* output(): AsyncGenerator<Uint8Array> {
    try {
      for await (const chunk of stdout) {
        reading = false;
        yield chunk;
        reading = true;
      }
      if (held) throw new HostProblem("fatal", "process_left_behind");
    } catch (error) {
      if (held) throw new HostProblem("fatal", "process_left_behind");
      if (stopping === undefined) throw error;
    } finally {
      stdout.destroy();
    }
  }
  return {
    output: output(),
    send: (input) => {
      if (input === null) child.stdin.end();
      else child.stdin.write(input);
    },
    complaint: async () => {
      await settles(complained, GRACE_MS);
      return complaint;
    },
    ended,
    stop: () => {
      stopping ??= stop();
      return stopping;
    },
  };
}
