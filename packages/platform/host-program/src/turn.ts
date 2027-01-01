// One turn of a program. The `host_session` machine decides what may happen when; this file carries it out.

import {
  HOST_SESSION_INITIAL,
  type HostSessionEventType,
  type HostSessionTag,
  hostSessionStep,
} from "./machines/host_session.generated.ts";
import { type ErrorClass, HostProblem, isLeftBehind, OutputProblem, Untracked } from "./problem.ts";
import { type Command, launch, type Running, settles } from "./process.ts";
import { type RunFolder, removeFolder } from "./settings.ts";

/** How long the program may take to exit after its result. */
const EXIT_MS = 5_000;
/** How long everything before the start may take, the run token included. */
const PREPARE_MS = 60_000;
/** Longest turn. Hosts set shorter deadlines; this one ends a turn that nobody watches. */
const TURN_MS = 24 * 60 * 60 * 1000;

export interface Failure {
  readonly type: "error";
  readonly errorClass: ErrorClass;
  readonly detail: string;
}
/** The last event of a turn. */
export type Ended =
  | Failure
  | { readonly type: "turn.completed"; readonly stopReason: "end" }
  | {
      readonly type: "turn.limit";
      readonly kind: "rate" | "quota";
      readonly resetsAt: string | null;
      readonly detail: string;
    };

export const failure = (errorClass: ErrorClass, detail: string): Failure => ({ type: "error", errorClass, detail });

export interface TurnInput {
  readonly sequence: number;
  readonly batch: unknown;
  readonly objective: { readonly text: string };
  readonly messages: readonly { readonly id: unknown; readonly labels: unknown; readonly body: string }[];
  readonly possiblySeen: boolean;
  readonly abandoned?: readonly unknown[];
  readonly outputSchema?: unknown;
}

/** The running program, and where its turn stands. */
export interface Reading {
  readonly running: Running;
  /** After a stop the lines are read to the end, but give nothing. */
  readonly state: HostSessionTag;
  /** The writer was asked to yield. Keep validating frames through EOF. */
  readonly pausing: boolean;
  /** The program named its session. */
  started(): void;
  /** Refuses a line that comes before the start or after the result. */
  expectOpen(): void;
  /** The program gave its result. It then has to end by itself. */
  finished(): void;
}

export interface TurnPlan<P, E> {
  readonly launch?: typeof launch;
  /**
   * Does everything before the start. It passes the folder to `keep` once it is there. Work that starts a process or
   * reads files goes through `stoppable`, and a wait for somebody else through `within`.
   */
  prepare(
    signal: AbortSignal,
    keep: (folder: RunFolder) => void,
  ): Promise<{ command: Omit<Command, "input">; program: P }>;
  /** The task on standard input, from parts whose first has a fixed beginning. No text of a ticket stands first. */
  format(parts: readonly string[]): string;
  /** The turn's events. Returns how the turn ended by its output alone. */
  read(reading: Reading, program: P): AsyncGenerator<E, Ended>;
}

export type Stop = "stop" | "cancel" | "fence" | "deadline" | "closed" | "turn_time";

export interface TurnHandle<E> {
  turn(input: TurnInput): AsyncGenerator<E | Ended>;
  interrupt(reason: Stop): Promise<void>;
  pauseForRemark(): boolean;
  close(): Promise<void>;
  /** The start of the program was never tried, so nothing of the input can have left. */
  unsent(): boolean;
  /** The program ran, and its output was not read to the end or a line of it was not understood. */
  unread(): boolean;
  processInfo(): ReturnType<NonNullable<Running["processInfo"]>> | undefined;
}

const ended = () => new OutputProblem("transient", "preparation_ended");

/** Waits for `work` that ends by itself at the signal, so that nothing of it is left when the turn ends. */
export async function stoppable<T>(work: Promise<T>, signal: AbortSignal): Promise<T> {
  try {
    const result = await work;
    if (!signal.aborted) return result;
  } catch (error) {
    if (!signal.aborted || isLeftBehind(error)) throw error;
  }
  throw ended();
}

/** Waits for `work`, but not longer than the host or the time limit allows. A late answer is dropped. */
export async function within<T>(work: Promise<T>, signal: AbortSignal): Promise<T> {
  const gone = Promise.withResolvers<never>();
  const abort = () => gone.reject(ended());
  signal.addEventListener("abort", abort, { once: true });
  if (signal.aborted) abort();
  try {
    return await Promise.race([work, gone.promise]);
  } finally {
    signal.removeEventListener("abort", abort);
  }
}

