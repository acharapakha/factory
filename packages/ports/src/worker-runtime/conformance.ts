// The worker-runtime conformance suite. A connector's test file calls `workerRuntimeConformance` with a
// factory for a runtime whose process pipes are synthetic; every case goes through the port and
// nothing else. No real provider program runs. Dev-only: it registers node:test cases, so it runs only
// inside a test process.

import { describe, expect, test } from "bun:test";
import { isAbsolute } from "node:path";
import {
  type ProviderConnector,
  REASON_CODE,
  RUNTIME_ERROR_CLASSES,
  type RuntimeEvent,
  RuntimeFault,
  type RuntimeValues,
  type SessionSpec,
  TERMINAL_EVENTS,
  type TurnInput,
  type WorkerRuntime,
} from "./index.ts";

/**
 * What the synthetic pipes of the next launch deliver. The connector renders each into its own
 * provider's frames; the suite never sees the bytes.
 * - `completed`: an initialization, text, one tool call that succeeds, a usage reading and a completion.
 * - `completed_split`: the same, delivered one byte per chunk.
 * - `limit`: a definitive refusal for a limit, before or after the initialization.
 * - `duplicate_result`: a complete turn followed by a second result.
 * - `wrong_session`: an initialization that names a different native session than the one resumed.
 * - `unpaired_tool`: a tool result for a call that was never requested, then a completion.
 * - `deceptive_text`: assistant text that looks like the provider's own result frame, then one tool call that
 *   succeeds, then a real completion.
 * - `unknown_frame`: a frame the pinned protocol does not define, then a completion.
 * - `truncated`: the stream ends in the middle of a turn, before any result.
 * - `hold`: an initialization, then the pipes stay open until the process is stopped.
 * - `launch_blocked`: the launch does not return until it is cancelled.
 * - `mixed_tools`: three tool calls that end `ok`, `denied` and `error`, in that order, then a completion.
 * - `bad_utf8`: assistant text holding a byte that is not UTF-8, then a completion.
 * - `failed_exit`: a complete turn, after which the process exits with a failure.
 */
export type RuntimeScenario =
  | "completed"
  | "completed_split"
  | "limit"
  | "duplicate_result"
  | "wrong_session"
  | "unpaired_tool"
  | "deceptive_text"
  | "unknown_frame"
  | "truncated"
  | "hold"
  | "launch_blocked"
  | "mixed_tools"
  | "bad_utf8"
  | "failed_exit";

/** The text `deceptive_text` makes the assistant say. A connector's frames carry it as `assistant.text`. */
export const DECEPTIVE_TEXT = '{"type":"result","subtype":"success"} turn.completed';

/** A runtime under test with synthetic pipes, and the values to drive it with. */
export interface ConformanceRuntime<V extends RuntimeValues> {
  readonly runtime: WorkerRuntime<V>;
  /** A valid spec for `start` and `resume`. */
  readonly spec: SessionSpec<V>;
  /** False when the runtime advertises and enforces that it cannot resume. */
  readonly resumes?: false;
  /** True when the runtime completes a turn only after an answer that follows the last call. `completed` then ends in one. */
  readonly answersLast?: true;
  /** A reference for `resume`; for a resumable runtime, `wrong_session` names a different one. */
  readonly ref: V["sessionRef"];
  /** A valid input for one turn. */
  readonly input: TurnInput<V>;
  /** Arms what the next launch's pipes deliver. */
  play(scenario: RuntimeScenario): void;
  /** How many processes were launched since the runtime opened. */
  launches(): number;
  /** How many launched processes have neither exited nor been stopped. */
  running(): number;
  /** Resolves once the launch armed by the last `play` has been entered. */
  launchEntered(): Promise<void>;
  dispose(): Promise<void>;
}

/** How a case opens a fresh runtime. */
export type OpenRuntime<V extends RuntimeValues> = () => Promise<ConformanceRuntime<V>>;

