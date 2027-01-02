import type { AgyHost } from "./host.ts";
// One turn of the program: what is made ready for it and what its lines mean.

import {
  checkToken,
  type Ended,
  failure,
  HostProblem,
  isFields,
  OutputProblem,
  openTurn,
  type Reading,
  type RunFolder,
  readLines,
  readNamed,
  receiveToken,
  SERVERS,
  type ServerUrls,
  stoppable,
  type Usage,
  unknown,
} from "@acharapakha/factory-platform/host-program";
import type {
  RuntimeEvent,
  RuntimeValues,
  SessionHandle,
  SessionProfile,
  UsageReport,
} from "@acharapakha/factory-ports/worker-runtime";
import { INERT_TOOLS } from "./check-script.ts";
import { type Cause, type Frame, type Reason, readComplaint, readFrames } from "./frames.ts";
import { checkAbove, checkUserPrograms, confirmProgram, type Program, userHome } from "./program.ts";
import {
  createRunFolder,
  isConversationId,
  programArguments,
  programInput,
  programName,
  programSwitches,
} from "./settings.ts";
import { type AgyUsageReading, agyCheckpoint, readAgyRecord } from "./usage.ts";

/** One question to the program before a start. */
const ASK_MS = 20_000;
/** After an empty answer the program asks the model again at once, without end, and each time costs its whole input. */
const EMPTY_ANSWERS = 5;

export interface SessionPlan {
  readonly profile: SessionProfile;
  readonly tools: readonly string[];
  readonly runDir: string;
  readonly conversation?: string | undefined;
  onStarted?(id: string): void;
  /** Gives the program to start, or refuses when it is no longer the one that the turn was opened with. */
  program(signal: AbortSignal): Promise<Program>;
  readonly rules: string;
  readonly urls: ServerUrls;
  /** Only the wait for the token is given up at a stop. A check that has to follow it comes back as a function. */
  token(signal: AbortSignal): Promise<string | (() => Promise<string>)>;
  /** Every line of the program, and the model's words on their own: a word can be split over two lines. */
  heard?(from: "line" | "model", text: string): void;
  /** Files that only the check puts into the work folder. */
  prepare?(folder: RunFolder): Promise<void>;
}

type Result = Extract<Frame, { kind: "completed" | "failed" }>;
type Event = RuntimeEvent<RuntimeValues>;

const FAILURES: Readonly<Record<Exclude<Cause, "quota">, Ended>> = {
  rate: { type: "turn.limit", kind: "rate", resetsAt: null, detail: "provider_limit" },
  login: failure("auth", "login_refused"),
  provider: failure("transient", "provider_unavailable"),
  settings: failure("adapter_incompatible", "start_settings_refused"),
  unknown: failure("transient", "turn_failed"),
};

function failed({ cause, resetsInMs }: Reason): Ended {
  if (cause !== "quota") return FAILURES[cause];
  const resetsAt = resetsInMs === undefined ? null : new Date(Date.now() + resetsInMs).toISOString();
  return { type: "turn.limit", kind: "quota", resetsAt, detail: "provider_limit" };
}

const hostTool = () => new OutputProblem("adapter_incompatible", "host_tool_answered");

const OPENING = JSON.stringify({
  jsonrpc: "2.0",
  id: 1,
  method: "initialize",
  params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "factory", version: "1" } },
});

