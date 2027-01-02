// One turn of the program: what is made ready for it and what its frames mean.

import { randomUUID } from "node:crypto";
import type { Id, QuotaWindow } from "@acharapakha/factory-contracts";
import { MAX_REPORTED_QUOTA_WAIT_MS } from "@acharapakha/factory-contracts/temporal";
import {
  type Ended,
  failure,
  HostProblem,
  type launch,
  OutputProblem,
  openTurn,
  type Reading,
  readLines,
  SERVERS,
  sameProgram,
  stoppable,
} from "@acharapakha/factory-platform/host-program";
import { sameNames } from "@acharapakha/factory-platform/host-program/check";
import type {
  RuntimeErrorClass,
  RuntimeEvent,
  SessionHandle,
  SessionProfile,
  UsageReport,
} from "@acharapakha/factory-ports/worker-runtime";
import { type Frame, missingConversation, readFrames } from "./frames.ts";
import type { ClaudeValues } from "./index.ts";
import { confirmProgram, type Program } from "./program.ts";
import {
  createRunFolder,
  type FolderContent,
  type NativeSession,
  programArguments,
  sessionEnvironment,
} from "./settings.ts";
import { claudeCheckpoint, claudeMeter } from "./usage.ts";

export interface SessionPlan {
  readonly native: NativeSession;
  readonly profile: SessionProfile;
  readonly tools: readonly string[];
  readonly account?: Id;
  readonly runDir: string;
  readonly program: Program;
  readProgram(signal: AbortSignal): Promise<Program>;
  content(signal: AbortSignal): Promise<FolderContent>;
  /** The session exists from here on, opened by this program. */
  onStarted?(program: Program): void;
  forget(): void;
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
const turnedDown = ({ failed, loggedOut, rateLimited, billingLimited, status }: Result) =>
  failed &&
  (loggedOut ||
    billingLimited ||
    status === 401 ||
    status === 403 ||
    status === 429 ||
    (status === undefined && rateLimited));

/** How the turn ended by what the program said. Only a plain success with a normal stop completes it. */
function verdict(result: Result, rejected: readonly ActiveLimit[]): Ended {
  if (result.loggedOut) return failure("auth", "login_missing");
  if (result.status === 401 || result.status === 403) return failure("auth", "login_refused");
  if (result.failed && result.billingLimited) return limitVerdict(rejected.length ? rejected : [{ kind: "quota" }]);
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
  report?: UsageReport,
): AsyncGenerator<Event, Ended> {
  const open = new Map<string, string>();
  const meter = claudeMeter();
  const seen = new Set<string>();
  const windows = new Map<string, QuotaWindow>();
  const unnamed: RateLimit[] = [];
  let quotaIgnored = false;
  let result: Result | undefined;
  /** A line that the model may have worked for, or another try. What it used can be missing in the result. */
  let worked = false;
  let refusals = 0;
  let refusedSession = false;
  for await (const line of readLines(reading.running.output)) {
    // Read on to the end: a new conversation may only go on in the same files if nothing else was said.
    if (refusedSession) throw new OutputProblem("adapter_incompatible", "frame_after_result");
    const frames = readFrames(line, plan.native.id, reading.state === "opening" && plan.native.mode === "resume");
    if (frames.length === 0) worked = true;
    for (const frame of frames) {
      if (frame.kind === "session_unknown") {
        refusedSession = true;
        continue;
      }
      if (frame.kind === "counts") {
        if (reading.state === "streaming" || reading.state === "stopping") {
          worked = true;
          const running = meter.observe(frame);
          await report?.(running ?? {});
        }
        continue;
      }
      if (reading.state === "stopping") {
        if (frame.kind === "text") yield { type: "assistant.text", text: frame.text, dropped: true };
        if (frame.kind === "result" && !result && Object.values(frame.usage).some(Boolean)) {
          result = frame;
          if (meter.covers(frame.usage)) await report?.(frame.usage);
        }
        continue;
      }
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
        checkInit(frame, plan, program);
        reading.started();
        plan.onStarted?.(program);
        yield { type: "session.started", nativeSessionId: frame.sessionId, cliVersion: frame.version };
        continue;
      }
      // Outside the open turn these lines mean nothing, and they break nothing.
      if (frame.kind === "working") {
        worked = true;
        if (reading.state === "streaming") {
          yield { type: "working" };
          // A message without words can be the last one, and then the one before it is not.
          if (frame.message !== undefined) yield { type: "assistant.text", text: "", message: frame.message };
        }
        continue;
      }
      reading.expectOpen();
      switch (frame.kind) {
        case "text":
          worked = true;
          yield {
            type: "assistant.text",
            text: frame.text,
            ...(frame.message !== undefined && { message: frame.message }),
          };
          break;
        case "call":
          if (seen.has(frame.id)) throw new OutputProblem("adapter_incompatible", "call_repeated");
          worked = true;
          seen.add(frame.id);
          open.set(frame.id, frame.tool);
          if (!plan.tools.includes(frame.tool)) foreign.set(frame.id, frame.tool);
          yield {
            type: "tool.requested",
            tool: frame.tool,
            callId: frame.id,
            ...(frame.message !== undefined && { message: frame.message }),
          };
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
          if (
            meter.covers(frame.usage) &&
            (!frame.failed || Object.values(frame.usage).some(Boolean) || (turnedDown(frame) && !worked))
          )
            yield { type: "usage", ...frame.usage, quality: "exact" };
          break;
      }
    }
  }
  if (refusedSession) return failure("transient", "session_unknown");
  if (result === undefined) {
    if (reading.pausing && reading.state === "streaming" && open.size === 0)
      return failure("transient", "paused_for_remark");
    if (
      reading.state === "opening" &&
      plan.native.mode === "resume" &&
      missingConversation.test(await reading.running.complaint())
    )
      return failure("transient", "session_unknown");
    return failure("transient", "output_ended_early");
  }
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
  if (
    reading.pausing &&
    open.size === 0 &&
    end.type === "error" &&
    end.detail === "turn_failed" &&
    result.failed &&
    result.subtype === "error_during_execution" &&
    result.terminalReason === "aborted_streaming"
  )
    return failure("transient", "paused_for_remark");
  return end.type === "turn.completed" && open.size > 0 ? failure("adapter_incompatible", "call_left_open") : end;
}

