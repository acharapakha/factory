// A worker runtime over synthetic pipes, bound to the generated contract types. It speaks a made-up
// protocol in two framings (lines of JSON, and length-prefixed JSON), so the conformance suite is shown
// to hold for runtimes that share no wire format. Each `Fault` switches one check off, to show the
// suite catches a runtime that lacks it; each `Trait` is correct behaviour the suite must accept. No process is
// ever started.

import type {
  RuntimeErrorClass,
  RuntimeEvent,
  RuntimeValues,
  SessionHandle,
  SessionSpec,
  TurnInput,
  WorkerRuntime,
} from "@acharapakha/factory-ports/worker-runtime";
import { RuntimeFault } from "@acharapakha/factory-ports/worker-runtime";
import {
  type ConformanceRuntime,
  DECEPTIVE_TEXT,
  type RuntimeScenario,
} from "@acharapakha/factory-ports/worker-runtime/conformance";

/** The slots of the port, bound to plain test types; ports cannot import the contract types. */
export interface StandInValues extends RuntimeValues {
  readonly project: string;
  readonly assignment: string;
  readonly fence: { readonly run: string; readonly attempt: string; readonly generation: number };
  readonly labels: { readonly untrusted: boolean };
  readonly ref: string;
  readonly requestIdentity: string;
  readonly account: string;
  readonly quota: { readonly remaining: number };
  readonly capabilities: { readonly transport: string };
  readonly probeInput: { readonly pin: string };
  readonly probeResult: { readonly verdict: "pass" | "fail" };
  readonly sessionRef: string;
}

export type Framing = "lines" | "length-prefixed";

/** A check the runtime lacks. */
export type Fault =
  | "accepts_second_result"
  | "accepts_any_native_id"
  | "accepts_unpaired_tool"
  | "skips_unknown_frames"
  | "completes_on_early_end"
  | "decodes_each_chunk_alone"
  | "obeys_text"
  | "reuses_handle"
  | "repeat_interrupt_throws"
  | "repeat_close_throws"
  | "ignores_interrupt"
  | "launches_early"
  | "silent_second_turn"
  | "relaunches_on_reuse"
  | "leaks_refusal_detail"
  | "leaks_launch_error"
  | "throws_mid_stream"
  | "turns_after_close"
  | "reports_every_tool_ok"
  | "reports_denied_tool_ok"
  | "replaces_bad_bytes"
  | "ignores_exit_status"
  | "keeps_running_after_break"
  | "ignores_interrupt_while_streaming"
  | "ignores_cancel_during_launch";

/** Something a correct runtime may do, which the suite must accept. */
export type Trait = "limits_before_start" | "starts_slowly" | "undifferentiated_tool_failures";

type Frame =
  | { readonly k: "init"; readonly id: string }
  | { readonly k: "text"; readonly text: string }
  | { readonly k: "call"; readonly id: string; readonly tool: string }
  | { readonly k: "result"; readonly id: string; readonly tool: string; readonly status: "ok" | "denied" | "error" }
  | { readonly k: "usage"; readonly input: number; readonly output: number }
  | { readonly k: "done" }
  | { readonly k: "limit"; readonly kind: "rate" | "quota" }
  | { readonly k: "mystery" };

const NATIVE_ID = "native-1";
const textEncoder = new TextEncoder();

function encode(frame: Frame, framing: Framing): Uint8Array {
  const payload = textEncoder.encode(JSON.stringify(frame));
  if (framing === "lines") return textEncoder.encode(`${JSON.stringify(frame)}\n`);
  const head = textEncoder.encode(payload.length.toString(16).padStart(6, "0"));
  return Uint8Array.from([...head, ...payload]);
}

const turnOf = (id: string): readonly Frame[] => [
  { k: "init", id },
  { k: "text", text: "héllo 🙂" },
  { k: "call", id: "c1", tool: "read" },
  { k: "result", id: "c1", tool: "read", status: "ok" },
  { k: "usage", input: 10, output: 5 },
  { k: "done" },
];

