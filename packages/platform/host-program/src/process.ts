// One run of the program in its own process group, so that stopping it reaches every process it started.

import { once } from "node:events";
import timers from "node:timers/promises";
import { HostProblem } from "./problem.ts";
import type { Environment } from "./settings.ts";
import { watched } from "./watch.ts";

/** How long the program gets to end by itself after an interrupt. */
const GRACE_MS = 1_000;
/** How long killed processes get to disappear. */
const GONE_MS = 5_000;
const WATCH_MS = 100;
const COMPLAINT_CHARACTERS = 64 * 1024;
/** More than any list the program prints. */
const BRIEF_BYTES = 16 * 1024 * 1024;

export interface Running {
  processInfo?(): { pid: number; startedAt: number; alive: boolean };
  readonly output: AsyncIterable<Uint8Array>;
  /** True once `output` was left before its end, by a stop or by its reader. */
  unread?(): boolean;
  /** For a start with input left open. Null closes the pipe. */
  send(input: string | null): void;
  /**
   * The start of standard error, so far, of a command that asked for it. It can hold account details: compare it with
   * fixed phrases, and never keep or report any of it.
   */
  complaint(): Promise<string>;
  /** Settles when the program and all its children are gone. Null: ended by a signal. */
  readonly ended: Promise<number | null>;
  /** Interrupts, then kills, unless the command requires an immediate kill. Settles like `ended`. */
  stop(): Promise<void>;
  /** Signal the program without cutting its output or escalating to a kill. */
  requestPause?(): boolean;
}

export interface Command {
  readonly path: string;
  readonly args: readonly string[];
  readonly env: Environment;
  readonly cwd: string;
  readonly input: string;
  /** Reads standard error. Otherwise it is dropped unread. */
  readonly complaint?: boolean;
  /** End the group immediately on stop, without an interrupt and a grace period. */
  readonly killOnStop?: boolean;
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
  const result = await runBounded(command, timeoutMs, BRIEF_BYTES, stop);
  return result.code === 0 ? result.stdout : undefined;
}

/** Some programs explain a failed call on stdout. Keep that answer, but never a partial one after a stop. */
export async function runBounded(command: Command, timeoutMs: number, maxBytes: number, stop?: AbortSignal) {
  const late = AbortSignal.timeout(timeoutMs);
  const signal = stop === undefined ? late : AbortSignal.any([stop, late]);
  const stopped = () =>
    ({
      code: null,
      stdout: "",
      stopped: late.aborted && signal.reason === late.reason ? "timeout" : "aborted",
    }) as const;
  if (signal.aborted) return stopped();
  const running = await launch({ ...command, input: null });
  const abort = () => void running.stop().catch(() => {});
  signal.addEventListener("abort", abort, { once: true });
  try {
    // A stop while the gate was opening must not send the task.
    if (signal.aborted) return stopped();
    running.send(command.input);
    running.send(null);
    const parts: Uint8Array[] = [];
    let size = 0;
    for await (const part of running.output) {
      if (signal.aborted) return stopped();
      size += part.length;
      if (size > maxBytes) return { code: null, stdout: "", stopped: "output_limit" as const };
      parts.push(part);
    }
    const code = await exitCode(running, signal);
    return signal.aborted ? stopped() : { code, stdout: Buffer.concat(parts).toString("utf8") };
  } finally {
    signal.removeEventListener("abort", abort);
    await running.stop();
  }
}

/** Whether `work` settles in time. Its own failure is left to whoever awaits it. */
export async function settles(work: Promise<unknown>, ms: number): Promise<boolean> {
  const timer = new AbortController();
  const late = timers.setTimeout(ms, false, { signal: timer.signal }).catch(() => false);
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
  const { child, pid: id, startedAt, stdin, stdout, stderr, lost, finish } = await watched(command);
  let complaint = "";
  const complained = stderr === null ? Promise.resolve() : once(stderr, "close").catch(() => {});
  stderr?.setEncoding("utf8");
  stderr?.on("data", (text: string) => {
    complaint += text.slice(0, COMPLAINT_CHARACTERS - complaint.length);
  });

  let over = false;
  let handedOff = false;
  const ended = (async (): Promise<number | null> => {
    if (child.exitCode === null && child.signalCode === null) await once(child, "exit");
    over = true;
    // Children must not outlive the program, also after a normal end.
    const deadline = Date.now() + GONE_MS;
    while (signalGroup(id, "SIGKILL")) {
      if (Date.now() > deadline) {
        handedOff = true;
        finish(false);
        throw new HostProblem("fatal", "process_left_behind");
      }
      await timers.setTimeout(5);
    }
    finish(true);
    if (lost.aborted) throw new HostProblem("transient", "watcher_lost");
    return child.exitCode;
  })();
  ended.catch(() => {});

  // The program may end before it read everything; its exit then says why.
  stdin.on("error", () => {});
  if (command.input !== null) stdin.end(command.input);

  let stopping: Promise<void> | undefined;
  const stop = async (): Promise<void> => {
    try {
      // The watcher took over. Only check for absence now, since a new group could reuse the ID.
      if (handedOff && !signalGroup(id, 0)) return;
      if (!over) signalGroup(id, command.killOnStop ? "SIGKILL" : "SIGINT");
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

  const unwatched = () => {
    if (!over) signalGroup(id, "SIGKILL");
  };
  lost.addEventListener("abort", unwatched, { once: true });
  if (lost.aborted) unwatched();

  // Once the program is gone, a reader that keeps waiting can only wait for a process outside the group.
  let reading = true;
  let held = false;
  let cut = false;
  const watch = async () => {
    await ended.catch(() => {});
    for (let quiet = 0; quiet < GONE_MS && !stdout.destroyed && !stdout.readableEnded; ) {
      await timers.setTimeout(WATCH_MS, undefined, { ref: false });
      quiet = reading ? quiet + WATCH_MS : 0;
    }
    if (stdout.destroyed || stdout.readableEnded) return;
    // A group still being cleared by the watcher can hold the pipe itself. A later stop can check it again.
    held = !handedOff || !signalGroup(id, 0);
    stdout.destroy();
    stderr?.destroy();
  };
  void watch();

  /** Ends when the pipe closes or the program is stopped, also while a stranger holds the pipe. */
  async function* output(): AsyncGenerator<Uint8Array> {
    let whole = false;
    try {
      for await (const chunk of stdout) {
        reading = false;
        yield chunk;
        reading = true;
      }
      if (held) throw new HostProblem("fatal", "process_left_behind");
      whole = true;
    } catch (error) {
      if (held) throw new HostProblem("fatal", "process_left_behind");
      if (stopping === undefined) throw error;
    } finally {
      cut = !whole;
      stdout.destroy();
    }
  }
  return {
    processInfo: () => ({ pid: id, startedAt, alive: child.exitCode === null && child.signalCode === null }),
    output: output(),
    unread: () => cut,
    requestPause: () => !over && !lost.aborted && stopping === undefined && signalGroup(id, "SIGINT"),
    send: (input) => {
      if (input === null) stdin.end();
      else stdin.write(input);
    },
    complaint: async () => {
      await settles(complained, GRACE_MS);
      return complaint;
    },
    ended,
    stop: () => {
      stopping ??= stop().catch((error: unknown) => {
        stopping = undefined;
        throw error;
      });
      return stopping;
    },
  };
}
