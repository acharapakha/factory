// Starts a list of programs one after another, keeps them running and stops them in the opposite order.

import { type ChildProcess, spawn } from "node:child_process";
import { once } from "node:events";
import { createInterface } from "node:readline";

export interface Program {
  readonly name: string;
  readonly command: readonly [file: string, ...args: string[]];
  readonly cwd: string;
  /** The whole environment. Nothing is inherited. */
  readonly env: Readonly<Record<string, string>>;
  /**
   * The line that says a lasting program is ready. A program without one is a step: it has to end with exit code 0
   * before the next starts.
   */
  readonly ready?: RegExp;
  /**
   * Whether it may end with exit code 75 before it is ready, to say that it has nothing it can serve. What runs
   * already goes on then, and the programs after it don't start.
   */
  readonly maySitOut?: boolean;
  /**
   * For a lasting program that the others don't need: how to get it back. When it fails or ends, the others go on. It is
   * started again a few times, and then this is said.
   */
  readonly aside?: string;
  /** What takes a step back when everything stops. It also runs when the step failed half-way. */
  readonly undo?: readonly [file: string, ...args: string[]];
  /** How long it may take to be ready, or done. Default: a minute. */
  readonly withinMs?: number;
}

export interface Supervision {
  readonly programs: readonly Program[];
  /** Aborted when everything should stop. */
  readonly signal: AbortSignal;
  readonly report: (line: string) => void;
  /** Called with everything that runs, as soon as a program is started. The next step waits for its answer. */
  readonly running?: (programs: readonly { readonly name: string; readonly pid: number }[]) => void | Promise<void>;
  /** With the name of the program that sits out, if one does, and of those that are off although the others go on. */
  readonly onReady?: (without: string | undefined, off: readonly string[]) => void;
  readonly stopWithinMs?: number;
  /** How long an undo command may take before it is killed. Default: 2 min. */
  readonly undoWithinMs?: number;
  /** The pauses before a program that the others don't need is started again. Default: 5 s, 30 s and 2 min. */
  readonly againAfterMs?: readonly number[];
}

interface Running {
  readonly program: Program;
  readonly child: ChildProcess;
  readonly ended: Promise<string>;
}
type Stopped = Error | "stop" | "sits out";

const done = "ended with exit code 0";
const SITS_OUT = 75;
/** For the last lines of a program that has ended. */
const DRAIN_MS = 2_000;

