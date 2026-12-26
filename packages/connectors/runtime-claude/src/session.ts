// One session handle: one turn of the program. The `claude_session` machine decides what may happen when; this
// file carries it out.

import { randomUUID } from "node:crypto";
import type { Id, QuotaWindow } from "@acharapakha/factory-contracts";
import { MAX_REPORTED_QUOTA_WAIT_MS } from "@acharapakha/factory-contracts/temporal";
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
import { type Frame, OutputProblem, readFrames, readLines } from "./frames.ts";
import type { ClaudeValues } from "./index.ts";
import {
  CLAUDE_SESSION_INITIAL,
  type ClaudeSessionEventType,
  type ClaudeSessionTag,
  claudeSessionStep,
} from "./machines/claude_session.generated.ts";
import { launch, type Running, settles } from "./process.ts";
import { confirmProgram, type Program } from "./program.ts";
import {
  createRunFolder,
  type Environment,
  type FolderContent,
  type NativeSession,
  programArguments,
  type RunFolder,
  removeRunFolder,
  SERVERS,
  sessionEnvironment,
} from "./settings.ts";

/** How long the program may take to exit after its result. */
const EXIT_MS = 5_000;
/** How long everything before the start may take, the run token included. */
const PREPARE_MS = 60_000;
/** Longest turn. Hosts set shorter deadlines; this one ends a turn that nobody watches. */
const TURN_MS = 24 * 60 * 60 * 1000;

export interface SessionPlan {
  readonly native: NativeSession;
  readonly profile: SessionProfile;
  readonly tools: readonly string[];
  readonly account?: Id;
  readonly runDir: string;
  /** Gives the program to start, or refuses when it isn't the one that was checked. */
  program(): Promise<Program>;
  /** Refuses when the pass for this program was taken back in the meantime. Runs directly before the start. */
  stillChecked?(): void;
  content(signal: AbortSignal): Promise<FolderContent>;
  /** The session exists from here on, opened by this program. */
  onStarted?(program: Program): void;
  /** The program answered a call of a tool it must not have. The check no longer holds. */
  onHostTool?(): void;
  /** Changes that only the check makes. */
  readonly check?: {
    prepare(folder: RunFolder): Promise<void>;
    environment(closed: Environment): Environment;
    readonly extraArguments: readonly string[];
    onTools(tools: readonly string[]): void;
  };
}

type Init = Extract<Frame, { kind: "init" }>;
type Result = Extract<Frame, { kind: "result" }>;
type RateLimit = Extract<Frame, { kind: "rate_limit" }>;
type Event = RuntimeEvent<ClaudeValues>;

function foldWindow(prior: QuotaWindow | undefined, frame: RateLimit & { readonly window: string }): QuotaWindow {
  const limitReached = frame.status === "rejected";
  const resetsAt =
    frame.reset.kind === "present" ? frame.reset.value : frame.reset.kind === "absent" ? prior?.resetsAt : undefined;
  const keptRemaining =
    prior?.remaining !== undefined &&
    prior.resetsAt === resetsAt &&
    !((limitReached && prior.remaining > 0) || (!limitReached && prior.remaining === 0))
      ? prior.remaining
      : undefined;
  const remaining =
    frame.remaining.kind === "present"
      ? frame.remaining.value
      : frame.remaining.kind === "absent"
        ? keptRemaining
        : undefined;
  return {
    kind: frame.window,
    unit: remaining === undefined ? "unknown" : "percent",
    limitReached,
    ...(remaining === undefined ? {} : { remaining }),
    ...(resetsAt === undefined ? {} : { resetsAt }),
  };
}

interface ActiveLimit {
  readonly kind: "rate" | "quota";
  readonly resetsAt?: string;
}