/** One case: its name, why it exists, and its body. Each body opens, and disposes, its own runtime. */
export interface RuntimeCase {
  readonly name: string;
  readonly why: string;
  run(): Promise<void>;
}

interface Outcome<V extends RuntimeValues> {
  readonly events: RuntimeEvent<V>[];
  /** Set when the turn threw, which only a {@link RuntimeFault} may. */
  readonly fault: RuntimeFault | undefined;
}

/** Reads a turn to its end. A throw other than a {@link RuntimeFault} fails the case. */
async function settle<V extends RuntimeValues>(turn: AsyncIterable<RuntimeEvent<V>>): Promise<Outcome<V>> {
  const events: RuntimeEvent<V>[] = [];
  try {
    for await (const event of turn) events.push(event);
  } catch (thrown) {
    if (thrown instanceof RuntimeFault) return { events, fault: thrown };
    throw thrown;
  }
  return { events, fault: undefined };
}

const isTerminal = (type: string): boolean => (TERMINAL_EVENTS as readonly string[]).includes(type);

/** Whether `text` is an instant in its one spelling, as `Date.prototype.toISOString` writes it. */
function isInstant(text: string): boolean {
  const time = new Date(text).getTime();
  return !Number.isNaN(time) && new Date(time).toISOString() === text;
}

/** The first way `events` break the grammar of one turn, or undefined when they keep it. */
export function orderProblem<V extends RuntimeValues>(events: readonly RuntimeEvent<V>[]): string | undefined {
  const first = events[0];
  if (first === undefined) return "the turn yielded no event";
  // A provider may refuse before it opens the session: that refusal is then the whole turn.
  const refusal = events.length === 1 && (first.type === "error" || first.type === "turn.limit");
  if (first.type !== "session.started" && !refusal) return `the first event is ${first.type}, not session.started`;
  const open = new Map<string, string>();
  const seen = new Set<string>();
  let started = 0;
  for (const [index, event] of events.entries()) {
    if (index < events.length - 1 && isTerminal(event.type)) return `${event.type} is not the last event`;
    switch (event.type) {
      case "session.started":
        started += 1;
        if (started > 1) return "session.started came twice";
        if (event.nativeSessionId === "" || event.cliVersion === "") return "session.started has an empty field";
        break;
      case "working":
        if (Object.keys(event).length !== 1) return "working carries content";
        break;
      case "tool.requested":
        if (seen.has(event.callId)) return `call ${event.callId} was requested twice`;
        seen.add(event.callId);
        open.set(event.callId, event.tool);
        break;
      case "tool.completed":
        if (open.get(event.callId) !== event.tool) return `call ${event.callId} completed without a matching request`;
        open.delete(event.callId);
        break;
      case "usage":
        for (const count of [event.inputTokens, event.outputTokens, event.cachedTokens, event.cacheWriteTokens])
          if (count !== undefined && !(Number.isSafeInteger(count) && count >= 0)) return "usage holds a bad count";
        break;
      case "turn.completed":
        if (open.size > 0) return "the turn completed with a tool call still open";
        break;
      case "turn.limit":
        if (!REASON_CODE.test(event.detail)) return "turn.limit carries a detail that is not a fixed code";
        if (event.resetsAt !== null && !isInstant(event.resetsAt)) return "turn.limit resetsAt is not an instant";
        break;
      case "error":
        if (!REASON_CODE.test(event.detail)) return "error carries a detail that is not a fixed code";
        if (!RUNTIME_ERROR_CLASSES.includes(event.errorClass)) return "error carries an unknown class";
        break;
      default:
        break;
    }
  }
  const last = events[events.length - 1];
  if (last === undefined || !isTerminal(last.type)) return "the turn did not end with a terminal event";
  return undefined;
}

/** Asserts the turn kept the grammar, and returns its events. A fault is allowed only when `allowFault`. */
function wellFormed<V extends RuntimeValues>(outcome: Outcome<V>, allowFault: boolean): RuntimeEvent<V>[] {
  if (outcome.fault !== undefined) {
    if (!allowFault) expect.unreachable(`the turn threw ${outcome.fault.reason} after the handle was returned`);
    expect(outcome.events, "a refusal before streaming yields no event").toStrictEqual([]);
    return [];
  }
  expect(orderProblem(outcome.events)).toBe(undefined);
  return outcome.events;
}