/** Lines of Node that aren't the message of an error: its stack, its values, Node's version and warnings. */
const NOT_THE_MESSAGE = /^(\s|[}\]]|$|Node\.js v|\(node:|\(Use `node)/;

/** Signals the program and what it started. A group that is gone is what we want. */
function send(child: ChildProcess, signal: NodeJS.Signals): void {
  try {
    if (child.pid !== undefined) process.kill(-child.pid, signal);
  } catch {
    // It ended in the meantime.
  }
}

function timer(ms: number): { readonly done: Promise<"late">; clear(): void } {
  const { promise, resolve } = Promise.withResolvers<"late">();
  const handle = setTimeout(() => resolve("late"), ms);
  return { done: promise, clear: () => clearTimeout(handle) };
}

/**
 * Runs until `signal` is aborted, and then resolves. When a program fails or ends by itself, everything stops too and
 * the promise rejects with that program's name, unless it is one that the others don't need. Either way nothing it started is left when it settles.
 */
export async function supervise(options: Supervision): Promise<void> {
  const { programs, signal, report, againAfterMs = [5_000, 30_000, 120_000] } = options;
  const { stopWithinMs = 20_000, undoWithinMs = 120_000 } = options;
  const running: Running[] = [];
  const undo: Program[] = [];
  /** Those that the others don't need. Each settles when everything stops, or when it isn't tried again. */
  const asides: Promise<void>[] = [];
  const off = new Set<string>();
  /** Settles when a lasting program ends by itself, or when everything was asked to stop. */
  const over = Promise.withResolvers<Error | "stop">();
  const stop = () => over.resolve("stop");
  if (signal.aborted) stop();
  signal.addEventListener("abort", stop, { once: true });

  const start = (program: Program): Running & { readonly ready: Promise<"ready"> } => {
    const [file, ...args] = program.command;
    const { cwd, env } = program;
    // A group of its own: Ctrl-C in the terminal reaches only this process, which then stops the others in order.
    const child = spawn(file, args, { cwd, env, detached: true, stdio: ["ignore", "pipe", "pipe"] });
    const ready = Promise.withResolvers<"ready">();
    let message = "";
    let other = "";
    for (const stream of [child.stdout, child.stderr])
      createInterface({ input: stream }).on("line", (line) => {
        report(`[${program.name}] ${line}`);
        if (!NOT_THE_MESSAGE.test(line)) message = line;
        else other = line.trim() || other;
        if (program.ready?.test(line)) {
          ready.resolve("ready");
          // Whatever ends the program later, that it was ready is not the reason.
          message = "";
          other = "";
        }
      });
    const drained = new Promise<void>((resolve) => child.once("close", () => resolve()));
    const ended = once(child, "exit").then(
      async ([code, by]) => {
        // What it started may live on and hold its output open, which would hide that the program itself is gone.
        send(child, "SIGKILL");
        const limit = timer(DRAIN_MS);
        await Promise.race([drained, limit.done]);
        limit.clear();
        child.stdout.destroy();
        child.stderr.destroy();
        if (code === 0) return done;
        // The reason is usually the last thing a program says, and may be far up among the others' lines by now.
        const reason = message || other;
        return `${code === null ? `was stopped by ${by}` : `ended with exit code ${code}`}${reason && `: ${reason}`}`;
      },
      (error: Error) => `could not start: ${error.message}`,
    );
    return { program, child, ended, ready: ready.promise };
  };

  const end = async ({ program, child, ended }: Running): Promise<void> => {
    send(child, "SIGTERM");
    const limit = timer(stopWithinMs);
    if ((await Promise.race([ended, limit.done])) === "late") {
      report(`${program.name} did not stop in ${stopWithinMs / 1000} s and is killed`);
      send(child, "SIGKILL");
      await ended;
    }
    limit.clear();
    // Something the program started may have outlived it.
    send(child, "SIGKILL");
  };

  let saved = Promise.resolve();
  /** Tells what runs, with the one that was just started. One after the other, so that the last list is the newest. */
  const record = (started: Running): Promise<void> => {
    const told = saved.then(() => {
      const all = [...new Set([...running, started])];
      const known = all.map(({ program: { name }, child }) => ({ name, pid: child.pid ?? 0 }));
      return options.running?.(known.filter(({ pid }) => pid > 0));
    });
    saved = told.catch(() => {});
    return told;
  };

  /** Starts one program and waits until it is ready, or done. Gives the reason when everything has to stop instead. */
  const bring = async (program: Program): Promise<Stopped | undefined> => {
    if (program.undo !== undefined) undo.push(program);
    const { name, withinMs = 60_000 } = program;
    const started = start(program);
    try {
      await record(started);
    } catch (error) {
      // Nobody else knows of it yet.
      await end(started);
      throw error;
    }
    const limit = timer(withinMs);
    const first = await Promise.race([started.ended, started.ready, limit.done, over.promise]);
    limit.clear();
    if (first === (program.ready === undefined ? done : "ready")) {
      if (program.ready !== undefined) {
        running.push(started);
        void started.ended.then((how) => over.resolve(new Error(`${name} ${how}`)));
      }
      return undefined;
    }
    await end(started);
    if (program.maySitOut && started.child.exitCode === SITS_OUT) return "sits out";
    if (typeof first !== "string" || first === "stop") return first;
    return new Error(`${name} ${first === "late" ? `was not ready in ${withinMs / 1000} s` : first}`);
  };

  /** One life of a program that the others don't need. Gives why it is gone, or `stop` when everything stops. */
  const live = async (program: Program, up: () => void): Promise<string> => {
    const { name, withinMs = 60_000 } = program;
    const started = start(program);
    // It counts as running from its first moment, so a stop always finds it.
    running.push(started);
    const limit = timer(withinMs);
    const stopped = over.promise.then(() => "stop" as const);
    const told = record(started).then(
      () => started.ready,
      (error: unknown) => `could not be recorded: ${error instanceof Error ? error.message : String(error)}`,
    );
    const first = await Promise.race([started.ended, told, limit.done, stopped]);
    limit.clear();
    if (first === "ready") {
      up();
      off.delete(name);
    }
    const why = first === "ready" ? await Promise.race([started.ended, stopped]) : first;
    if (why === "stop") return why;
    await end(started);
    running.splice(running.indexOf(started), 1);
    return why === "late" ? `was not ready in ${withinMs / 1000} s` : why;
  };

  /** Keeps such a program running as well as it can. Resolves once it was ready or failed for the first time. */
  const keep = (program: Program, back: string): Promise<void> => {
    const { name } = program;
    const tried = Promise.withResolvers<void>();
    const all = async () => {
      for (const pause of [...againAfterMs, undefined]) {
        const why = await live(program, tried.resolve);
        if (why === "stop") break;
        off.add(name);
        report(
          pause === undefined
            ? `${name} ${why}. It stays off, and everything else goes on. ${back}`
            : `${name} ${why}. Everything else goes on. It is started again in ${pause / 1000} s`,
        );
        tried.resolve();
        if (pause === undefined) break;
        const wait = timer(pause);
        const next = await Promise.race([wait.done, over.promise]);
        wait.clear();
        if (next !== "late") break;
        report(`Starting ${name} again`);
      }
      tried.resolve();
    };
    asides.push(all());
    return tried.promise;
  };

  const run = async (): Promise<Error | "stop"> => {
    for (const program of programs) {
      report(`Starting ${program.name}`);
      if (program.aside !== undefined) {
        await keep(program, program.aside);
        // Nothing more is started when everything was to stop in the meantime.
        const stopped = await Promise.race([over.promise, undefined]);
        if (stopped !== undefined) return stopped;
        continue;
      }
      const stopped = await bring(program);
      if (stopped === "sits out") {
        options.onReady?.(program.name, [...off]);
        return over.promise;
      }
      if (stopped !== undefined) return stopped;
    }
    options.onReady?.(undefined, [...off]);
    return over.promise;
  };

  try {
    const why = await run();
    if (why !== "stop") throw why;
  } finally {
    signal.removeEventListener("abort", stop);
    // Nothing is started again from here on.
    stop();
    await Promise.all(asides);
    for (const each of running.toReversed()) {
      report(`Stopping ${each.program.name}`);
      await end(each);
    }
    for (const { name, cwd, env, undo: command } of undo.toReversed()) {
      if (command === undefined) continue;
      report(`Undoing ${name}`);
      const { child, ended } = start({ name, cwd, env, command });
      const limit = timer(undoWithinMs);
      let result = await Promise.race([ended, limit.done]);
      limit.clear();
      if (result === "late") {
        send(child, "SIGKILL");
        await ended;
        result = `was not done in ${undoWithinMs / 1000} s`;
      }
      if (result !== done) report(`${name} could not be undone: it ${result}`);
    }
  }
}
