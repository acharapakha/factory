// Starts programs in stages, keeps them running and stops them in the opposite order.

import { AsyncLocalStorage } from "node:async_hooks";
import { spawn } from "node:child_process";
import { type EventEmitter, once } from "node:events";
import { createInterface } from "node:readline";
import type { Readable, Writable } from "node:stream";

export interface Program {
  readonly name: string;
  /** A worker and runner with the same project stop together if either fails. */
  readonly project?: string;
  /** Release what only this process was allowed to use, even on an unexpected exit. */
  readonly onExit?: () => void;
  readonly command: readonly [file: string, ...args: string[]];
  readonly cwd: string;
  /** The whole environment. Nothing is inherited. */
  readonly env: Readonly<Record<string, string>>;
  /**
   * The line that says a lasting program is ready. A program without one is a step: it has to end with exit code 0
   * before the next starts.
   */
  readonly ready?: RegExp;
  /** Checks a required program after its ready line, within the same limit. Gives what is wrong, if anything. */
  readonly answers?: (line: string) => Promise<string | undefined>;
  readonly onLine?: (line: string) => void;
  /**
   * Allows exit 75 before readiness when there is nothing to serve. With true, skip the rest of startup.
   * With "continue", go on to the next program. In both cases the programs already running stay up.
   */
  readonly maySitOut?: boolean | "continue";
  /** A failed setup command uses exit 1. Its peers can still start. */
  readonly sitOutCode?: 1;
  /**
   * For a lasting program that the others don't need: how to get it back. When it fails or ends, the others go on. It is
   * started again a few times, and then this is said.
   */
  readonly aside?: string;
  /** What takes a step back when everything stops. It also runs when the step failed half-way. */
  readonly undo?: readonly [file: string, ...args: string[]];
  /** How long it may take to be ready, or done. Default: a minute. */
  readonly withinMs?: number;
  /** Grace period for a lasting program that must finish an external write. */
  readonly stopWithinMs?: number;
}

export interface StartupProgress {
  /** The first matching readiness line from each required program that became ready, in startup order. */
  readonly ready: readonly { readonly name: string; readonly line: string }[];
  /** Programs that opted out before readiness, in startup order. */
  readonly satOut: readonly string[];
}

/** Plans the next group once all earlier programs are ready, done, or have opted out. */
export type ProgramStage = (progress: StartupProgress) => readonly Program[] | Promise<readonly Program[]>;

/** How a project's start ended. Unless it is `ready`, nothing of the project runs once this is told. */
export type ProjectStart =
  /** Every program is ready or done. Has the readiness lines, in order. */
  | { readonly is: "ready"; readonly lines: StartupProgress["ready"] }
  /** One of its programs failed, or the project was ended meanwhile. The other projects go on. */
  | { readonly is: "failed"; readonly reason: string }
  /** Nothing was started: another project's start is under way, or this project runs or starts already. */
  | { readonly is: "refused"; readonly because: "busy" | "running" }
  /** Everything stops, for a reason that isn't this project's. */
  | { readonly is: "stopped" };

/**
 * Starts and ends single projects while everything else runs. A project is in one of these states:
 *
 *     down     --start--> starting
 *     starting --all ready--> up            --only steps, all done--> down
 *     starting --a program fails, end--> ending
 *     up       --a program fails, end--> ending
 *     ending   --all gone--> down           --start--> starting, which first waits until all are gone
 *
 * One project starts at a time, and a second start is refused. When everything stops, a start under way ends first.
 */
export interface Projects {
  /**
   * Starts the programs one after another, all as part of this project. To opt out counts as a failure here, and
   * `onProjectFailure` is only called for what fails after `ready`. An empty name, an aside or an undo is an error.
   */
  start(project: string, programs: readonly Program[]): Promise<ProjectStart>;
  /**
   * Ends the project's programs, the last one first, and resolves when they are gone. `onProjectFailure` isn't called.
   * False if none ran under this project, or if everything stops anyway.
   */
  end(project: string): Promise<boolean>;
}