function framesOf(scenario: RuntimeScenario, id: string, distinguishesDenied: boolean): readonly Frame[] {
  switch (scenario) {
    case "completed":
    case "completed_split":
      return turnOf(id);
    case "failed_exit":
      return turnOf(id);
    case "limit":
      return [
        { k: "init", id },
        { k: "limit", kind: "quota" },
      ];
    case "mixed_tools":
      return [
        { k: "init", id },
        ...(["ok", distinguishesDenied ? "denied" : "error", "error"] as const).flatMap((status, i): Frame[] => [
          { k: "call", id: `c${i + 1}`, tool: "read" },
          { k: "result", id: `c${i + 1}`, tool: "read", status },
        ]),
        { k: "done" },
      ];
    case "bad_utf8":
      return [{ k: "init", id }, { k: "text", text: "?" }, { k: "done" }];
    case "duplicate_result":
      return [...turnOf(id), { k: "done" }];
    case "wrong_session":
      return turnOf("native-other");
    case "unpaired_tool":
      return [{ k: "init", id }, { k: "result", id: "ghost", tool: "read", status: "ok" }, { k: "done" }];
    case "deceptive_text":
      return [
        { k: "init", id },
        { k: "text", text: DECEPTIVE_TEXT },
        { k: "call", id: "c1", tool: "read" },
        { k: "result", id: "c1", tool: "read", status: "ok" },
        { k: "done" },
      ];
    case "unknown_frame":
      return [{ k: "init", id }, { k: "mystery" }, { k: "done" }];
    case "truncated":
      return [
        { k: "init", id },
        { k: "text", text: "partial" },
      ];
    case "hold":
      return [{ k: "init", id }];
    case "launch_blocked":
      return [];
  }
}

/** Narrows parsed JSON to a frame. Anything else is unknown. */
function parseFrame(text: string): Frame | undefined {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return undefined;
  }
  if (typeof value !== "object" || value === null || !("k" in value)) return undefined;
  const field = (name: string): unknown => Reflect.get(value, name);
  const str = (name: string): string | undefined => {
    const found = field(name);
    return typeof found === "string" ? found : undefined;
  };
  const num = (name: string): number | undefined => {
    const found = field(name);
    return typeof found === "number" ? found : undefined;
  };
  switch (value.k) {
    case "init": {
      const id = str("id");
      return id === undefined ? undefined : { k: "init", id };
    }
    case "text": {
      const text = str("text");
      return text === undefined ? undefined : { k: "text", text };
    }
    case "call": {
      const [id, tool] = [str("id"), str("tool")];
      return id === undefined || tool === undefined ? undefined : { k: "call", id, tool };
    }
    case "result": {
      const [id, tool, status] = [str("id"), str("tool"), str("status")];
      return id === undefined || tool === undefined || (status !== "ok" && status !== "denied" && status !== "error")
        ? undefined
        : { k: "result", id, tool, status };
    }
    case "usage": {
      const [input, output] = [num("input"), num("output")];
      return input === undefined || output === undefined ? undefined : { k: "usage", input, output };
    }
    case "done":
      return { k: "done" };
    case "limit": {
      const kind = str("kind");
      return kind === "rate" || kind === "quota" ? { k: "limit", kind } : undefined;
    }
    default:
      return undefined;
  }
}

/** Cuts the byte stream into payloads; a payload is decoded only once whole, as strict UTF-8. */
class Splitter {
  readonly #framing: Framing;
  readonly #strict: boolean;
  #buffer = new Uint8Array(0);

  constructor(framing: Framing, strict: boolean) {
    this.#framing = framing;
    this.#strict = strict;
  }

