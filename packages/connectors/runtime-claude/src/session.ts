// One turn of the program: what is made ready for it and what its frames mean.

import { randomUUID } from "node:crypto";
import type { Id, QuotaWindow } from "@acharapakha/factory-contracts";
import { MAX_REPORTED_QUOTA_WAIT_MS } from "@acharapakha/factory-contracts/temporal";
import {
  type Ended,
  type Environment,
  failure,
  OutputProblem,
  openTurn,
  type Reading,
  readLines,
  SERVERS,
  stoppable,
} from "@acharapakha/factory-platform/host-program";
import { sameNames } from "@acharapakha/factory-platform/host-program/check";
import type {
  RuntimeErrorClass,
  RuntimeEvent,
  SessionHandle,
  SessionProfile,
} from "@acharapakha/factory-ports/worker-runtime";
import { type Frame, readFrames } from "./frames.ts";
import type { ClaudeValues } from "./index.ts";
import { confirmProgram, type Program } from "./program.ts";
import {
  createRunFolder,
  type FolderContent,
  type NativeSession,
  programArguments,
  type RunFolder,
  sessionEnvironment,
} from "./settings.ts";

export interface SessionPlan {
  readonly native: NativeSession;
  readonly profile: SessionProfile;
  readonly tools: readonly string[];
  readonly account?: Id;
  readonly runDir: string;
  /** Gives the program to start, or refuses when it isn't the one that was checked. */
  program(signal: AbortSignal): Promise<Program>;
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

function limitVerdict(rejected: readonly ActiveLimit[]): Ended {
  const kind = rejected.some((limit) => limit.kind === "quota") ? "quota" : "rate";
  let resetsAt: string | null = null;
  if (rejected.length > 0 && rejected.every((limit) => limit.resetsAt !== undefined)) {
    for (const limit of rejected) {
      if (limit.resetsAt !== undefined && (resetsAt === null || limit.resetsAt > resetsAt)) resetsAt = limit.resetsAt;
    }
  }
  return { type: "turn.limit", kind, resetsAt, detail: "provider_limit" };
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

/** The provider turned the request down, so it did no work for it. */
const turnedDown = ({ failed, loggedOut, rateLimited, status }: Result) =>
  failed && (loggedOut || status === 401 || status === 403 || status === 429 || (status === undefined && rateLimited));

/** How the turn ended by what the program said. Only a plain success with a normal stop completes it. */
function verdict(result: Result, rejected: readonly ActiveLimit[]): Ended {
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

/** The turn's events. Returns how the turn ended by its output alone. */
async function* readTurn(
  plan: SessionPlan,
  reading: Reading,
  program: Program,
  foreign: Map<string, string>,
): AsyncGenerator<Event, Ended> {
  const open = new Map<string, string>();
  const seen = new Set<string>();
  const windows = new Map<string, QuotaWindow>();
  const unnamed: RateLimit[] = [];
  let quotaIgnored = false;
  let result: Result | undefined;
  /** A line that the model may have worked for, or another try. What it used can be missing in the result. */
  let worked = false;
  let refusals = 0;
  for await (const line of readLines(reading.running.output)) {
    const frames = readFrames(line, plan.native.id);
    if (frames.length === 0) worked = true;
    for (const frame of frames) {
      if (reading.state === "stopping") continue;
      if (frame.kind === "provider_error") {
        if (!frame.alone || ++refusals > 1) worked = true;
        continue;
      }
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
        plan.check?.onTools(frame.tools);
        checkInit(frame, plan, program);
        reading.started();
        plan.onStarted?.(program);
        yield { type: "session.started", nativeSessionId: frame.sessionId, cliVersion: frame.version };
        continue;
      }
      // Outside the open turn these lines mean nothing, and they break nothing.
      if (frame.kind === "working") {
        worked = true;
        if (reading.state === "streaming") yield { type: "working" };
        continue;
      }
      reading.expectOpen();
      switch (frame.kind) {
        case "text":
          worked = true;
          if (frame.text !== "") yield { type: "assistant.text", text: frame.text };
          break;
        case "call":
          if (seen.has(frame.id)) throw new OutputProblem("adapter_incompatible", "call_repeated");
          worked = true;
          seen.add(frame.id);
          open.set(frame.id, frame.tool);
          if (!plan.tools.includes(frame.tool)) foreign.set(frame.id, frame.tool);
          yield { type: "tool.requested", tool: frame.tool, callId: frame.id };
          break;
        case "answer": {
          const tool = open.get(frame.id);
          if (tool === undefined) throw new OutputProblem("adapter_incompatible", "answer_without_call");
          open.delete(frame.id);
          if (foreign.has(frame.id)) {
            if (frame.absentTool !== tool) throw new OutputProblem("adapter_incompatible", "host_tool_answered");
            foreign.delete(frame.id);
          }
          const status = frame.denied ? "denied" : frame.failed ? "error" : "ok";
          yield { type: "tool.completed", tool, callId: frame.id, status };
          break;
        }
        case "result":
          result = frame;
          reading.finished();
          // After a failure zeros are no measurement, unless the provider refused before the model did anything.
          if (!frame.failed || Object.values(frame.usage).some(Boolean) || (turnedDown(frame) && !worked))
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
  if (reading.state !== "stopping" && currentWindows.length > 0) {
    yield {
      type: "rate_limit_observed",
      observation: {
        variant: "observed",
        provider: "claude",
        providerAccountRef: plan.account ?? "host-login",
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

/** A handle for one turn. Nothing is started, written or sent before `turn` is read. */
export function openSession(plan: SessionPlan): SessionHandle<ClaudeValues> {
  const { check, native, profile, runDir } = plan;
  return openTurn<Program, Event>({
    // One message. Every part starts with a fixed line, so no text of a ticket stands where the program looks for a command.
    format: (parts) => {
      const content = parts.map((text) => ({ type: "text", text }));
      return `${JSON.stringify({ type: "user", message: { role: "user", content } })}\n`;
    },
    ...(plan.stillChecked && { stillChecked: plan.stillChecked }),
    prepare: async (signal, keep) => {
      const program = await stoppable(plan.program(signal), signal);
      const content = await stoppable(plan.content(signal), signal);
      const folder = await createRunFolder(runDir, content);
      keep(folder);
      await check?.prepare(folder);
      const closed = sessionEnvironment(process.env, folder.tmp);
      await stoppable(confirmProgram(program, signal), signal);
      // The launcher can stay the same while the program behind it changes during the token wait.
      await stoppable(plan.program(signal), signal);
      return {
        program,
        command: {
          path: program.path,
          args: [...programArguments(profile, folder, native), ...(check?.extraArguments ?? [])],
          env: check?.environment(closed) ?? closed,
          cwd: folder.cwd,
        },
      };
    },
    read: async function* (reading, program) {
      /** Calls of tools that aren't in the list, by ID, until the program has refused them. */
      const foreign = new Map<string, string>();
      try {
        return yield* readTurn(plan, reading, program, foreign);
      } finally {
        // Also when the turn ended before the answer came: nothing then shows that the call was refused.
        if (foreign.size > 0) plan.onHostTool?.();
      }
    },
  });
}