/** A handle for one turn. Nothing is started, written or sent before `turn` is read. */
export function openSession(plan: SessionPlan, start?: typeof launch): SessionHandle<ClaudeValues> {
  const { native, profile, runDir } = plan;
  let report: UsageReport | undefined;
  const handle = openTurn<Program, Event>({
    ...(start && { launch: start }),
    // One message. Every part starts with a fixed line, so no text of a ticket stands where the program looks for a command.
    format: (parts) => {
      const content = parts.map((text) => ({ type: "text", text }));
      return `${JSON.stringify({ type: "user", message: { role: "user", content } })}\n`;
    },
    prepare: async (signal, keep) => {
      const { program } = plan;
      const content = await stoppable(plan.content(signal), signal);
      const folder = await createRunFolder(runDir, content);
      keep(folder);
      const closed = sessionEnvironment(process.env, folder.tmp);
      await stoppable(confirmProgram(program, signal), signal);
      // The launcher can stay the same while the program behind it changes during the token wait.
      if (!sameProgram(program, await stoppable(plan.readProgram(signal), signal)))
        throw new HostProblem("fatal", "program_changed");
      return {
        program,
        command: {
          path: program.path,
          args: programArguments(profile, folder, native),
          env: closed,
          cwd: folder.cwd,
          complaint: true,
        },
      };
    },
    read: async function* (reading, program) {
      /** Calls of tools that aren't in the list, by ID, until the program has refused them. */
      const foreign = new Map<string, string>();
      try {
        return yield* readTurn(plan, reading, program, foreign, report);
      } finally {
        // Also when the turn ended before the answer came: nothing then shows that the call was refused.
        if (foreign.size > 0) plan.forget();
      }
    },
  });
  return {
    ...handle,
    async measureUsage(observe) {
      report = observe;
      return claudeCheckpoint(native);
    },
  };
}