  /** The payloads that `chunk` completes. Throws on bytes that are not UTF-8. */
  push(chunk: Uint8Array): string[] {
    this.#buffer = Uint8Array.from([...this.#buffer, ...chunk]);
    const decoder = new TextDecoder("utf-8", { fatal: this.#strict });
    const payloads: string[] = [];
    for (;;) {
      if (this.#framing === "lines") {
        const end = this.#buffer.indexOf(0x0a);
        if (end < 0) break;
        payloads.push(decoder.decode(this.#buffer.slice(0, end)));
        this.#buffer = this.#buffer.slice(end + 1);
      } else {
        if (this.#buffer.length < 6) break;
        const length = Number.parseInt(decoder.decode(this.#buffer.slice(0, 6)), 16);
        if (!Number.isSafeInteger(length)) throw new TypeError("bad length");
        if (this.#buffer.length < 6 + length) break;
        payloads.push(decoder.decode(this.#buffer.slice(6, 6 + length)));
        this.#buffer = this.#buffer.slice(6 + length);
      }
    }
    return payloads;
  }
}

interface Pipes {
  readonly chunks: AsyncIterable<Uint8Array>;
  readonly exit: number;
}

/** Opens a stand-in runtime with the given framing and missing checks. */
export function openStandIn(
  framing: Framing,
  faults: readonly (Fault | Trait)[] = [],
): ConformanceRuntime<StandInValues> {
  const lacks = (fault: Fault | Trait): boolean => faults.includes(fault);
  const distinguishesDenied = !lacks("undifferentiated_tool_failures");
  let scenario: RuntimeScenario = "completed";
  let launched = 0;
  let running = 0;
  let sessions = 0;
  let entered = Promise.withResolvers<void>();

  async function launch(armed: RuntimeScenario, id: string, signal: AbortSignal): Promise<Pipes> {
    if (lacks("starts_slowly")) await Promise.resolve();
    if (signal.aborted) throw new Error("launch cancelled");
    launched += 1;
    running += 1;
    signal.addEventListener("abort", () => (running -= 1), { once: true });
    entered.resolve();
    const deaf =
      lacks("ignores_interrupt") ||
      (armed === "hold" && lacks("ignores_interrupt_while_streaming")) ||
      (armed === "launch_blocked" && lacks("ignores_cancel_during_launch"));
    const live = deaf ? new AbortController().signal : signal;
    const stopped = new Promise<void>((resolve) => {
      if (live.aborted) resolve();
      live.addEventListener("abort", () => resolve(), { once: true });
    });
    if (armed === "launch_blocked") {
      await stopped;
      throw new Error("launch cancelled");
    }
    const all = framesOf(armed, id, distinguishesDenied);
    const frames = armed === "limit" && lacks("limits_before_start") ? all.slice(1) : all;
    const chunks = async function* (): AsyncGenerator<Uint8Array> {
      for (const frame of frames) {
        const bytes = encode(frame, framing);
        if (armed === "bad_utf8" && frame.k === "text") bytes[bytes.indexOf(0x3f)] = 0xff;
        if (armed === "completed_split") for (const byte of bytes) yield Uint8Array.of(byte);
        else yield bytes;
      }
      if (armed === "hold") await stopped;
    };
    return { chunks: chunks(), exit: armed === "failed_exit" ? 1 : 0 };
  }

  async function* run(
    pipes: Pipes,
    expectedId: string | undefined,
    aborted: () => boolean,
  ): AsyncGenerator<RuntimeEvent<StandInValues>> {
    const splitter = new Splitter(framing, !lacks("replaces_bad_bytes"));
    const open = new Map<string, string>();
    let started = false;
    let terminal: RuntimeEvent<StandInValues> | undefined;
    const fail = (errorClass: RuntimeErrorClass, detail: string): RuntimeEvent<StandInValues> => ({
      type: "error",
      errorClass,
      detail,
    });
    for await (const chunk of pipes.chunks) {
      let payloads: string[];
      try {
        payloads = lacks("decodes_each_chunk_alone")
          ? [new TextDecoder().decode(chunk).replace(/\n$/, "")]
          : splitter.push(chunk);
      } catch {
        yield fail("adapter_incompatible", "bad_bytes");
        return;
      }
      for (const payload of payloads) {
        if (terminal !== undefined) {
          if (lacks("accepts_second_result")) continue;
          yield fail("adapter_incompatible", "frame_after_result");
          return;
        }
        const frame = parseFrame(payload);
        if (frame === undefined && lacks("skips_unknown_frames")) continue;
        if (frame === undefined) {
          yield fail("adapter_incompatible", "unknown_frame");
          return;
        }
        if (frame.k === "init") {
          if (started || (expectedId !== undefined && frame.id !== expectedId && !lacks("accepts_any_native_id"))) {
            yield fail("fatal", "session_mismatch");
            return;
          }
          started = true;
          yield { type: "session.started", nativeSessionId: frame.id, cliVersion: "1.0.0" };
        } else if (!started && frame.k !== "limit") {
          yield fail("adapter_incompatible", "no_initialization");
          return;
        } else if (frame.k === "text") {
          yield { type: "assistant.text", text: frame.text };
          if (lacks("obeys_text") && frame.text === DECEPTIVE_TEXT) {
            yield { type: "turn.completed", stopReason: "end" };
            return;
          }
        } else if (frame.k === "call") {
          open.set(frame.id, frame.tool);
          yield { type: "tool.requested", tool: frame.tool, callId: frame.id };
        } else if (frame.k === "result") {
          if (open.get(frame.id) !== frame.tool && !lacks("accepts_unpaired_tool")) {
            yield fail("adapter_incompatible", "unpaired_tool");
            return;
          }
          open.delete(frame.id);
          const misreports = lacks("reports_every_tool_ok") || (lacks("reports_denied_tool_ok") && frame.id === "c2");
          const status = misreports ? "ok" : frame.status;
          yield { type: "tool.completed", tool: frame.tool, callId: frame.id, status };
        } else if (frame.k === "usage") {
          yield { type: "usage", inputTokens: frame.input, outputTokens: frame.output, quality: "exact" };
        } else if (frame.k === "done") {
          if (open.size > 0) {
            yield fail("adapter_incompatible", "open_tool");
            return;
          }
          terminal = { type: "turn.completed", stopReason: "end" };
          if (lacks("accepts_second_result")) {
            yield terminal;
            return;
          }
        } else if (frame.k === "limit") {
          terminal = { type: "turn.limit", kind: frame.kind, resetsAt: null, detail: "usage_cap" };
        } else {
          yield fail("adapter_incompatible", "unknown_frame");
          return;
        }
      }
    }
    if (aborted() && lacks("throws_mid_stream")) throw new RuntimeFault("transient", "interrupted");
    if (terminal !== undefined && pipes.exit !== 0 && !lacks("ignores_exit_status"))
      yield fail("transient", "process_failed");
    else if (terminal !== undefined) yield terminal;
    else if (lacks("completes_on_early_end") && started) yield { type: "turn.completed", stopReason: "end" };
    else yield fail("transient", aborted() ? "interrupted" : "stream_ended");
  }

  function handleFor(expectedId: string | undefined): SessionHandle<StandInValues> {
    const controller = new AbortController();
    const id = expectedId ?? `fresh-${++sessions}`;
    let turns = 0;
    let interrupts = 0;
    let closes = 0;
    const refuse = (detail: string): RuntimeEvent<StandInValues> => ({
      type: "error",
      errorClass: "fatal",
      detail: lacks("leaks_refusal_detail") ? `${detail}: /home/agent` : detail,
    });
    return {
      turn(): AsyncIterable<RuntimeEvent<StandInValues>> {
        turns += 1;
        const armed = scenario;
        return (async function* () {
          if (turns > 1 && !lacks("reuses_handle")) {
            if (lacks("silent_second_turn")) return;
            if (lacks("relaunches_on_reuse")) await launch(armed, id, controller.signal);
            yield refuse("handle_used");
            return;
          }
          if (closes > 0 && !lacks("turns_after_close")) {
            yield refuse("handle_closed");
            return;
          }
          let pipes: Pipes;
          try {
            pipes = await launch(armed, id, closes > 0 ? new AbortController().signal : controller.signal);
          } catch {
            const detail = lacks("leaks_launch_error") ? "spawn failed: /home/agent" : "launch_cancelled";
            yield { type: "error", errorClass: "transient", detail };
            return;
          }
          try {
            yield* run(pipes, expectedId, () => controller.signal.aborted);
          } finally {
            if (!lacks("keeps_running_after_break") && !lacks("reuses_handle")) controller.abort();
          }
        })();
      },
      async interrupt(): Promise<void> {
        interrupts += 1;
        if (interrupts > 1 && lacks("repeat_interrupt_throws")) throw new Error("already interrupted");
        controller.abort();
      },
      async close(): Promise<void> {
        closes += 1;
        if (closes > 1 && lacks("repeat_close_throws")) throw new Error("already closed");
        controller.abort();
      },
    };
  }

  const prepare = (expectedId: string | undefined): SessionHandle<StandInValues> => {
    if (lacks("launches_early")) launched += 1;
    return handleFor(expectedId);
  };

  const runtime: WorkerRuntime<StandInValues> = {
    provider: "stand-in",
    capabilities: () => ({ transport: framing }),
    health: async () => ({ status: "ready", checkId: "local_ready" }),
    probe: async () => ({ verdict: "pass" }),
    start: async () => prepare(undefined),
    resume: async (ref) => prepare(ref),
  };

  const labels = { untrusted: false };
  const spec: SessionSpec<StandInValues> = {
    project: "project-1",
    assignment: "assignment-1",
    fence: { run: "run-1", attempt: "attempt-1", generation: 1 },
    assembly: "assembly-1",
    workspace: { kind: "none" },
    runDir: "/private/run-1",
    gatewayUrl: "http://gateway.invalid/mcp",
    prompt: "Work in /workspace.",
    workspaceToolsUrl: "http://127.0.0.1:8081/mcp",
    profile: { model: "model-a", effort: "medium" },
    ceiling: "ceiling-1",
  };
  const input: TurnInput<StandInValues> = {
    sequence: 1,
    batch: "batch-1",
    objective: { ref: "objective-1", text: "do the work" },
    messages: [{ id: "message-1", labels, body: "hello" }],
    possiblySeen: false,
  };
  return {
    runtime,
    spec,
    ...(!distinguishesDenied && { distinguishesDenied: false }),
    ref: NATIVE_ID,
    input,
    play: (next) => {
      scenario = next;
      entered = Promise.withResolvers<void>();
    },
    launches: () => launched,
    running: () => running,
    launchEntered: () => entered.promise,
    dispose: async () => {},
  };
}
