// One turn of the program: what is made ready for it and what its lines mean.

import {
  checkToken,
  type Ended,
  failure,
  HostProblem,
  OutputProblem,
  openTurn,
  type Reading,
  readLines,
  type ServerUrls,
  sameProgram,
  stoppable,
} from "@acharapakha/factory-platform/host-program";
import type {
  RuntimeEvent,
  RuntimeValues,
  SessionHandle,
  SessionProfile,
} from "@acharapakha/factory-ports/worker-runtime";
import { type Cause, type Frame, RESOURCE_READERS, readFrames } from "./frames.ts";
import { confirmProgram, type Program } from "./program.ts";
import { createRunFolder, programArguments, sessionEnvironment } from "./settings.ts";

export interface SessionPlan {
  readonly profile: SessionProfile;
  readonly tools: readonly string[];
  readonly runDir: string;
  readonly program: Program;
  readProgram(signal: AbortSignal): Promise<Program>;
  readonly rules: string;
  readonly urls: ServerUrls;
  token(signal: AbortSignal): Promise<string>;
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
      if (
        (frame.kind === "call" || frame.kind === "answer") &&
        !plan.tools.includes(frame.tool) &&
        !RESOURCE_READERS.includes(frame.tool)
      )
        throw new OutputProblem("adapter_incompatible", "host_tool_answered");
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
          yield begin(frame.id, frame.tool);
          break;
        case "answer":
          if (open.get(frame.id) !== frame.tool) throw new OutputProblem("adapter_incompatible", "answer_without_call");
          open.delete(frame.id);
          yield { type: "tool.completed", tool: frame.tool, callId: frame.id, status: frame.status };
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

/** A handle for one turn. Nothing is started, written or sent before `turn` is read. */
export function openSession<V extends RuntimeValues>(plan: SessionPlan): SessionHandle<V> {
  const { profile, tools, urls, rules, runDir } = plan;
  const handle = openTurn<Program, Event>({
    format: (parts) => parts.join("\n\n"),
    prepare: async (signal, keep) => {
      const { program } = plan;
      const token = await stoppable(plan.token(signal), signal);
      checkToken(token);
      const { base, catalogue } = program;
      const folder = await createRunFolder(runDir, { rules, base, catalogue });
      keep(folder);
      await stoppable(confirmProgram(program, signal), signal);
      // The launcher can stay the same while the program behind it changes during the token wait.
      if (!sameProgram(program, await stoppable(plan.readProgram(signal), signal)))
        throw new HostProblem("fatal", "program_changed");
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
    read: (reading, program) => readTurn(plan, reading, program),
  });
  // Only `rate_limit_observed` carries a value of V, and this connector never yields it.
  return { ...handle, turn: (input) => handle.turn(input) as AsyncGenerator<RuntimeEvent<V>> };
}
