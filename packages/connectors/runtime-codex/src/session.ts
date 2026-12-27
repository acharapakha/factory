// One session handle: one turn of the program. The `codex_session` machine decides what may happen when; this
// file carries it out.

import type {
  InterruptReason,
  RuntimeErrorClass,
  RuntimeEvent,
  RuntimeValues,
  SessionHandle,
  SessionProfile,
  TurnInput,
} from "@acharapakha/factory-ports/worker-runtime";
import { RuntimeFault } from "@acharapakha/factory-ports/worker-runtime";
import { type Cause, type Frame, OutputProblem, RESOURCE_READERS, readFrames, readLines } from "./frames.ts";
import {
  CODEX_SESSION_INITIAL,
  type CodexSessionEventType,
  type CodexSessionTag,
  codexSessionStep,
} from "./machines/codex_session.generated.ts";
import { isLeftBehind, launch, type Running, settles } from "./process.ts";
import { checkUserRules, confirmProgram, type Program } from "./program.ts";
import {
  checkToken,
  createRunFolder,
  programArguments,
  type RunFolder,
  removeFolder,
  type ServerUrls,
  sessionEnvironment,
} from "./settings.ts";

/** How long the program may take to exit after its result. */
const EXIT_MS = 5_000;
/** How long everything before the start may take, the run token included. */
const PREPARE_MS = 60_000;
/** Longest turn. Hosts set shorter deadlines; this one ends a turn that nobody watches. */
const TURN_MS = 24 * 60 * 60 * 1000;

export interface SessionPlan {
  readonly profile: SessionProfile;
  readonly tools: readonly string[];
  /** Names that the check called as tools of the host, and that the program then refused. */
  readonly refusedNames: readonly string[];
  readonly runDir: string;
  /** Gives the program to start, or refuses when it isn't the one that was checked. */
  program(signal: AbortSignal): Promise<Program>;
  /** Refuses when the pass for this program was taken back in the meantime. Runs directly before the start. */
  stillChecked?(): void;
  readonly rules: string;
  readonly urls: ServerUrls;
  token(signal: AbortSignal): Promise<string>;
  /** The program used a tool it must not have. The check no longer holds. */
  onHostTool?(): void;
  /** Files that only the check puts into the work folder. */
  prepare?(folder: RunFolder): Promise<void>;
}

type Result = Extract<Frame, { kind: "completed" | "failed" }>;
type Event = RuntimeEvent<RuntimeValues>;

const failure = (errorClass: RuntimeErrorClass, detail: string): Event => ({ type: "error", errorClass, detail });

const FAILURES: Readonly<Record<Cause, Event>> = {
  // The program tells the reset only in words. The quota reading has it as a number.
  quota: { type: "turn.limit", kind: "quota", resetsAt: null, detail: "provider_limit" },
  rate: { type: "turn.limit", kind: "rate", resetsAt: null, detail: "provider_limit" },
  login: failure("auth", "login_refused"),
  provider: failure("transient", "provider_unavailable"),
  // A new session starts with an empty conversation.
  conversation: failure("transient", "conversation_too_long"),
  unknown: failure("transient", "turn_failed"),
};

/** Why the program ended without a single line. Its complaint is only compared, never kept. */
function refusedStart(complaint: string): Event {
  if (complaint.includes("required MCP servers failed to initialize"))
    return failure("transient", "tool_server_unavailable");
  if (/Unknown feature flag|unknown configuration field|unexpected argument/.test(complaint))
    return failure("adapter_incompatible", "start_settings_refused");
  return failure("transient", "output_ended_early");
}

/** The turn as text on standard input. The first line is fixed, so no text of a ticket stands first. */
function presentation<V extends RuntimeValues>(input: TurnInput<V>): string {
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
  ].join("\n\n");
}

type Stop = InterruptReason | "closed" | "turn_time";

class Turn {
  #state: CodexSessionTag = CODEX_SESSION_INITIAL;
  #running: Running | undefined;
  #folder: RunFolder | undefined;
  #stopped: Stop | undefined;
  #nothingLeft: Promise<void> | undefined;
  /** What a short question to the program left before the start. */
  #left: RuntimeFault | undefined;
  readonly #preparing = new AbortController();
  /** Starts with the result: whether the program then ended by itself. If not, it is stopped. */
  #ending: Promise<boolean> | undefined;
  readonly #plan: SessionPlan;
  /** Settles when the turn has left no process and no folder. */
  readonly #cleaned = Promise.withResolvers<void>();

  constructor(plan: SessionPlan) {
    this.#plan = plan;
    this.#cleaned.promise.catch(() => {});
  }

  /** Moves the machine. False when the event doesn't fit the state, which then stays. */
  #step(event: CodexSessionEventType, clean = false): boolean {
    const next = codexSessionStep(this.#state, event, () => clean);
    if (next === null) return false;
    this.#state = next.to;
    return true;
  }