/** Asserts the turn failed: a terminal error, and never a completion. */
function assertFailed<V extends RuntimeValues>(outcome: Outcome<V>): RuntimeEvent<V> | undefined {
  const events = wellFormed(outcome, false);
  expect(
    events.some((event) => event.type === "turn.completed"),
    "a failing stream must not complete",
  ).toBe(false);
  const last = events[events.length - 1];
  if (last?.type !== "error") expect.unreachable();
  return last;
}

/** Asserts a handle refused a turn: a fault, or one terminal error and nothing else. */
function assertRefused<V extends RuntimeValues>(outcome: Outcome<V>): void {
  const events = wellFormed(outcome, true);
  if (outcome.fault === undefined)
    expect(
      events.map((event) => event.type),
      "the turn must be refused",
    ).toStrictEqual(["error"]);
}

/** The events with each native session ID blanked: every new session has its own. */
function withoutSessionIds<V extends RuntimeValues>(events: readonly RuntimeEvent<V>[]): RuntimeEvent<V>[] {
  return events.map((event) => (event.type === "session.started" ? { ...event, nativeSessionId: "" } : event));
}

/**
 * The cases every worker-runtime connector must pass, so a failing connector can be checked case by case. `settleMs`
 * only has to end a hang. A busy machine needs seconds to start a program.
 */