export interface Supervision {
  readonly programs: readonly (Program | ProgramStage)[];
  /** Aborted when everything should stop. */
  readonly signal: AbortSignal;
  readonly report: (line: string) => void;
  /**
   * Called with everything that runs, as soon as a program is started. The next step waits for its answer.
   * Calling `projects.end` here for the project being started rejects because it would wait for this callback.
   */
  readonly running?: (programs: readonly { readonly name: string; readonly pid: number }[]) => void | Promise<void>;
  /** Recheck a cancellable start before each program and before declaring readiness. */
  readonly continueStartup?: () => boolean;
  /** With the name of the program that cut startup short, if one did, and of the asides and opt-outs that are off. */
  readonly onReady?: (without: string | undefined, off: readonly string[], projects: Projects) => void;
  /** Called before tearing down the programs still running, even if startup failed. Teardown waits for its answer. */
  readonly onStopping?: () => void | Promise<void>;
  /** Withdraw the project before stopping its partner. Return true while another project still needs the services. */
  readonly onProjectFailure?: (id: string) => boolean;
  readonly stopWithinMs?: number;
  /** How long an undo command may take before it is killed. Default: 2 min. */
  readonly undoWithinMs?: number;
  /** The pauses before a program that the others don't need is started again. Default: 5 s, 30 s and 2 min. */
  readonly againAfterMs?: readonly number[];
}

interface Running {
  readonly program: Program;
  readonly child: ProcessHandle;
  readonly ended: Promise<string>;
}
type Ready = StartupProgress["ready"][number];
type Stopped = Error | "stop";

const done = "ended with exit code 0";
const SITS_OUT = 75;
/**
 * Holds a program back until its PID is on record. If this process dies before that, the pipe closes and the shell
 * ends without starting anything. Then the program replaces the shell, so the PID stays.
 */
const HELD = ["/bin/sh", "-c", 'read -r go && exec "$@" </dev/null', "held"] as const;
/** For the last lines of a program that has ended. */
const DRAIN_MS = 2_000;
export const DEFAULT_STOP_WITHIN_MS = 20_000;