/** Only the remote wait can be dropped. A local check before release must finish cleaning up. */
export async function receiveToken(
  wait: Promise<string | (() => Promise<string>)>,
  signal: AbortSignal,
): Promise<string> {
  const release = await within(wait, signal);
  signal.throwIfAborted();
  return typeof release === "string" ? release : release();
}

function presentation(input: TurnInput): readonly string[] {
  const seen = input.possiblySeen
    ? " You may already have seen this input. Check what is done before you repeat it."
    : "";
  return [
    `Turn ${input.sequence}, batch ${JSON.stringify(input.batch)}.${seen}`,
    ...(input.abandoned?.length ? [`Requests given up earlier: ${JSON.stringify(input.abandoned)}`] : []),
    `Objective:\n${input.objective.text}`,
    ...input.messages.map(
      (message) => `Message ${JSON.stringify(message.id)}, labels ${JSON.stringify(message.labels)}:\n${message.body}`,
    ),
  ];
}

class Turn<P, E> {
  #state: HostSessionTag = HOST_SESSION_INITIAL;
  #running: Running | undefined;
  processInfo() {
    if (this.#state !== "opening" && this.#state !== "streaming") return undefined;
    return this.#running?.processInfo?.();
  }
  /** Set before the start: one that fails may still have sent the input. */
  #tried = false;
  #unread = false;
  #pausing = false;

  pauseForRemark(): boolean {
    if (this.#state !== "streaming" || this.#pausing) return false;
    this.#pausing = this.#running?.requestPause?.() === true;
    return this.#pausing;
  }
  #folder: RunFolder | undefined;
  #stopped: Stop | undefined;
  #nothingLeft: Promise<void> | undefined;
  /** What a short question or an escaped process left outside this handle's reach. */
  #left: HostProblem | undefined;
  readonly #preparing = new AbortController();
  /** Starts with the result: whether the program then ended by itself. If not, it is stopped. */
  #ending: Promise<boolean> | undefined;
  readonly #plan: TurnPlan<P, E>;
  /** Settles when the turn has left no process and no folder. */
  readonly #cleaned = Promise.withResolvers<void>();

  constructor(plan: TurnPlan<P, E>) {
    this.#plan = plan;
    this.#cleaned.promise.catch(() => {});
  }

  /** Moves the machine. False when the event doesn't fit the state, which then stays. */
  #step(event: HostSessionEventType, clean = false): boolean {
    const next = hostSessionStep(this.#state, event, () => clean);
    if (next === null) return false;
    this.#state = next.to;
    return true;
  }

  unsent(): boolean {
    return !this.#tried;
  }

  unread(): boolean {
    return this.#unread || this.#running?.unread?.() === true;
  }

  stop(reason: Stop): Promise<void> {
    const unused = this.#state === "prepared";
    if (this.#step("stop")) {
      this.#stopped ??= reason;
      this.#preparing.abort();
      if (unused) this.#cleaned.resolve();
    }
    // A paused reader need not finish. Only preparation can still acquire a new resource.
    if (this.#running || this.#state === "failed") return this.#leaveNothing(this.#running);
    return this.#cleaned.promise;
  }

  /** Share an attempt and never remove a later turn's folder after a successful removal. */
  #leaveNothing(running: Running | undefined): Promise<void> {
    this.#nothingLeft ??= (async () => {
      const folder = this.#folder;
      const left: unknown[] = [];
      // One step that fails doesn't keep the next from its work.
      for (const step of [
        () => running?.stop(),
        async () => {
          if (folder) await removeFolder(folder);
          this.#folder = undefined;
        },
      ])
        try {
          await step();
        } catch (error) {
          // Losing the watcher fails the turn, but leaves nothing once the group is gone.
          if (!(error instanceof HostProblem && error.reason === "watcher_lost")) left.push(error);
        }
      if (left.length > 1) throw new HostProblem("fatal", "run_left_behind");
      if (left.length > 0) throw left[0];
      if (this.#left) throw new Untracked(this.#left.errorClass, this.#left.reason);
    })().catch((error: unknown) => {
      this.#nothingLeft = undefined;
      throw error;
    });
    return this.#nothingLeft;
  }

  async *run(input: TurnInput): AsyncGenerator<E | Ended> {
    if (!this.#step("turn")) {
      yield failure("fatal", this.#stopped === undefined ? "handle_used" : "handle_closed");
      return;
    }
    // What stays when the reader leaves early.
    let last: Ended = failure("transient", "reader_left");
    const late = setTimeout(() => void this.stop("turn_time").catch(() => {}), TURN_MS).unref();
    try {
      // A fixed answer shape would add a tool outside the configured list.
      if (input.outputSchema !== undefined) throw new HostProblem("fatal", "output_schema_unsupported");
      if (input.objective.text.trim() === "") throw new HostProblem("fatal", "objective_missing");
      const { program, running } = await this.#start(this.#plan.format(presentation(input)));
      last = yield* this.#plan.read(this.#reading(running), program);
    } catch (error) {
      this.#step("violation");
      this.#unread = this.#running !== undefined;
      const known = error instanceof OutputProblem || error instanceof HostProblem;
      last = known ? failure(error.errorClass, error.reason) : failure("fatal", "runtime_failed");
      if (isLeftBehind(error)) this.#left = error;
    } finally {
      clearTimeout(late);
      last = await this.#clean(last);
    }
    yield last;
  }

  async #start(input: string): Promise<{ readonly program: P; readonly running: Running }> {
    const signal = AbortSignal.any([this.#preparing.signal, AbortSignal.timeout(PREPARE_MS)]);
    const { command, program } = await this.#plan.prepare(signal, (folder) => {
      this.#folder = folder;
    });
    this.#tried = true;
    const running = await (this.#plan.launch ?? launch)({ ...command, input });
    this.#running = running;
    // A stop that came during the launch: `#clean` ends the program.
    if (!this.#step("launched")) throw new OutputProblem("transient", "launch_cancelled");
    return { program, running };
  }

  #reading(running: Running): Reading {
    const state = () => this.#state;
    const pausing = () => this.#pausing;
    return {
      running,
      get state() {
        return state();
      },
      get pausing() {
        return pausing();
      },
      started: () => {
        if (!this.#step("initialized")) throw new OutputProblem("adapter_incompatible", "second_start");
      },
      expectOpen: () => {
        if (this.#state === "streaming") return;
        const reason = this.#ending === undefined ? "frame_before_start" : "frame_after_result";
        throw new OutputProblem("adapter_incompatible", reason);
      },
      finished: () => {
        this.#step("result");
        this.#ending = settles(running.ended, EXIT_MS).then(async (byItself) => {
          if (!byItself) await running.stop().catch(() => {});
          return byItself;
        });
      },
    };
  }

  /** Ends the program and removes the folder. The exit has the last word on success. */
  async #clean(end: Ended): Promise<Ended> {
    let last = end;
    const running = this.#running;
    try {
      if (running === undefined) this.#step("refused");
      else {
        // A yield permits a signal exit after a completely read stream. An ordinary result still requires exit zero.
        const yielding =
          this.#pausing &&
          !this.#stopped &&
          !this.unread() &&
          (end.type === "turn.completed" || (end.type === "error" && end.detail === "paused_for_remark"));
        const byItself =
          this.#state === "settling" && (yielding || end.type === "turn.completed")
            ? (await this.#ending) === true
            : yielding && (await settles(running.ended, EXIT_MS));
        if (!byItself) await running.stop();
        const code = byItself ? await running.ended : undefined;
        this.#step("exited", code === 0);
        // After a requested pause, a reader can confirm EOF before the usual terminal frame.
        const interruptedExit = code === null || code === 130 || (code === 1 && end.type === "error");
        if (yielding && (code === 0 || interruptedExit)) last = failure("transient", "paused_for_remark");
        else if (
          yielding ||
          end.type === "turn.completed" ||
          (end.type === "error" && end.detail === "paused_for_remark")
        ) {
          if (this.#state !== "completed") last = failure("transient", "exit_mismatch");
        }
      }
    } catch (error) {
      this.#step("exited");
      last =
        error instanceof HostProblem ? failure(error.errorClass, error.reason) : failure("fatal", "runtime_failed");
    }
    try {
      await this.#leaveNothing(running);
      if (this.#left !== undefined) throw this.#left;
      this.#cleaned.resolve();
    } catch (error) {
      const left = error instanceof HostProblem ? error : new HostProblem("fatal", "run_left_behind");
      this.#cleaned.reject(left);
      return failure("fatal", left.reason);
    }
    // A program can end an interrupted turn with exit code 0. It is still an interrupted turn.
    if (this.#stopped === undefined || (last.type === "error" && last.errorClass !== "transient")) return last;
    return failure("transient", `interrupted_${this.#stopped}`);
  }
}

/** A handle for one turn. Nothing is started, written or sent before `turn` is read. */
export function openTurn<P, E>(plan: TurnPlan<P, E>): TurnHandle<E> {
  const turn = new Turn(plan);
  return {
    turn: (input) => turn.run(input),
    interrupt: (reason) => turn.stop(reason),
    pauseForRemark: () => turn.pauseForRemark(),
    close: () => turn.stop("closed"),
    unsent: () => turn.unsent(),
    unread: () => turn.unread(),
    processInfo: () => turn.processInfo(),
  };
}