/** Whether an answer opens a session with a server that has tools. A refusal can come with the status of a success. */
async function opens(response: Response): Promise<boolean> {
  const body = await response.text();
  if (!response.ok) return false;
  const streamed = response.headers.get("content-type")?.startsWith("text/event-stream");
  const said = streamed ? /^data: ?(\{.*)$/m.exec(body)?.[1] : body;
  let answer: unknown;
  try {
    answer = JSON.parse(said ?? "");
  } catch {
    return false;
  }
  if (!isFields(answer) || answer.id !== 1 || answer.error !== undefined || !isFields(answer.result)) return false;
  const { capabilities } = answer.result;
  return isFields(capabilities) && isFields(capabilities.tools);
}

/**
 * The program starts without a server that refuses the token or doesn't answer. The model then says that it has no
 * tools, and the program calls that a success. So both are asked first.
 */
async function checkServers(urls: ServerUrls, token: string, signal: AbortSignal): Promise<void> {
  const headers = {
    authorization: `Bearer ${token}`,
    accept: "application/json, text/event-stream",
    "content-type": "application/json",
  };
  const answers = SERVERS.map(async (name) => {
    // The token goes to this address and to no other.
    return opens(await fetch(urls[name], { method: "POST", headers, body: OPENING, redirect: "error", signal }));
  });
  const open = await Promise.all(answers).catch(() => [false]);
  if (!open.every(Boolean)) throw new HostProblem("transient", "tool_server_unavailable");
}

type Counted = Usage & { readonly quality: "exact" | "upper_bound" };

/**
 * The tokens of one turn. The program tells them after each answer of the model, keeps each answer in its conversation
 * database, and prints a conversation sum at the end. An incomplete report withdraws the running sum until corrected.
 * After a failure a sum of zero counts only if the provider refused before the model took any step.
 */
function meter(report?: UsageReport) {
  /** By answer: a report that comes again replaces the one before. */
  const answers = new Map<string, Required<Omit<Usage, "cacheWriteTokens">>>();
  const incomplete = new Set<string>();
  let begun = false;
  let retries = 0;
  let result: Result | undefined;
  return {
    async read(frame: Frame, opened: boolean) {
      if (["text", "broken_answer", "tool", "unnamed", "shortened"].includes(frame.kind)) begun = true;
      // One such line comes with a refusal. With more of them nobody knows how the earlier tries ended.
      if (frame.kind === "retry" && ++retries > 1) begun = true;
      if ((frame.kind === "text" || frame.kind === "broken_answer") && frame.usage) {
        const { inputTokens, cachedTokens, outputTokens } = frame.usage;
        if (
          inputTokens !== undefined &&
          cachedTokens !== undefined &&
          outputTokens !== undefined &&
          inputTokens >= cachedTokens &&
          (inputTokens || outputTokens)
        ) {
          incomplete.delete(frame.id);
          answers.set(frame.id, { inputTokens, cachedTokens, outputTokens });
        } else {
          answers.delete(frame.id);
          incomplete.add(frame.id);
        }
        if (opened && report) await report(incomplete.size ? {} : this.running());
      } else if (frame.kind === "completed" || frame.kind === "failed") {
        result = frame;
      }
    },
    running() {
      let inputTokens = 0,
        cachedTokens = 0,
        outputTokens = 0;
      for (const usage of answers.values()) {
        inputTokens += usage.inputTokens;
        cachedTokens += usage.cachedTokens;
        outputTokens += usage.outputTokens;
      }
      return { inputTokens, cachedTokens, outputTokens };
    },
    /** `readable`: every line was understood. Another one could stand for work. */
    total(readable: boolean, recorded?: AgyUsageReading): Counted | undefined {
      const complete = (usage: Usage): usage is Required<Omit<Usage, "cacheWriteTokens">> =>
        usage.inputTokens !== undefined &&
        usage.cachedTokens !== undefined &&
        usage.outputTokens !== undefined &&
        usage.inputTokens >= usage.cachedTokens;
      const covers = (usage: Required<Omit<Usage, "cacheWriteTokens">>) => {
        const running = this.running();
        return (
          usage.inputTokens - usage.cachedTokens >= running.inputTokens - running.cachedTokens &&
          usage.cachedTokens >= running.cachedTokens &&
          usage.outputTokens >= running.outputTokens
        );
      };
      if (
        recorded?.kind === "measured" &&
        !incomplete.size &&
        recorded.answers >= answers.size &&
        covers(recorded.usage)
      )
        return { ...recorded.usage, quality: "exact" };
      // A lagging native read while the process is stopping must not overwrite a fuller running snapshot.
      if (recorded && (answers.size || incomplete.size) && result?.kind !== "completed")
        return result && !report && !incomplete.size && answers.size
          ? { ...this.running(), quality: "exact" }
          : undefined;
      if (result === undefined) return undefined;
      const refused = result.kind === "failed" && ["quota", "rate", "login"].includes(result.cause);
      const { usage: sum } = result;
      const nonzero = complete(sum) && Boolean(sum.inputTokens || sum.outputTokens);
      if (
        recorded?.kind === "empty" &&
        !answers.size &&
        !incomplete.size &&
        ((refused && readable && !begun) || (result.kind === "completed" && complete(sum) && !nonzero))
      )
        return { inputTokens: 0, cachedTokens: 0, outputTokens: 0, quality: "exact" };
      if (result.kind === "completed") {
        if (nonzero) return { ...sum, quality: "upper_bound" };
        if (answers.size || incomplete.size)
          return report || incomplete.size ? undefined : { ...this.running(), quality: "exact" };
        return Object.values(sum).some(Boolean) || complete(sum) ? { ...sum, quality: "upper_bound" } : undefined;
      }
      if (nonzero && !incomplete.size && covers(sum)) return { ...sum, quality: "upper_bound" };
      if (answers.size || incomplete.size)
        return report || incomplete.size ? undefined : { ...this.running(), quality: "exact" };
      if (Object.values(sum).some(Boolean) || (complete(sum) && refused && readable && !begun))
        return { ...sum, quality: "upper_bound" };
    },
  };
}

/**
 * Looks for signs that a tool of the host ran. It reads every line to the end, also after a problem or a stop, because
 * the owner has to hear of it.
 */
function watchHost(tools: readonly string[]) {
  const ours = [...tools.map(programName), ...INERT_TOOLS];
  const open = new Set<string>();
  return {
    /** Whether this line says that one ran. */
    ran(frame: Frame): boolean {
      if (frame.kind !== "tool" || ours.includes(frame.name)) return false;
      if (frame.state === "open") open.add(frame.id);
      else if (frame.state === "missing") open.delete(frame.id);
      else return true;
      return false;
    },
    /** A call that nobody refused. It may have run. */
    left: () => open.size > 0,
  };
}

/** What the lines of one turn mean. */
class Output {
  readonly #reading: Reading;
  readonly #version: string;
  readonly #plan: SessionPlan;
  readonly #own: ReadonlyMap<string, string>;
  readonly #open = new Map<string, string>();
  readonly #seen = new Set<string>();
  #words = "";
  #nextUpdate = 0;
  /** The answer that the model hasn't finished. */
  #writing: string | undefined;
  /** Answers since the last call, until it is clear that the model isn't asked again. The host joins what it is told. */
  #held: Event[] = [];
  /** The model's last answer had words and nothing came after it. */
  #answered = false;
  #blank = false;
  #empty = 0;
  #result: Result | undefined;
  /** The session's start was told. No count may come before it: the host would take a refusal for a broken output. */
  opened = false;

  constructor(plan: SessionPlan, reading: Reading, version: string) {
    this.#reading = reading;
    this.#plan = plan;
    this.#version = version;
    this.#own = new Map(plan.tools.map((tool) => [programName(tool), tool]));
  }

  /** What was held back and nothing replaced. */
  rest(): readonly Event[] {
    const held = this.#held;
    this.#held = [];
    return held;
  }

  /**
   * Words that no answer will hold, for the host's search for protected values. They are told before anything that the
   * model writes next, because a value can be split between them.
   */
  drop(last = ""): readonly Event[] {
    const held = this.rest().map((event) => (event.type === "assistant.text" ? event.text : ""));
    const text = [...held, this.#words, last].join("");
    this.#words = "";
    return text ? [{ type: "assistant.text", text, dropped: true }] : [];
  }

  read(frame: Frame): readonly Event[] {
    if (frame.kind === "session") {
      if (this.#plan.conversation !== undefined && frame.id !== this.#plan.conversation)
        throw new OutputProblem("fatal", "session_changed");
      if (!isConversationId(frame.id)) throw unknown();
      this.#reading.started();
      this.#plan.onStarted?.(frame.id);
      this.opened = true;
      return [{ type: "session.started", nativeSessionId: frame.id, cliVersion: this.#version }];
    }
    // Without a login or with a model it doesn't know, the program says so before it names a session.
    if (this.#reading.state === "opening" && frame.kind === "failed") {
      this.#result = frame;
      return [];
    }
    this.#reading.expectOpen();
    switch (frame.kind) {
      case "text":
        return this.#text(frame);
      case "retry":
      case "broken_answer":
        // Only a provider retry after a blank answer counts toward the empty-answer limit.
        if (frame.kind === "retry" && this.#blank) this.#empty += 1;
        this.#blank = false;
        // The program can ask again from the start. Drop the words that have not been told.
        this.#answered = false;
        this.#writing = undefined;
        this.#nextUpdate = 0;
        if (this.#empty >= EMPTY_ANSWERS) throw new OutputProblem("transient", "empty_answers");
        return this.drop(frame.kind === "broken_answer" ? frame.text : "");
      case "tool":
        return this.#tool(frame);
      case "shortened":
        return [];
      case "unnamed":
        this.#expectFinished();
        this.#answered = false;
        // The host isn't told of this call, so the words before it would join the answer.
        return this.drop();
      default:
        this.#result = frame;
        this.#reading.finished();
        return [];
    }
  }

  /** Else the words before a call would look like the answer after it. */
  #expectFinished(next?: string): void {
    if (this.#writing !== undefined && this.#writing !== next)
      throw new OutputProblem("transient", "answer_unfinished");
  }

  #text({ id, text, done }: Extract<Frame, { kind: "text" }>): readonly Event[] {
    this.#expectFinished(id);
    this.#writing = done ? undefined : id;
    this.#words += text;
    if (!done) {
      // The program can send several fragments of a single word.
      const now = performance.now();
      if (!text || now < this.#nextUpdate) return [];
      this.#nextUpdate = now + 1000;
      return [{ type: "working" }];
    }
    this.#nextUpdate = 0;
    const words = this.#words.trimEnd();
    const space = this.#words.slice(words.length);
    this.#words = "";
    this.#answered = words !== "";
    this.#blank = !this.#answered;
    if (words) this.#held.push({ type: "assistant.text", text: words });
    // Only the shown copy is trimmed. A protected value can be split at this space, so the host searches it too.
    if (space) this.#held.push({ type: "assistant.text", text: space, dropped: true });
    if (this.#blank) return [];
    this.#empty = 0;
    return [{ type: "working" }];
  }

  #tool(frame: Extract<Frame, { kind: "tool" }>): readonly Event[] {
    const { id, name, state } = frame;
    if (state === "other")
      return readNamed(["step_update", "tool", frame.reportedState], () => {
        throw unknown();
      });
    if (state === "open") this.#expectFinished();
    this.#blank = false;
    this.#answered = false;
    this.#empty = 0;
    if (INERT_TOOLS.includes(name)) return this.drop();
    const own = this.#own.get(name);
    const tool = own ?? name;
    if (state === "open") {
      // A long call may be reported again.
      if (this.#open.get(id) === tool) return [];
      if (this.#seen.has(id)) throw new OutputProblem("adapter_incompatible", "call_repeated");
      this.#seen.add(id);
      this.#open.set(id, tool);
      return [...this.rest(), { type: "tool.requested", tool, callId: id }];
    }
    if (this.#open.get(id) !== tool) throw new OutputProblem("adapter_incompatible", "answer_without_call");
    this.#open.delete(id);
    // The program goes on without a server that didn't answer it or refused the token.
    if (own !== undefined && state === "missing") throw new OutputProblem("transient", "tool_server_unavailable");
    return [{ type: "tool.completed", tool, callId: id, status: state === "missing" ? "denied" : state }];
  }

  /** How the turn ended, once the program said everything. */
  async end(): Promise<Ended> {
    const result = this.#result;
    if (result?.kind !== "completed") {
      if (result?.cause === "quota") return failed(result);
      const complaint = await this.#reading.running.complaint();
      if (
        !this.opened &&
        this.#plan.conversation &&
        /(?:conversation|session)(?: [0-9a-f-]{36})? (?:not found|does not exist)|no (?:conversation|session) found/i.test(
          complaint,
        )
      )
        return failure("transient", "session_unknown");
      const reported = readComplaint(complaint);
      if (reported !== undefined) return failed(reported);
      if (this.#reading.pausing && this.opened && this.#open.size === 0 && (!result || result.interrupted))
        return failure("transient", "paused_for_remark");
      return result === undefined ? failure("transient", "output_ended_early") : failed(result);
    }
    // Nobody knows what such a call did.
    if (this.#open.size > 0) return failure("transient", "call_left_open");
    // The program's own summary also holds what the model said before its last call.
    const whole = this.#answered && this.#writing === undefined;
    return whole ? { type: "turn.completed", stopReason: "end" } : failure("transient", "answer_missing");
  }
}

/** The turn's events. Returns how the turn ended by its output alone. */
async function* readTurn(
  plan: SessionPlan,
  reading: Reading,
  program: Program,
  home: string,
  checkpoint: Promise<string | undefined> | undefined,
  report?: UsageReport,
): AsyncGenerator<Event, Ended> {
  const output = new Output(plan, reading, program.version);
  const tokens = meter(report);
  const host = watchHost(plan.tools);
  let problem: unknown;
  const stop = () => void reading.running.stop().catch(() => {});
  const fail = (error: unknown) => {
    const answered = error instanceof OutputProblem && error.reason === "host_tool_answered";
    // Nothing outranks this one.
    if (problem !== undefined && !answered) return;
    problem = error;
    // The program still tells what the turn has used. The turn's own end reports a stop that fails.
    stop();
  };
  const take = async (line: string): Promise<readonly Event[]> => {
    const events: Event[] = [];
    plan.heard?.("line", line);
    try {
      for (const frame of readFrames(line)) {
        await tokens.read(frame, output.opened);
        if (frame.kind === "text" || frame.kind === "broken_answer") plan.heard?.("model", frame.text);
        if (host.ran(frame)) throw hostTool();
        if (problem !== undefined) continue;
        if (reading.state === "stopping") {
          if (frame.kind === "text" || frame.kind === "broken_answer")
            events.push(...output.rest(), ...output.drop(frame.text));
          continue;
        }
        events.push(...output.read(frame));
      }
    } catch (error) {
      fail(error);
    }
    return events;
  };
  const lines = readLines(reading.running.output);
  let more = true;
  const next = async (): Promise<string | undefined> => {
    try {
      const line = await lines.next();
      if (!line.done) return line.value;
    } catch (error) {
      fail(error);
    }
    more = false;
    return undefined;
  };
  try {
    for (let line = await next(); line !== undefined; line = await next()) yield* await take(line);
  } finally {
    // Whoever reads the turn has left.
    if (more) stop();
    if (host.left()) fail(hostTool());
  }
  yield* output.rest();
  let end: Ended | undefined;
  if (problem === undefined && reading.state !== "stopping")
    try {
      end = await output.end();
    } catch (error) {
      fail(error);
    }
  yield* output.drop();
  if (output.opened) {
    const recorded = await readAgyRecord(home, await checkpoint);
    const usage = tokens.total(problem === undefined, recorded);
    if (usage) yield { type: "usage", ...usage };
  }
  if (problem !== undefined) throw problem;
  return end ?? failure("transient", "output_ended_early");
}

/** A handle for one turn. Nothing is started, written or sent before `turn` is read. */
export function openSession<V extends RuntimeValues>(plan: SessionPlan, host?: AgyHost): SessionHandle<V> {
  const { profile, tools, urls, rules, runDir, conversation } = plan;
  const home = host?.home ?? userHome();
  let report: UsageReport | undefined;
  let checkpoint: Promise<string | undefined> | undefined;
  const baseline = () => (checkpoint ??= agyCheckpoint(home, runDir, conversation));
  const handle = openTurn<Program, Event>({
    ...(host && { launch: host.launch }),
    format: (parts) => programInput(parts.join("\n\n")),
    prepare: async (signal, keep) => {
      await stoppable(plan.program(signal), signal);
      const token = await receiveToken(plan.token(signal), signal);
      checkToken(token);
      const folder = await createRunFolder(runDir, { rules, urls, token, tools });
      keep(folder);
      await plan.prepare?.(folder);
      // The user can add a hook, and the launcher can get another program, during the wait for the token.
      const program = await stoppable(plan.program(signal), signal);
      await checkAbove(folder.root, host);
      await stoppable(checkServers(urls, token, signal), signal);
      await stoppable(checkUserPrograms(program, home, ASK_MS, signal, undefined, host), signal);
      await stoppable(confirmProgram(program, signal), signal);
      await stoppable(baseline(), signal);
      return {
        program,
        command: {
          path: program.path,
          args: programArguments(profile, tools, undefined, conversation),
          env: programSwitches(host ? { ...host.env, HOME: host.home } : process.env, folder.tmp),
          cwd: folder.cwd,
          complaint: true,
        },
      };
    },
    read: (reading, program) => readTurn(plan, reading, program, home, checkpoint, report),
  });
  // Only `rate_limit_observed` carries a value of V, and this connector never yields it.
  return {
    ...handle,
    async measureUsage(observe) {
      report = observe;
      return baseline();
    },
    turn: (input) => handle.turn(input) as AsyncGenerator<RuntimeEvent<V>>,
  };
}