  async stop(reason: Stop): Promise<void> {
    const unused = this.#state === "prepared";
    if (this.#step("stop")) {
      this.#stopped ??= reason;
      this.#preparing.abort();
      if (unused) this.#cleaned.resolve();
      // The reader may have paused, so this doesn't wait for it to get to the end.
      if (this.#running !== undefined) return this.#leaveNothing(this.#running);
    }
    return this.#cleaned.promise;
  }

  /** Runs once, so that it can't remove the folder of a later run in the same place. */
  #leaveNothing(running: Running | undefined): Promise<void> {
    this.#nothingLeft ??= (async () => {
      const folder = this.#folder;
      const left: unknown[] = [];
      // One step that fails doesn't keep the next from its work.
      for (const step of [() => running?.stop(), () => folder && removeFolder(folder.root)])
        try {
          await step();
        } catch (error) {
          left.push(error);
        }
      if (left.length > 1) throw new RuntimeFault("fatal", "run_left_behind");
      if (left.length > 0) throw left[0];
    })();
    return this.#nothingLeft;
  }

  /** Waits for `work` that ends by itself at the signal, so that nothing of it is left when the turn ends. */
  async #stoppable<T>(work: Promise<T>, signal: AbortSignal): Promise<T> {
    try {
      const result = await work;
      if (!signal.aborted) return result;
    } catch (error) {
      if (!signal.aborted || isLeftBehind(error)) throw error;
    }
    throw new OutputProblem("transient", "preparation_ended");
  }

  /** Waits for `work`, but not longer than the host or the time limit allows. A late answer is dropped. */
  async #within<T>(work: Promise<T>, signal: AbortSignal): Promise<T> {
    const gone = Promise.withResolvers<never>();
    const abort = () => gone.reject(new OutputProblem("transient", "preparation_ended"));
    signal.addEventListener("abort", abort, { once: true });
    if (signal.aborted) abort();
    try {
      return await Promise.race([work, gone.promise]);
    } finally {
      signal.removeEventListener("abort", abort);
    }
  }

  async *run(input: string | RuntimeFault): AsyncGenerator<Event> {
    if (!this.#step("turn")) {
      yield failure("fatal", this.#stopped === undefined ? "handle_used" : "handle_closed");
      return;
    }
    // What stays when the reader leaves early.
    let last = failure("transient", "reader_left");
    const late = setTimeout(() => void this.stop("turn_time").catch(() => {}), TURN_MS).unref();
    try {
      if (input instanceof RuntimeFault) throw input;
      const { program, running } = await this.#start(input);
      last = yield* this.#read(running, program);
    } catch (error) {
      this.#step("violation");
      last = this.#failed(error);
      if (isLeftBehind(error)) this.#left = error;
    } finally {
      clearTimeout(late);
      last = await this.#clean(last);
    }
    yield last;
  }

  async #start(input: string): Promise<{ readonly program: Program; readonly running: Running }> {
    const { profile, tools, urls, rules, runDir } = this.#plan;
    const signal = AbortSignal.any([this.#preparing.signal, AbortSignal.timeout(PREPARE_MS)]);
    const program = await this.#stoppable(this.#plan.program(signal), signal);
    await checkUserRules();
    const token = await this.#within(this.#plan.token(signal), signal);
    checkToken(token);
    const { base, catalogue } = program;
    const folder = await createRunFolder(runDir, { rules, base, catalogue });
    this.#folder = folder;
    await this.#plan.prepare?.(folder);
    await this.#stoppable(confirmProgram(program, signal), signal);
    this.#plan.stillChecked?.();
    const running = await launch({
      path: program.path,
      args: programArguments(profile, folder, urls, tools),
      env: sessionEnvironment(process.env, folder.tmp, token),
      cwd: folder.cwd,
      input,
    });
    this.#running = running;
    // A stop that came during the launch: `#clean` ends the program.
    if (!this.#step("launched")) throw new OutputProblem("transient", "launch_cancelled");
    return { program, running };
  }

  /** The turn's events. Returns how the turn ended by its output alone. */
  async *#read(running: Running, program: Program): AsyncGenerator<Event, Event> {
    const open = new Map<string, string>();
    const seen = new Set<string>();
    const begin = (id: string, tool: string): Event => {
      if (seen.has(id)) throw new OutputProblem("adapter_incompatible", "call_repeated");
      seen.add(id);
      open.set(id, tool);
      return { type: "tool.requested", tool, callId: id };
    };
    let begun = false;
    let result: Result | undefined;
    for await (const line of readLines(running.output)) {
      for (const frame of readFrames(line)) {
        if (this.#state === "stopping") continue;
        if (frame.kind === "session") {
          if (!this.#step("initialized")) throw new OutputProblem("adapter_incompatible", "second_start");
          yield { type: "session.started", nativeSessionId: frame.id, cliVersion: program.version };
          continue;
        }
        if (this.#state !== "streaming")
          throw new OutputProblem("adapter_incompatible", result ? "frame_after_result" : "frame_before_start");
        switch (frame.kind) {
          case "turn":
            if (begun) throw new OutputProblem("adapter_incompatible", "second_turn");
            begun = true;
            break;
          case "text":
            yield { type: "assistant.text", text: frame.text };
            break;
          case "call":
            this.#allow(frame.tool);
            yield begin(frame.id, frame.tool);
            break;
          case "answer":
            if (open.get(frame.id) !== frame.tool)
              throw new OutputProblem("adapter_incompatible", "answer_without_call");
            open.delete(frame.id);
            yield { type: "tool.completed", tool: frame.tool, callId: frame.id, status: frame.status };
            break;
          case "stray":
            // The line is the same for a tool that ran, so only names that the check saw refused may pass.
            if (!this.#plan.refusedNames.includes(frame.tool))
              throw new OutputProblem("adapter_incompatible", "host_tool_answered");
            // A refusal can come with or without a line for its beginning.
            if (!frame.done || !open.has(frame.id)) yield begin(frame.id, frame.tool);
            if (frame.done) {
              if (open.get(frame.id) !== frame.tool)
                throw new OutputProblem("adapter_incompatible", "answer_without_call");
              open.delete(frame.id);
              yield { type: "tool.completed", tool: frame.tool, callId: frame.id, status: "denied" };
            }
            break;
          case "completed":
          case "failed":
            result = frame;
            this.#step("result");
            this.#ending = settles(running.ended, EXIT_MS).then(async (byItself) => {
              if (!byItself) await running.stop().catch(() => {});
              return byItself;
            });
            if (frame.kind === "completed") yield { type: "usage", ...frame.usage, quality: "exact" };
            break;
        }
      }
    }
    if (result?.kind === "failed") return FAILURES[result.cause];
    if (result === undefined)
      return this.#state === "opening"
        ? refusedStart(await running.complaint())
        : failure("transient", "output_ended_early");
    // The model may end its turn while its script still waits for a call. Nobody then knows what the call did.
    return open.size > 0 ? failure("transient", "call_left_open") : { type: "turn.completed", stopReason: "end" };
  }

  /** A call must be of this session's tools, or one of the three that only read what its servers offer. */
  #allow(tool: string): void {
    const own = this.#plan.tools.includes(tool);
    if (!own && !RESOURCE_READERS.some((name) => tool === `mcp__codex__${name}`))
      throw new OutputProblem("adapter_incompatible", "host_tool_answered");
  }

  #failed(error: unknown): Event {
    if (error instanceof OutputProblem || error instanceof RuntimeFault) {
      if (error.reason === "host_tool_answered") this.#plan.onHostTool?.();
      return failure(error.errorClass, error.reason);
    }
    return failure("fatal", "runtime_failed");
  }

  /** Ends the program and removes the folder. The exit has the last word on success. */
  async #clean(end: Event): Promise<Event> {
    let last = end;
    const running = this.#running;
    try {
      if (running === undefined) this.#step("refused");
      else {
        // An exit that had to be forced is no success, whatever its code is.
        const byItself = end.type === "turn.completed" && this.#state === "settling" && (await this.#ending) === true;
        if (!byItself) await running.stop();
        this.#step("exited", byItself && (await running.ended) === 0);
        if (end.type === "turn.completed" && this.#state !== "completed") last = failure("transient", "exit_mismatch");
      }
    } catch {
      // `#leaveNothing` meets the same failure and reports it.
    }
    try {
      await this.#leaveNothing(running);
      if (this.#left !== undefined) throw this.#left;
      this.#cleaned.resolve();
    } catch (error) {
      const left = error instanceof RuntimeFault ? error : new RuntimeFault("fatal", "run_left_behind");
      this.#cleaned.reject(left);
      return failure("fatal", left.reason);
    }
    if (this.#stopped === undefined || (last.type === "error" && last.errorClass !== "transient")) return last;
    return failure("transient", `interrupted_${this.#stopped}`);
  }
}

/** A handle for one turn. Nothing is started, written or sent before `turn` is read. */
export function openSession<V extends RuntimeValues>(plan: SessionPlan): SessionHandle<V> {
  const turn = new Turn(plan);
  const message = (input: TurnInput<V>): string | RuntimeFault => {
    if (input.outputSchema !== undefined) return new RuntimeFault("fatal", "output_schema_unsupported");
    if (input.objective.text.trim() === "") return new RuntimeFault("fatal", "objective_missing");
    return presentation(input);
  };
  return {
    // Only `rate_limit_observed` carries a value of V, and this connector never yields it.
    turn: (input) => turn.run(message(input)) as AsyncGenerator<RuntimeEvent<V>>,
    interrupt: (reason) => turn.stop(reason),
    close: () => turn.stop("closed"),
  };
}
