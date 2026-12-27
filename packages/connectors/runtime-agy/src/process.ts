// One turn of the program: what is made ready for it and what its lines mean.

import {
  checkToken,
  type Ended,
  failure,
  HostProblem,
  OutputProblem,
  openTurn,
  type Reading,
  type RunFolder,
  readLines,
  SERVERS,
  type ServerUrls,
  stoppable,
} from "@acharapakha/factory-platform/host-program";
import type {
  RuntimeEvent,
  RuntimeValues,
  SessionHandle,
  SessionProfile,
} from "@acharapakha/factory-ports/worker-runtime";
import { INERT_TOOLS } from "./check-script.ts";
import { type Cause, type Frame, readFrames } from "./frames.ts";
import { checkAbove, checkUserPrograms, confirmProgram, type Program, userHome } from "./program.ts";
import { createRunFolder, programArguments, programInput, programName, programSwitches } from "./settings.ts";

/** One question to the program before a start. */
const ASK_MS = 20_000;
/** After an empty answer the program asks the model again at once, without end, and each time costs its whole input. */
const EMPTY_ANSWERS = 5;

export interface SessionPlan {
  readonly profile: SessionProfile;
  readonly tools: readonly string[];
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

const FAILURES: Readonly<Record<Exclude<Cause, "quota">, Ended>> = {
  rate: { type: "turn.limit", kind: "rate", resetsAt: null, detail: "provider_limit" },
  login: failure("auth", "login_refused"),
  provider: failure("transient", "provider_unavailable"),
  settings: failure("adapter_incompatible", "start_settings_refused"),
  unknown: failure("transient", "turn_failed"),
};

function failed({ cause, resetsInMs }: Extract<Result, { kind: "failed" }>): Ended {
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
    const response = await fetch(urls[name], { method: "POST", headers, body: OPENING, redirect: "error", signal });
    await response.body?.cancel();
    return response.ok;
  });
  const open = await Promise.all(answers).catch(() => [false]);
  if (!open.every(Boolean)) throw new HostProblem("transient", "tool_server_unavailable");
}

/** The turn's events. Returns how the turn ended by its output alone. */
async function* readTurn(plan: SessionPlan, reading: Reading, program: Program): AsyncGenerator<Event, Ended> {
  const own = new Map(plan.tools.map((tool) => [programName(tool), tool]));
  const open = new Map<string, string>();
  const seen = new Set<string>();
  let words = "";
  let blank = false;
  let empty = 0;
  let result: Result | undefined;
  for await (const line of readLines(reading.running.output)) {
    for (const frame of readFrames(line)) {
      if (reading.state === "stopping") continue;
      if (frame.kind === "session") {
        reading.started();
        yield { type: "session.started", nativeSessionId: frame.id, cliVersion: program.version };
        continue;
      }
      // Without a login or with a model it doesn't know, the program says so before it names a session.
      if (reading.state === "opening" && frame.kind === "failed") return failed(frame);
      reading.expectOpen();
      switch (frame.kind) {
        case "text":
          words += frame.text;
          if (!frame.done) break;
          blank = words.trim() === "";
          if (!blank) {
            empty = 0;
            yield { type: "assistant.text", text: words.trimEnd() };
          }
          words = "";
          break;
        case "retry":
          // Without an answer in between, the model wasn't reached. The program gives that up by itself.
          if (blank) empty += 1;
          blank = false;
          if (empty >= EMPTY_ANSWERS) throw new OutputProblem("transient", "empty_answers");
          break;
        case "tool": {
          blank = false;
          empty = 0;
          const { id, name, state } = frame;
          if (INERT_TOOLS.includes(name)) break;
          const tool = own.get(name) ?? name;
          if (state === "open") {
            // A long call may be reported again.
            if (open.get(id) === tool) break;
            if (seen.has(id)) throw new OutputProblem("adapter_incompatible", "call_repeated");
            seen.add(id);
            open.set(id, tool);
            yield { type: "tool.requested", tool, callId: id };
            break;
          }
          if (!own.has(name) && state !== "missing") throw hostTool();
          if (open.get(id) !== tool) throw new OutputProblem("adapter_incompatible", "answer_without_call");
          open.delete(id);
          // The program goes on without a server that didn't answer it or refused the token.
          if (own.has(name) && state === "missing") throw new OutputProblem("transient", "tool_server_unavailable");
          yield { type: "tool.completed", tool, callId: id, status: state === "missing" ? "denied" : state };
          break;
        }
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
  if (reading.state !== "stopping" && [...open.values()].some((tool) => !plan.tools.includes(tool))) throw hostTool();
  if (result === undefined) return failure("transient", "output_ended_early");
  if (result.kind === "failed") return failed(result);
  // Nobody knows what such a call did.
  return open.size > 0 ? failure("transient", "call_left_open") : { type: "turn.completed", stopReason: "end" };
}

/** A handle for one turn. Nothing is started, written or sent before `turn` is read. */
export function openSession<V extends RuntimeValues>(plan: SessionPlan): SessionHandle<V> {
  const { profile, tools, urls, rules, runDir } = plan;
  const handle = openTurn<Program, Event>({
    format: (parts) => programInput(parts.join("\n\n")),
    ...(plan.stillChecked && { stillChecked: plan.stillChecked }),
    prepare: async (signal, keep) => {
      await stoppable(plan.program(signal), signal);
      const token = await stoppable(plan.token(signal), signal);
      checkToken(token);
      const folder = await createRunFolder(runDir, { rules, urls, token, tools });
      keep(folder);
      await plan.prepare?.(folder);
      // The user can add a hook, and the launcher can get another program, during the wait for the token.
      const program = await stoppable(plan.program(signal), signal);
      await checkAbove(folder.root);
      await stoppable(checkServers(urls, token, signal), signal);
      await stoppable(checkUserPrograms(program, userHome(), ASK_MS, signal), signal);
      await stoppable(confirmProgram(program, signal), signal);
      return {
        program,
        command: {
          path: program.path,
          args: programArguments(profile, tools),
          env: programSwitches(process.env, folder.tmp),
          cwd: folder.cwd,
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