function limitVerdict(rejected: readonly ActiveLimit[]): Event {
  const kind = rejected.some((limit) => limit.kind === "quota") ? "quota" : "rate";
  let resetsAt: string | null = null;
  if (rejected.length > 0 && rejected.every((limit) => limit.resetsAt !== undefined)) {
    for (const limit of rejected) {
      if (limit.resetsAt !== undefined && (resetsAt === null || limit.resetsAt > resetsAt)) resetsAt = limit.resetsAt;
    }
  }
  return { type: "turn.limit", kind, resetsAt, detail: "provider_limit" };
}

const failure = (errorClass: RuntimeErrorClass, detail: string): Event => ({ type: "error", errorClass, detail });

/** True when both lists hold the same names, in any order, and neither repeats one. */
export function sameNames(expected: readonly string[], actual: readonly string[]): boolean {
  const names = new Set(actual);
  return actual.length === expected.length && names.size === expected.length && expected.every((n) => names.has(n));
}

/** The session must be the closed one that was asked for. `connected` with the exact tools proves the servers answered. */
function checkInit(init: Init, plan: SessionPlan, program: Program): void {
  const must = (holds: boolean, errorClass: RuntimeErrorClass, reason: string) => {
    if (!holds) throw new OutputProblem(errorClass, reason);
  };
  const connected = init.servers.filter((server) => server.status === "connected").map((server) => server.name);
  must(init.sessionId === plan.native.id, "fatal", "session_mismatch");
  must(init.version === program.version, "adapter_incompatible", "program_version_mismatch");
  must(init.permissionMode === "dontAsk", "adapter_incompatible", "permission_mode_mismatch");
  must(init.apiKeySource === "none", "auth", "account_kind_unsupported");
  must(init.extras === 0, "adapter_incompatible", "commands_or_skills_loaded");
  must(init.servers.length === SERVERS.length, "adapter_incompatible", "tool_server_mismatch");
  must(sameNames(SERVERS, connected), "transient", "tool_server_unavailable");
  must(sameNames(plan.tools, init.tools), "adapter_incompatible", "tool_list_mismatch");
}

/** How the turn ended by what the program said. Only a plain success with a normal stop completes it. */
function verdict(result: Result, rejected: readonly ActiveLimit[]): Event {
  if (result.loggedOut) return failure("auth", "login_missing");
  if (result.status === 401 || result.status === 403) return failure("auth", "login_refused");
  if (result.status === 429 || (result.status === undefined && result.failed && result.rateLimited))
    return limitVerdict(rejected);
  if (result.status !== undefined && result.status >= 500) return failure("transient", "provider_unavailable");
  // Seen when the conversation was full and could not be shortened. A new session starts with an empty one.
  if (result.terminalReason === "blocking_limit") return failure("transient", "conversation_too_long");
  if (result.failed || result.subtype !== "success") return failure("transient", "turn_failed");
  if (result.stopReason !== "end_turn" || result.terminalReason !== "completed")
    return failure("fatal", "stop_reason_unsupported");
  return { type: "turn.completed", stopReason: "end" };
}

/**
 * The turn as one message on standard input. Every part starts with a fixed line, so no text of a ticket stands
 * first, where the program would look for a command.
 */
function presentation<V extends RuntimeValues>(input: TurnInput<V>): string {
  const seen = input.possiblySeen
    ? " You may already have seen this input. Check what is done before you repeat it."
    : "";
  const parts = [
    `Turn ${input.sequence}, batch ${JSON.stringify(input.batch)}.${seen}`,
    ...(input.abandoned?.length ? [`Requests given up earlier: ${JSON.stringify(input.abandoned)}`] : []),
    `Objective:\n${input.objective.text}`,
    ...input.messages.map(
      (message) => `Message ${JSON.stringify(message.id)}, labels ${JSON.stringify(message.labels)}:\n${message.body}`,
    ),
  ];
  const content = parts.map((text) => ({ type: "text", text }));
  return `${JSON.stringify({ type: "user", message: { role: "user", content } })}\n`;
}

type Stop = InterruptReason | "closed" | "turn_time";