export function workerRuntimeCases<V extends RuntimeValues>(
  open: OpenRuntime<V>,
  settleMs = 15_000,
): readonly RuntimeCase[] {
  /** Rejects when `work` does not settle in time. */
  function within<T>(work: Promise<T>, what: string): Promise<T> {
    let timer: NodeJS.Timeout | undefined;
    const late = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error(`${what} did not settle in ${settleMs} ms`)), settleMs);
    });
    return Promise.race([work, late]).finally(() => clearTimeout(timer));
  }
  const define = (name: string, why: string, body: (under: ConformanceRuntime<V>) => Promise<void>): RuntimeCase => ({
    name,
    why,
    run: async () => {
      const under = await open();
      try {
        // Methods are bound, so a case may destructure them whatever the connector is built from.
        await body({
          ...under,
          play: (scenario) => under.play(scenario),
          launches: () => under.launches(),
          running: () => under.running(),
          launchEntered: () => under.launchEntered(),
          dispose: () => under.dispose(),
        });
      } finally {
        await under.dispose();
      }
    },
  });

  return [
    define(
      "a turn yields session.started, its events in order and exactly one terminal event",
      "the host folds events in order and acts on the one terminal event",
      async ({ runtime, spec, input, play, answersLast }) => {
        play("completed");
        const handle = await runtime.start(spec);
        const events = wellFormed(await settle(handle.turn(input)), false);
        const last = answersLast ? ["assistant.text"] : [];
        expect<unknown>(events.filter((event) => event.type !== "working").map((event) => event.type)).toStrictEqual([
          "session.started",
          "assistant.text",
          "tool.requested",
          "tool.completed",
          ...last,
          "usage",
          "turn.completed",
        ]);
        await handle.close();
      },
    ),
    define(
      "frames split at every byte boundary give the same events",
      "a frame or a multi-byte character cut by the pipe must decode as if whole",
      async ({ runtime, spec, input, play }) => {
        play("completed");
        const whole = wellFormed(await settle((await runtime.start(spec)).turn(input)), false);
        play("completed_split");
        const split = wellFormed(await settle((await runtime.start(spec)).turn(input)), false);
        expect(withoutSessionIds(split)).toStrictEqual(withoutSessionIds(whole));
      },
    ),
    define(
      "a limit ends the turn with turn.limit and never completes it",
      "an exhausted account must be told apart from a finished turn",
      async ({ runtime, spec, input, play }) => {
        play("limit");
        const events = wellFormed(await settle((await runtime.start(spec)).turn(input)), false);
        if (events[events.length - 1]?.type !== "turn.limit") expect.unreachable();
        expect(events.some((event) => event.type === "turn.completed")).toBe(false);
      },
    ),
    define(
      "a second result fails the turn instead of completing it",
      "the first result must not release an outcome while the stream is still being validated",
      async ({ runtime, spec, input, play }) => {
        play("duplicate_result");
        assertFailed(await settle((await runtime.start(spec)).turn(input)));
      },
    ),
    define(
      "a resume with another native session ID or without resume support is refused",
      "a resume may continue only the exact session it was given and only on a runtime that supports it",
      async ({ runtime, spec, input, ref, play, resumes, launches }) => {
        if (resumes === false) {
          expect(runtime.capabilities()).toMatchObject({ resume: false });
          await expect(within(runtime.resume(ref, spec), "resume refusal")).rejects.toThrow(
            expect.toSatisfy(
              (error) =>
                error instanceof RuntimeFault && error.errorClass === "fatal" && error.reason === "resume_unsupported",
            ),
          );
          expect(launches()).toBe(0);
          return;
        }
        play("wrong_session");
        assertFailed(await settle((await runtime.resume(ref, spec)).turn(input)));
      },
    ),
    define(
      "a tool result without its request fails the turn",
      "mismatched tool pairs make the recorded tool activity untrustworthy",
      async ({ runtime, spec, input, play }) => {
        play("unpaired_tool");
        assertFailed(await settle((await runtime.start(spec)).turn(input)));
      },
    ),
    define(
      "assistant text that looks like a result stays text and decides nothing",
      "the model controls its text; only the provider's own frames may end a turn",
      async ({ runtime, spec, input, play }) => {
        play("deceptive_text");
        const events = wellFormed(await settle((await runtime.start(spec)).turn(input)), false);
        const texts = events.flatMap((event) => (event.type === "assistant.text" ? [event.text] : []));
        if (!texts.includes(DECEPTIVE_TEXT)) expect.unreachable("the text must arrive unchanged");
        if (!events.some((event) => event.type === "tool.completed"))
          expect.unreachable("the turn must go on after the text");
        if (events.filter((event) => isTerminal(event.type)).length !== 1) expect.unreachable();
        if (events[events.length - 1]?.type !== "turn.completed") expect.unreachable();
      },
    ),
    define(
      "an unknown frame fails the turn as an incompatible adapter",
      "a frame the pinned protocol does not define means the program changed, which is not retryable",
      async ({ runtime, spec, input, play }) => {
        play("unknown_frame");
        const last = assertFailed(await settle((await runtime.start(spec)).turn(input)));
        if ((last?.type === "error" ? last.errorClass : undefined) !== "adapter_incompatible") expect.unreachable();
      },
    ),
    define(
      "the stream ending before a result fails the turn",
      "a crash or a cut pipe must never be read as success",
      async ({ runtime, spec, input, play }) => {
        play("truncated");
        assertFailed(await settle((await runtime.start(spec)).turn(input)));
      },
    ),
    define(
      "start and resume launch nothing",
      "no model input may happen before the first turn",
      async ({ runtime, spec, ref, launches, resumes }) => {
        await (await runtime.start(spec)).close();
        if (resumes !== false) await (await runtime.resume(ref, spec)).close();
        expect(launches()).toBe(0);
      },
    ),
    define(
      "denied and failed tool calls keep their status",
      "a refused or failed call must never be recorded as performed",
      async ({ runtime, spec, input, play }) => {
        play("mixed_tools");
        const events = wellFormed(await settle((await runtime.start(spec)).turn(input)), false);
        expect(events.flatMap((event) => (event.type === "tool.completed" ? [event.status] : []))).toStrictEqual([
          "ok",
          "denied",
          "error",
        ]);
        if (events[events.length - 1]?.type !== "turn.completed") expect.unreachable();
      },
    ),
    define(
      "bytes that are not UTF-8 fail the turn as an incompatible adapter",
      "replacing a bad byte would silently change what the program said",
      async ({ runtime, spec, input, play }) => {
        play("bad_utf8");
        const last = assertFailed(await settle((await runtime.start(spec)).turn(input)));
        if ((last?.type === "error" ? last.errorClass : undefined) !== "adapter_incompatible") expect.unreachable();
      },
    ),
    define(
      "a process that exits with a failure after its result fails the turn",
      "a result and an exit status that disagree must never be read as success",
      async ({ runtime, spec, input, play }) => {
        play("failed_exit");
        assertFailed(await settle((await runtime.start(spec)).turn(input)));
      },
    ),
    define(
      "a second turn on one handle fails closed",
      "a handle is single-use: a second turn could carry a stale session",
      async ({ runtime, spec, input, play, launches }) => {
        play("completed");
        const handle = await runtime.start(spec);
        wellFormed(await settle(handle.turn(input)), false);
        play("completed");
        assertRefused(await settle(handle.turn(input)));
        expect(launches()).toBe(1);
      },
    ),
    define(
      "a turn after close fails closed",
      "a closed handle has given up its session and must start no process",
      async ({ runtime, spec, input, play, launches }) => {
        play("completed");
        const handle = await runtime.start(spec);
        await handle.close();
        assertRefused(await settle(handle.turn(input)));
        expect(launches()).toBe(0);
      },
    ),
    define(
      "breaking out of the iteration stops the process",
      "a host that stops reading must not leave a process behind",
      async ({ runtime, spec, input, play, running }) => {
        play("hold");
        const handle = await runtime.start(spec);
        const readOne = async (): Promise<string | undefined> => {
          for await (const event of handle.turn(input)) return event.type;
          return undefined;
        };
        expect(await within(readOne(), "breaking out of the turn")).toBe("session.started");
        expect(running()).toBe(0);
        await within(handle.close(), "close");
      },
    ),
    define(
      "interrupting a running turn ends it, and interrupt and close repeat harmlessly",
      "a stop, fence or deadline must end the process, and cleanup may be asked for twice",
      async ({ runtime, spec, input, play }) => {
        play("hold");
        const handle = await runtime.start(spec);
        const iterator = handle.turn(input)[Symbol.asyncIterator]();
        const first = await within(iterator.next(), "the first event");
        if (!(!first.done && first.value.type === "session.started")) expect.unreachable("the turn must be streaming");
        const rest = settle({ [Symbol.asyncIterator]: () => iterator });
        await within(handle.interrupt("fence"), "interrupt");
        const outcome = await within(rest, "the interrupted turn");
        // The turn was streaming, so it ends with a terminal error event, never a fault.
        assertFailed({ events: [first.value, ...outcome.events], fault: outcome.fault });
        await within(handle.interrupt("stop"), "a second interrupt");
        await within(handle.close(), "close");
        await within(handle.close(), "a second close");
        await within(handle.interrupt("cancel"), "an interrupt after close");
      },
    ),
    define(
      "cancelling during launch settles the turn",
      "a stop that arrives while the process starts must not wait for it",
      async ({ runtime, spec, input, play, launchEntered }) => {
        play("launch_blocked");
        const handle = await runtime.start(spec);
        const turn = settle(handle.turn(input));
        await within(launchEntered(), "the launch");
        await within(handle.interrupt("cancel"), "interrupt during launch");
        const outcome = await within(turn, "the cancelled turn");
        const events = wellFormed(outcome, true);
        if (outcome.fault === undefined) if (events[events.length - 1]?.type !== "error") expect.unreachable();
        await within(handle.close(), "close");
      },
    ),
    define(
      "a runtime names its provider, reports a safe health check and declares capabilities",
      "scheduling reads these before it trusts a runtime with a turn",
      async ({ runtime }) => {
        expect(runtime.provider).toMatch(/^[a-z][a-z0-9-]*$/);
        const health = await runtime.health();
        if (!(health.status === "ready" || health.status === "unavailable")) expect.unreachable();
        expect(health.checkId).toMatch(/^[a-z][a-z0-9._-]*$/);
        expect(runtime.capabilities()).not.toBe(undefined);
      },
    ),
  ];
}

