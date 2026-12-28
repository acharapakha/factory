// One turn of the program: what is made ready for it and what its lines mean.

import {
  checkToken,
  type Ended,
  failure,
  OutputProblem,
  openTurn,
  type Reading,
  readLines,
  type ServerUrls,
  stoppable,
} from "@acharapakha/factory-platform/host-program";
import type {
  RuntimeEvent,
  RuntimeValues,
  SessionHandle,
  SessionProfile,
} from "@acharapakha/factory-ports/worker-runtime";
import { type Cause, type Frame, RESOURCE_READERS, readFrames } from "./frames.ts";
import { checkUserRules, confirmProgram, type Program } from "./program.ts";
import { createRunFolder, programArguments, type RunFolder, sessionEnvironment } from "./settings.ts";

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

const FAILURES: Readonly<Record<Cause, Ended>> = {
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
function refusedStart(complaint: string): Ended {
  if (complaint.includes("required MCP servers failed to initialize"))
    return failure("transient", "tool_server_unavailable");
  if (/Unknown feature flag|unknown configuration field|unexpected argument/.test(complaint))
    return failure("adapter_incompatible", "start_settings_refused");
  return failure("transient", "output_ended_early");
}

/** The turn's events. Returns how the turn ended by its output alone. */
async function* readTurn(plan: SessionPlan, reading: Reading, program: Program): AsyncGenerator<Event, Ended> {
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
  for await (const line of readLines(reading.running.output)) {
    for (const frame of readFrames(line)) {
      if (reading.state === "stopping") continue;
      if (frame.kind === "session") {
        reading.started();
        yield { type: "session.started", nativeSessionId: frame.id, cliVersion: program.version };
        continue;
      }
      // Outside the open turn these lines mean nothing, and they break nothing.
      if (frame.kind === "working") {
        if (reading.state === "streaming") yield { type: "working" };
        continue;
      }
      reading.expectOpen();
      switch (frame.kind) {
        case "turn":
          if (begun) throw new OutputProblem("adapter_incompatible", "second_turn");
          begun = true;
          break;
        case "text":
          yield { type: "assistant.text", text: frame.text };
          break;
        case "call":
          allow(plan, frame.tool);
          yield begin(frame.id, frame.tool);
          break;
        case "answer":
          if (open.get(frame.id) !== frame.tool) throw new OutputProblem("adapter_incompatible", "answer_without_call");
          open.delete(frame.id);
          yield { type: "tool.completed", tool: frame.tool, callId: frame.id, status: frame.status };
          break;
        case "stray":
          // The line is the same for a tool that ran, so only names that the check saw refused may pass.
          if (!plan.refusedNames.includes(frame.tool))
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
          reading.finished();
          if (frame.kind === "completed" || Object.values(frame.usage).some(Boolean))
            yield { type: "usage", ...frame.usage, quality: "exact" };
          break;
      }
    }
  }
  if (result?.kind === "failed") return FAILURES[result.cause];
  if (result === undefined)
    return reading.state === "opening"
      ? refusedStart(await reading.running.complaint())
      : failure("transient", "output_ended_early");
  // The model may end its turn while its script still waits for a call. Nobody then knows what the call did.
  return open.size > 0 ? failure("transient", "call_left_open") : { type: "turn.completed", stopReason: "end" };
}

/** A call must be of this session's tools, or one of the three that only read what its servers offer. */
function allow(plan: SessionPlan, tool: string): void {
  const own = plan.tools.includes(tool);
  if (!own && !RESOURCE_READERS.some((name) => tool === `mcp__codex__${name}`))
    throw new OutputProblem("adapter_incompatible", "host_tool_answered");
}

/** A handle for one turn. Nothing is started, written or sent before `turn` is read. */
export function openSession<V extends RuntimeValues>(plan: SessionPlan): SessionHandle<V> {
  const { profile, tools, urls, rules, runDir } = plan;
  const handle = openTurn<Program, Event>({
    format: (parts) => parts.join("\n\n"),
    ...(plan.stillChecked && { stillChecked: plan.stillChecked }),
    prepare: async (signal, keep) => {
      const program = await stoppable(plan.program(signal), signal);
      await checkUserRules();
      const token = await stoppable(plan.token(signal), signal);
      checkToken(token);
      const { base, catalogue } = program;
      const folder = await createRunFolder(runDir, { rules, base, catalogue });
      keep(folder);
      await plan.prepare?.(folder);
      await stoppable(confirmProgram(program, signal), signal);
      // The launcher can stay the same while the program behind it changes during the token wait.
      await stoppable(plan.program(signal), signal);
      return {
        program,
        command: {
          path: program.path,
          args: programArguments(profile, folder, urls, tools),
          env: sessionEnvironment(process.env, folder.tmp, token),
          cwd: folder.cwd,
          complaint: true,
        },
      };
    },
    read: async function* (reading, program) {
      try {
        return yield* readTurn(plan, reading, program);
      } catch (error) {
        if (error instanceof OutputProblem && error.reason === "host_tool_answered") plan.onHostTool?.();
        throw error;
      }
    },
  });
  // Only `rate_limit_observed` carries a value of V, and this connector never yields it.
  return { ...handle, turn: (input) => handle.turn(input) as AsyncGenerator<RuntimeEvent<V>> };
}