class Turn {
  #state: ClaudeSessionTag = CLAUDE_SESSION_INITIAL;
  #running: Running | undefined;
  #folder: RunFolder | undefined;
  #stopped: Stop | undefined;
  #nothingLeft: Promise<void> | undefined;
  /** Calls of tools that aren't in the list, by ID, until the program has refused them. */
  readonly #foreign = new Map<string, string>();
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
  #step(event: ClaudeSessionEventType, clean = false): boolean {
    const next = claudeSessionStep(this.#state, event, () => clean);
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
      for (const step of [() => running?.stop(), () => folder && removeRunFolder(folder)])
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
    } finally {
      clearTimeout(late);
      last = await this.#clean(last);
    }
    yield last;
  }

  async #start(input: string): Promise<{ readonly program: Program; readonly running: Running }> {
    const { check, profile, native, runDir } = this.#plan;
    const signal = AbortSignal.any([this.#preparing.signal, AbortSignal.timeout(PREPARE_MS)]);
    const program = await this.#within(this.#plan.program(), signal);
    const content = await this.#within(this.#plan.content(signal), signal);
    const folder = await createRunFolder(runDir, content);
    this.#folder = folder;
    await check?.prepare(folder);
    const closed = sessionEnvironment(process.env, folder.tmp);
    await this.#within(confirmProgram(program, signal), signal);
    this.#plan.stillChecked?.();
    const running = await launch({
      path: program.path,
      args: [...programArguments(profile, folder, native), ...(check?.extraArguments ?? [])],
      env: check?.environment(closed) ?? closed,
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
    const windows = new Map<string, QuotaWindow>();
    const unnamed: RateLimit[] = [];
    let quotaIgnored = false;
    let result: Result | undefined;
    for await (const line of readLines(running.output)) {
      for (const frame of readFrames(line, this.#plan.native.id)) {
        if (this.#state === "stopping") continue;
        if (frame.kind === "quota_ignored" || frame.kind === "rate_limit") {
          if (frame.kind === "quota_ignored" || frame.reset.kind === "invalid" || frame.remaining.kind === "invalid") {
            if (!quotaIgnored) console.warn("claude_quota_ignored");
            quotaIgnored = true;
          }
          if (frame.kind === "rate_limit") {
            if (frame.window === undefined) {
              if (frame.status === "rejected") unnamed.push(frame);
            } else windows.set(frame.window, foldWindow(windows.get(frame.window), { ...frame, window: frame.window }));
          }
          continue;
        }
        if (frame.kind === "init") {
          this.#plan.check?.onTools(frame.tools);
          checkInit(frame, this.#plan, program);
          if (!this.#step("initialized")) throw new OutputProblem("adapter_incompatible", "second_start");
          this.#plan.onStarted?.(program);
          yield { type: "session.started", nativeSessionId: frame.sessionId, cliVersion: frame.version };
          continue;
        }
        if (this.#state !== "streaming")
          throw new OutputProblem("adapter_incompatible", result ? "frame_after_result" : "frame_before_start");
        switch (frame.kind) {
          case "text":
            yield { type: "assistant.text", text: frame.text };
            break;
          case "call":
            if (seen.has(frame.id)) throw new OutputProblem("adapter_incompatible", "call_repeated");
            seen.add(frame.id);
            open.set(frame.id, frame.tool);
            if (!this.#plan.tools.includes(frame.tool)) this.#foreign.set(frame.id, frame.tool);
            yield { type: "tool.requested", tool: frame.tool, callId: frame.id };
            break;
          case "answer": {
            const tool = open.get(frame.id);
            if (tool === undefined) throw new OutputProblem("adapter_incompatible", "answer_without_call");
            open.delete(frame.id);
            if (this.#foreign.has(frame.id)) {
              if (frame.absentTool !== tool) throw new OutputProblem("adapter_incompatible", "host_tool_answered");
              this.#foreign.delete(frame.id);
            }
            const status = frame.denied ? "denied" : frame.failed ? "error" : "ok";
            yield { type: "tool.completed", tool, callId: frame.id, status };
            break;
          }
          case "result":
            result = frame;
            this.#step("result");
            this.#ending = settles(running.ended, EXIT_MS).then(async (byItself) => {
              if (!byItself) await running.stop().catch(() => {});
              return byItself;
            });
            // A turn that failed before the provider counted reports zeros, which are no measurement.
            if (!frame.failed || frame.usage.inputTokens || frame.usage.outputTokens)
              yield { type: "usage", ...frame.usage, quality: "exact" };
            break;
        }
      }
    }
    if (result === undefined) return failure("transient", "output_ended_early");
    const observed = new Date();
    const hasCurrentReset = (resetsAt: string | undefined): resetsAt is string => {
      if (resetsAt === undefined) return false;
      const delay = Date.parse(resetsAt) - observed.getTime();
      return delay > 0 && delay <= MAX_REPORTED_QUOTA_WAIT_MS;
    };
    const currentWindows = [...windows.values()].map(
      ({ resetsAt, ...window }): QuotaWindow => (hasCurrentReset(resetsAt) ? { ...window, resetsAt } : window),
    );
    if (this.#state !== "stopping" && currentWindows.length > 0) {
      yield {
        type: "rate_limit_observed",
        observation: {
          variant: "observed",
          provider: "claude",
          providerAccountRef: this.#plan.account ?? "host-login",
          observedAt: observed.toISOString(),
          origin: "stream",
          windows: currentWindows,
          measurementQuality: "reported",
          evidenceRef: `claude-${randomUUID()}`,
        },
      };
    }
    const rejected: ActiveLimit[] = currentWindows
      .filter((window) => window.limitReached)
      .map(({ resetsAt }) => ({ kind: "quota", ...(resetsAt && { resetsAt }) }));
    for (const { reset, creditsRequired } of unnamed) {
      const resetsAt = reset.kind === "present" ? reset.value : undefined;
      rejected.push({
        kind: creditsRequired ? "quota" : "rate",
        ...(hasCurrentReset(resetsAt) && { resetsAt }),
      });
    }
    const end = verdict(result, rejected);
    return end.type === "turn.completed" && open.size > 0 ? failure("adapter_incompatible", "call_left_open") : end;
  }

  #failed(error: unknown): Event {
    if (error instanceof OutputProblem || error instanceof RuntimeFault) return failure(error.errorClass, error.reason);
    return failure("fatal", "runtime_failed");
  }

  /** Ends the program and removes the folder. The exit has the last word on success. */
  async #clean(end: Event): Promise<Event> {
    // Also when the turn ended before the answer came: nothing then shows that the call was refused.
    if (this.#foreign.size > 0) this.#plan.onHostTool?.();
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
      this.#cleaned.resolve();
    } catch (error) {
      const left = error instanceof RuntimeFault ? error : new RuntimeFault("fatal", "run_left_behind");
      this.#cleaned.reject(left);
      return failure("fatal", left.reason);
    }
    // The program ends an interrupted turn with exit code 0. It is still an interrupted turn.
    if (this.#stopped === undefined || (last.type === "error" && last.errorClass !== "transient")) return last;
    return failure("transient", `interrupted_${this.#stopped}`);
  }
}

/** A handle for one turn. Nothing is started, written or sent before `turn` is read. */
export function openSession(plan: SessionPlan): SessionHandle<ClaudeValues> {
  const turn = new Turn(plan);
  const message = (input: TurnInput<ClaudeValues>): string | RuntimeFault => {
    // A fixed answer shape would add a tool that the check didn't see.
    if (input.outputSchema !== undefined) return new RuntimeFault("fatal", "output_schema_unsupported");
    if (input.objective.text.trim() === "") return new RuntimeFault("fatal", "objective_missing");
    return presentation(input);
  };
  return {
    turn: (input) => turn.run(message(input)),
    interrupt: (reason) => turn.stop(reason),
    close: () => turn.stop("closed"),
  };
}