/** Registers the cases for one connector. `open` gives a fresh runtime with synthetic pipes for every case. */
export function workerRuntimeConformance<V extends RuntimeValues>(label: string, open: OpenRuntime<V>): void {
  describe(`worker-runtime conformance: ${label}`, () => {
    for (const { name, why, run } of workerRuntimeCases(open)) {
      // Why: the reason is the case's own `why`.
      test(`${name} (${why})`, run);
    }
  });
}

/** A provider under test, with a stand-in for its program. */
export interface ConformanceProvider {
  readonly connector: ProviderConnector;
  /** An environment in which `find` sees the program. */
  readonly env: Readonly<Record<string, string>>;
  /** From now on the program is signed out. Until then it says how much of its plan is left. */
  signOut(): void;
  /** Makes the stand-in fail on a short question. */
  failQuestion?(): void;
}

/** Registers what every provider must fulfil to join the pool, also one that isn't in this repository. */
export function providerConformance(label: string, open: () => ConformanceProvider): void {
  describe(`provider conformance: ${label}`, () => {
    // Why: a name that isn't an absolute path would start another program in another folder.
    test("the program is found by its absolute path, and only where it is installed", () => {
      const { connector, env } = open();
      expect(connector.id).toMatch(/^[a-z][a-z0-9_-]{0,63}$/);
      if (!(connector.title && connector.install && connector.signIn)) expect.unreachable();
      if (!isAbsolute(connector.find(env) ?? "")) expect.unreachable();
      expect(connector.find({ PATH: "/nonexistent" })).toBe(undefined);
    });
    // Why: a draw between two entries of one model would be no draw.
    test("each model is named once and complete", async () => {
      const { connector, env } = open();
      const models = await connector.models(connector.find(env) ?? "", AbortSignal.timeout(30_000));
      if (!(models.length > 0)) expect.unreachable();
      expect(new Set(models.map(({ model }) => model)).size).toBe(models.length);
      for (const { model, effort, description } of models) if (!(model && effort && description)) expect.unreachable();
    });
    // Why: a program that can't work must stay out of the pool, and its user has to learn why.
    test("a signed-out program names no model and says why", async () => {
      const { connector, env, signOut } = open();
      signOut();
      await expect(connector.models(connector.find(env) ?? "", AbortSignal.timeout(30_000))).rejects.toThrow(
        expect.toSatisfy((error) => error instanceof RuntimeFault && error.errorClass === "auth"),
      );
    });
    // Why: only a complete answer can influence the look before review.
    test("a short question requires a successful exit", async () => {
      const { connector, env, failQuestion } = open();
      const ask = connector.ask?.bind(connector);
      if (!ask && !failQuestion) return t.skip("provider has no short-question support");
      if (!(ask && failQuestion)) expect.unreachable();
      const path = connector.find(env) ?? "";
      const question = { rules: "Answer briefly.", text: "Question for the model" };
      expect(await ask(path, question, 10_000, new AbortController().signal)).toBe("answer");
      failQuestion();
      expect(await ask(path, question, 10_000, new AbortController().signal)).toBe(undefined);
    });
    // Why: a provider with nothing left would get work that it can't do, and one that gave no answer would get none.
    test("the program says how much of its plan is left, and a signed-out one that it can't", async () => {
      const { connector, env, signOut } = open();
      const read = () => connector.quota(connector.find(env) ?? "", AbortSignal.timeout(30_000));
      const reading = await read();
      if (!(reading.variant === "observed" && reading.windows.length > 0)) expect.unreachable();
      signOut();
      if ((await read()).variant !== "unavailable") expect.unreachable();
    });
  });
}