/** Lines of Node that aren't the message of an error: its stack, its values, Node's version and warnings. */
const NOT_THE_MESSAGE = /^(\s|[}\]]|$|Node\.js v|\(node:|\(Use `node)/;

/** Signals the program and what it started. A group that is gone is what we want. */
function signalGroup(child: ProcessHandle, signal: NodeJS.Signals): void {
  try {
    if (child.pid !== undefined) process.kill(-child.pid, signal);
  } catch {
    // It ended in the meantime.
  }
}

function deadline(ms: number): { readonly done: Promise<"late">; clear(): void } {
  const { promise, resolve } = Promise.withResolvers<"late">();
  const handle = setTimeout(() => resolve("late"), ms);
  return { done: promise, clear: () => clearTimeout(handle) };
}

interface ProcessHandle extends EventEmitter {
  readonly pid?: number | undefined;
  readonly exitCode: number | null;
  readonly stdin: Writable;
  readonly stdout: Readable;
  readonly stderr: Readable;
}

function startHeld(program: Program) {
  const { cwd, env } = program;
  // A group of its own: Ctrl-C in the terminal reaches only this process, which then stops the others in order.
  return spawn(HELD[0], [...HELD.slice(1), ...program.command], {
    cwd,
    env,
    detached: true,
    stdio: ["pipe", "pipe", "pipe"],
  });
}

export interface SupervisorSystem {
  start(program: Program): ProcessHandle;
  send: typeof signalGroup;
  timer: typeof deadline;
}

const host: SupervisorSystem = { start: startHeld, send: signalGroup, timer: deadline };

/**
 * Runs until `signal` is aborted, and then resolves. When a program fails or ends by itself, everything stops too and
 * the promise rejects with that program's name, unless it is one that the others don't need. Either way nothing it started is left when it settles.
 */
export async function supervise(options: Supervision, system: SupervisorSystem = host): Promise<void> {
  const { send, timer } = system;
  const { programs, signal, report, againAfterMs = [5_000, 30_000, 120_000] } = options;
  const { undoWithinMs = 120_000 } = options;
  // A program leaves active when teardown takes charge of it, but stays in the PID record until it exits.
  const active = new Set<Running>();
  const inventory = new Map<ProcessHandle, { name: string; pid: number }>();
  const undo: Program[] = [];
  /** Independent programs and the partners of failed programs still stopping. */
  const background: Promise<void>[] = [];
  const off = new Set<string>();
  const ready: Ready[] = [];
  const satOut: string[] = [];
  /** Settles when a lasting program ends by itself, or when everything was asked to stop. */
  const over = Promise.withResolvers<Stopped>();
  let stopping: Stopped | undefined;
  let tearingDown = false;
  const finish = (why: Stopped) => {
    stopping ??= why;
    over.resolve(why);
  };
  const stop = () => finish("stop");
  if (signal.aborted) stop();
  signal.addEventListener("abort", stop, { once: true });

  const start = (program: Program): Running & { readonly ready: Promise<Pick<Ready, "line">>; letGo(): void } => {
    const child = system.start(program);
    // It can end before it is let go.
    child.stdin.on("error", () => {});
    if (child.pid !== undefined) inventory.set(child, { name: program.name, pid: child.pid });
    const ready = Promise.withResolvers<Pick<Ready, "line">>();
    let message = "";
    let other = "";
    for (const stream of [child.stdout, child.stderr])
      createInterface({ input: stream }).on("line", (line) => {
        report(`[${program.name}] ${line}`);
        program.onLine?.(line);
        if (!NOT_THE_MESSAGE.test(line)) message = line;
        else other = line.trim() || other;
        if (program.ready?.test(line)) {
          ready.resolve({ line });
          // Whatever ends the program later, that it was ready is not the reason.
          message = "";
          other = "";
        }
      });
    const drained = new Promise<void>((resolve) => child.once("close", () => resolve()));
    const ended = once(child, "exit").then(
      async ([code, by]) => {
        inventory.delete(child);
        // What it started may live on and hold its output open, which would hide that the program itself is gone.
        send(child, "SIGKILL");
        try {
          program.onExit?.();
        } catch (error) {
          finish(error instanceof Error ? error : new Error(String(error)));
        }
        const limit = timer(DRAIN_MS);
        await Promise.race([drained, limit.done]);
        limit.clear();
        child.stdout.destroy();
        child.stderr.destroy();
        if (code === 0) return done;
        // The reason is usually the last thing a program says, and may be far up among the others' lines by now.
        const reason = message || other;
        // What the shell answers if there is no such program, or none that it may run.
        if (code === 127 || code === 126) return `could not start: ${reason}`;
        return `${code === null ? `was stopped by ${by}` : `ended with exit code ${code}`}${reason && `: ${reason}`}`;
      },
      (error: Error) => {
        inventory.delete(child);
        return `could not start: ${error.message}`;
      },
    );
    return { program, child, ended, ready: ready.promise, letGo: () => child.stdin.end("go\n") };
  };

  /** A stop can come while its PID is being recorded. Then it ends without having done anything. */
  const mayRun = (started: Running) => !stopping && active.has(started);

  const end = async ({ program, child, ended }: Running): Promise<void> => {
    if (!inventory.has(child)) {
      await ended;
      return;
    }
    send(child, "SIGTERM");
    const grace = options.stopWithinMs ?? program.stopWithinMs ?? DEFAULT_STOP_WITHIN_MS;
    const limit = timer(grace);
    if ((await Promise.race([ended, limit.done])) === "late") {
      report(`${program.name} did not stop in ${grace / 1000} s and is killed`);
      send(child, "SIGKILL");
      await ended;
    }
    limit.clear();
    // Something the program started may have outlived it.
    send(child, "SIGKILL");
  };

  let saved = Promise.resolve();
  const recording = new AsyncLocalStorage<{ pending: boolean }>();
  /** Tells what runs, with the one that was just started. One after the other, so that the last list is the newest. */
  const record = (): Promise<void> => {
    const told = saved.then(async () => {
      const current = { pending: true };
      try {
        await recording.run(current, () => options.running?.([...inventory.values()]));
      } finally {
        current.pending = false;
      }
    });
    saved = told.catch(() => {});
    return told;
  };

  /** Projects that failed or were ended, until they start again. `gone` settles when their programs have ended. */
  const withdrawn = new Map<string, { readonly reason: string; readonly gone: Promise<void> }>();
  /** The one project that starts while everything else runs. */
  let adding: { readonly project: string; readonly settled: Promise<ProjectStart> } | undefined;

  const members = (project: string) => [...active].filter(({ program }) => program.project === project);
  /** One teardown owns the whole project, including a program still waiting for readiness. */
  const withdraw = (project: string, reason: string) => {
    const its = members(project).reverse();
    for (const each of its) active.delete(each);
    const gone = (async () => {
      for (const each of its) await end(each);
    })();
    withdrawn.set(project, { reason, gone });
    background.push(gone);
    return gone;
  };

  const fail = (started: Running, error: Error) => {
    const { project } = started.program;
    if (stopping || (project && withdrawn.has(project))) return;
    if (!project) return finish(error);
    // A project that never became ready serves nothing yet, so its failure is only the answer to its start.
    if (adding?.project !== project) {
      try {
        if (!options.onProjectFailure?.(project)) return finish(error);
        // The callback may have ended this project and even requested a restart.
        if (stopping || !active.has(started)) return;
      } catch (cause) {
        return finish(cause instanceof Error ? cause : error);
      }
    }
    withdraw(project, error.message);
    report(`${error.message}. Project ${project} stopped.`);
  };

  /** Starts one required program and records its readiness or opt-out. `lines` is given for a project added later. */
  const bring = async (program: Program, lines?: Ready[]): Promise<Stopped | "sits out" | undefined> => {
    if (program.undo !== undefined) undo.push(program);
    const { name, project, withinMs = 60_000 } = program;
    const started = start(program);
    // Its partner can fail before this program announces readiness.
    active.add(started);
    const { answers } = program;
    const usable = answers ? started.ready.then(async (said) => (await answers(said.line)) ?? said) : started.ready;
    // Keep the first result even if the program exits while its PID is being recorded.
    const outcome = Promise.race([started.ended, usable]);
    try {
      await record();
    } catch (error) {
      if (!lines) finish(error instanceof Error ? error : new Error(String(error)));
      throw error;
    }
    if (mayRun(started)) started.letGo();
    const limit = timer(withinMs);
    const first = await Promise.race([over.promise, outcome, limit.done]);
    limit.clear();
    if (project && withdrawn.has(project)) return stopping;
    if (typeof first === "object" && !(first instanceof Error)) {
      if (!inventory.has(started.child)) {
        const how = await started.ended;
        fail(started, new Error(`${name} ${how}`));
        return stopping;
      }
      (lines ?? ready).push({ name, line: first.line });
      void started.ended.then((how) => {
        // One that was taken off the list was ended on purpose, and its project may be starting again by now.
        if (active.has(started)) fail(started, new Error(`${name} ${how}`));
      });
      return undefined;
    }
    if (program.ready === undefined && first === done) {
      active.delete(started);
      return undefined;
    }
    if (typeof first !== "string" || first === "stop") return first;
    if (first !== "late" && program.maySitOut && started.child.exitCode === (program.sitOutCode ?? SITS_OUT)) {
      active.delete(started);
      satOut.push(name);
      if (program.maySitOut === "continue") report(`${name} ${first}. Startup continues.`);
      return "sits out";
    }
    const error = new Error(`${name} ${first === "late" ? `was not ready in ${withinMs / 1000} s` : first}`);
    fail(started, error);
    return stopping;
  };

  /** One life of a program that the others don't need. Gives why it is gone, or `stop` when everything stops. */
  const live = async (program: Program, up: () => void): Promise<string> => {
    const { name, withinMs = 60_000 } = program;
    const started = start(program);
    // It counts as running from its first moment, so a stop always finds it.
    active.add(started);
    const limit = timer(withinMs);
    const stopped = over.promise.then(() => "stop" as const);
    const told = record().then(
      () => {
        if (mayRun(started)) started.letGo();
        return started.ready;
      },
      (error: unknown) => `could not be recorded: ${error instanceof Error ? error.message : String(error)}`,
    );
    const first = await Promise.race([started.ended, told, limit.done, stopped]);
    limit.clear();
    if (typeof first !== "string") {
      up();
      off.delete(name);
    }
    const why = typeof first === "string" ? first : await Promise.race([started.ended, stopped]);
    if (why === "stop") return why;
    await end(started);
    active.delete(started);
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
    background.push(all());
    return tried.promise;
  };

  const add = async (project: string, programs: readonly Program[]): Promise<ProjectStart> => {
    const lines: Ready[] = [];
    const before = withdrawn.get(project);
    withdrawn.delete(project);
    try {
      await before?.gone;
      for (const program of programs) {
        if (stopping || withdrawn.has(project)) break;
        report(`Starting ${program.name}`);
        if (stopping || withdrawn.has(project)) break;
        await bring({ ...program, project, maySitOut: false }, lines);
      }
    } catch (error) {
      if (!stopping && !withdrawn.has(project))
        withdraw(project, error instanceof Error ? error.message : String(error));
    }
    // Exit precedes the last lines of output. Let the exit handler report the reason before deciding readiness.
    const exited = members(project).find(({ child }) => !inventory.has(child));
    if (exited) await exited.ended;
    const failure = withdrawn.get(project);
    if (failure) await failure.gone;
    else if (stopping) await withdraw(project, "The factory stopped.");
    adding = undefined;
    if (failure) return { is: "failed", reason: failure.reason };
    return stopping ? { is: "stopped" } : { is: "ready", lines };
  };

  const projects: Projects = {
    start: async (project, programs) => {
      if (!project) throw new Error("A project name is required.");
      if (programs.some(({ aside, undo }) => aside !== undefined || undo !== undefined))
        throw new Error("A program of a project that starts later can't be an aside or have an undo.");
      if (stopping) return { is: "stopped" };
      if (adding && adding.project !== project) return { is: "refused", because: "busy" };
      if (adding || members(project).length) return { is: "refused", because: "running" };
      const { promise: settled, resolve } = Promise.withResolvers<ProjectStart>();
      adding = { project, settled };
      // Everything that stops waits for this first, so the newest program ends before those it relies on.
      background.push(settled.then(() => {}));
      resolve(add(project, programs));
      return settled;
    },
    end: async (project) => {
      if (!project) throw new Error("A project name is required.");
      const starts = adding?.project === project ? adding.settled : undefined;
      if (starts && recording.getStore()?.pending)
        throw new Error(`Cannot end project ${project} from the running callback while it starts.`);
      const its = members(project);
      const ends = !stopping && !withdrawn.has(project) && (starts !== undefined || its.length > 0);
      const gone = ends ? withdraw(project, "The project was ended.") : withdrawn.get(project)?.gone;
      if (ends) report(`Stopping project ${project}`);
      if (gone) await gone;
      else if (stopping && !starts && its.length) {
        // The stopping hook may itself be waiting for us. Once shutdown owns the programs, only wait.
        if (tearingDown) await Promise.all(its.map(({ ended }) => ended));
        else await withdraw(project, "The factory stopped.");
      }
      if (starts) await starts;
      return ends;
    },
  };

  const interrupted = () => {
    if (!stopping && options.continueStartup?.() === false) stop();
    return stopping;
  };

  const run = async (): Promise<Stopped> => {
    for (const entry of programs) {
      if (stopping !== undefined) return stopping;
      const stage = typeof entry === "function" ? await entry({ ready: [...ready], satOut: [...satOut] }) : [entry];
      for (const program of stage) {
        const cancelled = interrupted();
        if (cancelled) return cancelled;
        if (program.project && withdrawn.has(program.project)) continue;
        report(`Starting ${program.name}`);
        if (program.aside !== undefined) {
          await keep(program, program.aside);
          continue;
        }
        const stopped = await bring(program);
        if (stopped === "sits out") {
          if (program.maySitOut === "continue") {
            off.add(program.name);
            continue;
          }
          const ended = interrupted();
          if (ended) return ended;
          options.onReady?.(program.name, [...off], projects);
          return over.promise;
        }
        if (stopped !== undefined) return stopped;
      }
    }
    const ended = interrupted();
    if (ended) return ended;
    options.onReady?.(undefined, [...off], projects);
    return over.promise;
  };

  const shutdown = async (): Promise<void> => {
    while (background.length) await Promise.all(background.splice(0));
    tearingDown = true;
    for (const each of [...active].reverse()) {
      report(`Stopping ${each.program.name}`);
      await end(each);
    }
    for (const { name, cwd, env, undo: command } of undo.toReversed()) {
      if (command === undefined) continue;
      report(`Undoing ${name}`);
      const { child, ended, letGo } = start({ name, cwd, env, command });
      letGo();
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
  };

  let failure: { error: unknown } | undefined;
  try {
    const why = await run();
    if (why !== "stop") failure = { error: why };
  } catch (error) {
    failure = { error };
  }
  signal.removeEventListener("abort", stop);
  // Nothing is started again from here on.
  stop();
  try {
    await options.onStopping?.();
  } catch (error) {
    if (!failure) throw error;
    report(`onStopping failed: ${error instanceof Error ? error.message : String(error)}`);
  } finally {
    await shutdown();
  }
  if (failure) throw failure.error;
}
