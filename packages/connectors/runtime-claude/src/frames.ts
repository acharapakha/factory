// Reads the program's output: one JSON object per line. A frame this file doesn't know stops the turn, because
// it means the program changed. Quota is advisory, so an unsupported quota frame is ignored.

import { formats } from "@acharapakha/factory-contracts";
import type { RuntimeErrorClass } from "@acharapakha/factory-ports/worker-runtime";

const FRAME_BYTES = 16 * 1024 * 1024;
const TURN_BYTES = 256 * 1024 * 1024;

/** Why the output can't be used: a class and a fixed code, never the output itself. */
export class OutputProblem extends Error {
  readonly errorClass: RuntimeErrorClass;
  readonly reason: string;

  constructor(errorClass: RuntimeErrorClass, reason: string) {
    super(reason);
    this.errorClass = errorClass;
    this.reason = reason;
  }
}

export interface Usage {
  readonly inputTokens?: number;
  readonly outputTokens?: number;
  readonly cachedTokens?: number;
}

export type RateLimitStatus = "allowed" | "allowed_warning" | "rejected";
export type FieldReading<T> = { readonly kind: "present"; readonly value: T } | { readonly kind: "absent" | "invalid" };

export type Frame =
  | {
      readonly kind: "init";
      readonly sessionId: string;
      readonly version: string;
      readonly tools: readonly string[];
      readonly servers: readonly { readonly name: string; readonly status: string }[];
      readonly permissionMode: string;
      readonly apiKeySource: string;
      /** How many skills and slash commands the program offers. */
      readonly extras: number;
    }
  | { readonly kind: "text"; readonly text: string }
  | { readonly kind: "call"; readonly id: string; readonly tool: string }
  | {
      readonly kind: "answer";
      readonly id: string;
      readonly failed: boolean;
      /** The program refused the call: no such tool, or no permission. */
      readonly denied: boolean;
      /** The tool the refusal says this session doesn't have. */
      readonly absentTool: string | undefined;
    }
  | {
      readonly kind: "result";
      readonly sessionId: string;
      readonly subtype: string;
      readonly failed: boolean;
      readonly stopReason: string | undefined;
      readonly terminalReason: string | undefined;
      /** The status of the provider's answer when that is what failed. */
      readonly status: number | undefined;
      readonly rateLimited: boolean;
      readonly loggedOut: boolean;
      readonly usage: Usage;
    }
  | { readonly kind: "quota_ignored" }
  | {
      readonly kind: "rate_limit";
      readonly status: RateLimitStatus;
      readonly window: string | undefined;
      readonly reset: FieldReading<string>;
      readonly remaining: FieldReading<number>;
      readonly creditsRequired: boolean;
    };

type Fields = Readonly<Record<string, unknown>>;

export const isFields = (value: unknown): value is Fields =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const UNKNOWN = "unknown_frame";
const unknown = () => new OutputProblem("adapter_incompatible", UNKNOWN);

/** Whether a reason says that a line was unknown. Its name follows, when it has one. */
export const isUnknownFrame = (reason: string): boolean => reason === UNKNOWN || reason.startsWith(`${UNKNOWN}_`);

const NAME = /^[A-Za-z0-9_]{1,64}$/;
/** The longest reason that a lost turn can carry. */
const REASON_LENGTH = 64;

/** Names an unknown line by its type and subtype. Nothing else of a line may reach a stored reason. */
function named({ type, subtype }: Fields): OutputProblem {
  const names: string[] = [];
  for (const name of [type, subtype]) {
    if (typeof name !== "string" || !NAME.test(name)) break;
    names.push(name.toLowerCase());
  }
  return new OutputProblem("adapter_incompatible", [UNKNOWN, ...names].join("_").slice(0, REASON_LENGTH));
}

function text(fields: Fields, name: string): string {
  const value = fields[name];
  if (typeof value !== "string") throw unknown();
  return value;
}

function list(fields: Fields, name: string): readonly unknown[] {
  const value = fields[name];
  if (!Array.isArray(value)) throw unknown();
  return value;
}

function count(fields: Fields, name: string): number | undefined {
  const value = fields[name];
  if (value === undefined || value === null) return undefined;
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 0) throw unknown();
  return value;
}

function blocks(fields: Fields): readonly Fields[] {
  const message = fields.message;
  if (!isFields(message)) throw unknown();
  // Only this session's own messages: a subagent's would carry the call that started it.
  if (fields.parent_tool_use_id !== null) throw new OutputProblem("adapter_incompatible", "subagent_started");
  return list(message, "content").map((block) => {
    if (!isFields(block)) throw unknown();
    return block;
  });
}

function initialization(fields: Fields): Frame {
  return {
    kind: "init",
    sessionId: text(fields, "session_id"),
    version: text(fields, "claude_code_version"),
    tools: list(fields, "tools").map((tool) => {
      if (typeof tool !== "string") throw unknown();
      return tool;
    }),
    servers: list(fields, "mcp_servers").map((server) => {
      if (!isFields(server)) throw unknown();
      return { name: text(server, "name"), status: text(server, "status") };
    }),
    permissionMode: text(fields, "permissionMode"),
    apiKeySource: text(fields, "apiKeySource"),
    extras: list(fields, "skills").length + list(fields, "slash_commands").length,
  };
}

function assistant(fields: Fields): Frame[] {
  const frames = blocks(fields).flatMap((block): Frame[] => {
    switch (block.type) {
      case "text":
        return [{ kind: "text", text: text(block, "text") }];
      case "tool_use":
        return [{ kind: "call", id: text(block, "id"), tool: text(block, "name") }];
      case "thinking":
      case "redacted_thinking":
        return [];
      default:
        throw unknown();
    }
  });
  // The program writes a provider's error as if the model had said it. The result frame carries it as a code.
  return typeof fields.error === "string" ? frames.filter((frame) => frame.kind !== "text") : frames;
}

/** The program's answer to a call of a tool that is off. */
const ABSENT = /^<tool_use_error>Error: No such tool available: ([A-Za-z0-9_-]+)(?=[.\s<])/;
/** Which tool an answer says is not there. Undefined: the answer is something else. */
export const absentTool = (answer: string): string | undefined => ABSENT.exec(answer)?.[1];
const REFUSED = /^(?:<tool_use_error>Error: No such tool available: |Permission to use \S+ has been denied)/;

function user(fields: Fields): Frame[] {
  return blocks(fields).flatMap((block): Frame[] => {
    switch (block.type) {
      case "tool_result": {
        const failed = block.is_error === true;
        const said = failed && typeof block.content === "string" ? block.content : "";
        const id = text(block, "tool_use_id");
        return [{ kind: "answer", id, failed, denied: REFUSED.test(said), absentTool: absentTool(said) }];
      }
      // The program's own notes to the model, such as "interrupted".
      case "text":
        return [];
      default:
        throw unknown();
    }
  });
}

function result(fields: Fields): Frame {
  const usage = fields.usage;
  if (!isFields(usage) || typeof fields.is_error !== "boolean") throw unknown();
  const fresh = count(usage, "input_tokens");
  const written = count(usage, "cache_creation_input_tokens");
  const cached = count(usage, "cache_read_input_tokens");
  const output = count(usage, "output_tokens");
  return {
    kind: "result",
    sessionId: text(fields, "session_id"),
    subtype: text(fields, "subtype"),
    failed: fields.is_error,
    stopReason: typeof fields.stop_reason === "string" ? fields.stop_reason : undefined,
    terminalReason: typeof fields.terminal_reason === "string" ? fields.terminal_reason : undefined,
    status: count(fields, "api_error_status"),
    rateLimited: fields.api_error_type === "rate_limit_error",
    loggedOut: fields.api_error === "no_credential",
    usage: {
      // With a part missing the sum would look whole and be too small.
      ...(fresh === undefined || written === undefined || cached === undefined
        ? {}
        : { inputTokens: fresh + written + cached }),
      ...(output === undefined ? {} : { outputTokens: output }),
      ...(cached === undefined ? {} : { cachedTokens: cached }),
    },
  };
}

/**
 * Whether a system line only reports progress, as the program was seen to print it in the middle of good work. After a
 * failed shortening it goes on too, or its result says that the conversation is too long.
 */
function reportsProgress(fields: Fields): boolean {
  const { subtype, status, compact_result: shortened, permissionMode } = fields;
  switch (subtype) {
    case "thinking_tokens":
    case "api_retry":
      return true;
    // The program shortens a long conversation, or has tried to. A status can also tell another permission mode.
    case "status":
      return (
        ownLine(fields) &&
        permissionMode === undefined &&
        (status === "compacting" || (status === null && (shortened === "success" || shortened === "failed")))
      );
    // The conversation was shortened here. The work goes on in the same session.
    case "compact_boundary":
      return ownLine(fields);
    default:
      return false;
  }
}

const WINDOW_KINDS = ["five_hour", "seven_day", "seven_day_opus", "seven_day_sonnet", "overage"] as const;
const MAX_INSTANT_MS = 253_402_300_799_999;
const RFC_3339 = /^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2}:\d{2})(?:\.(\d{1,9}))?(Z|([+-])(\d{2}):(\d{2}))$/;

/** Converts Unix seconds, 13-digit Unix milliseconds or an RFC 3339 timestamp with an explicit offset to the canonical UTC wire instant. */
function parseReset(value: unknown): string | undefined {
  if (typeof value === "number") {
    if (!Number.isFinite(value) || value <= 0) return undefined;
    const ms = Math.round(value >= 1e12 ? value : value * 1_000);
    if (ms <= 0 || ms > MAX_INSTANT_MS) return undefined;
    const iso = new Date(ms).toISOString();
    return formats["date-time"](iso) ? iso : undefined;
  }
  if (typeof value !== "string") return undefined;
  const match = RFC_3339.exec(value);
  if (match === null) return undefined;
  const [, date = "", time = "", fraction = "", zone = "", sign = "", hours = "0", minutes = "0"] = match;
  if (!formats["date-time"](`${date}T${time}.000Z`)) return undefined;
  const offsetHours = Number(hours);
  const offsetMinutes = Number(minutes);
  if (zone !== "Z" && (offsetHours > 23 || offsetMinutes > 59)) return undefined;
  const localMs = Date.parse(`${date}T${time}.000Z`) + Math.round(Number(`0.${fraction}`) * 1_000);
  const offsetMs = zone === "Z" ? 0 : (sign === "+" ? 1 : -1) * (offsetHours * 3_600_000 + offsetMinutes * 60_000);
  const utcMs = localMs - offsetMs;
  if (utcMs < 0 || utcMs > MAX_INSTANT_MS) return undefined;
  const iso = new Date(utcMs).toISOString();
  return formats["date-time"](iso) ? iso : undefined;
}

function rateLimit(fields: Fields): Frame {
  const ignored = { kind: "quota_ignored" } as const;
  if (!isFields(fields.rate_limit_info)) return ignored;
  const info = fields.rate_limit_info;
  const { status } = info;
  if (status !== "allowed" && status !== "allowed_warning" && status !== "rejected") return ignored;

  const camelWindow = info.rateLimitType ?? undefined;
  const snakeWindow = info.rate_limit_type ?? undefined;
  const name = camelWindow ?? snakeWindow;
  const window = WINDOW_KINDS.find((kind) => kind === name);
  if ((name !== undefined && window === undefined) || (snakeWindow !== undefined && snakeWindow !== window))
    return ignored;

  const camelReset = info.resetsAt ?? undefined;
  const snakeReset = info.resets_at ?? undefined;
  const parsed = parseReset(camelReset ?? snakeReset);
  const reset: FieldReading<string> =
    camelReset === undefined && snakeReset === undefined
      ? { kind: "absent" }
      : parsed === undefined || (snakeReset !== undefined && parseReset(snakeReset) !== parsed)
        ? { kind: "invalid" }
        : { kind: "present", value: parsed };

  const limitReached = status === "rejected";
  const rawUtilization = info.utilization ?? undefined;
  let remaining: FieldReading<number>;
  if (rawUtilization === undefined) {
    remaining = { kind: "absent" };
  } else if (
    typeof rawUtilization !== "number" ||
    !Number.isFinite(rawUtilization) ||
    rawUtilization < 0 ||
    rawUtilization > 1
  ) {
    remaining = { kind: "invalid" };
  } else {
    const percent = Number(((1 - rawUtilization) * 100).toPrecision(12));
    remaining =
      (limitReached && percent > 0) || (!limitReached && percent === 0)
        ? { kind: "invalid" }
        : { kind: "present", value: percent };
  }

  const errorCode = info.errorCode ?? info.error_code;
  return {
    kind: "rate_limit",
    status,
    window,
    reset,
    remaining,
    creditsRequired: errorCode === "credits_required",
  };
}
/** Whether a line names its session. Another session's was refused before. */
const ownLine = (fields: Fields): boolean => typeof fields.session_id === "string";

/** What one line of session `sessionId` says. Frames that only report progress give nothing. */
export function readFrames(line: string, sessionId: string): readonly Frame[] {
  let fields: unknown;
  try {
    fields = JSON.parse(line);
  } catch {
    throw unknown();
  }
  if (!isFields(fields)) throw unknown();
  if (fields.type === "rate_limit_event")
    return [fields.session_id === sessionId ? rateLimit(fields) : { kind: "quota_ignored" }];
  const own = fields.session_id ?? (fields.type === "assistant" || fields.type === "user" ? null : sessionId);
  if (own !== sessionId) throw new OutputProblem("fatal", "session_mismatch");
  try {
    return known(fields);
  } catch (error) {
    throw error instanceof OutputProblem && error.reason === UNKNOWN ? named(fields) : error;
  }
}

function known(fields: Fields): readonly Frame[] {
  switch (fields.type) {
    case "system":
      if (fields.subtype === "init") return [initialization(fields)];
      if (reportsProgress(fields)) return [];
      if (typeof fields.subtype === "string" && fields.subtype.startsWith("hook_"))
        throw new OutputProblem("adapter_incompatible", "hook_ran");
      throw unknown();
    case "assistant":
      return assistant(fields);
    case "user":
      return user(fields);
    case "result":
      return [result(fields)];
    // Every 30 seconds while one tool call runs. Its parent is that call, not a subagent.
    case "tool_progress":
      if (!ownLine(fields)) throw unknown();
      return [];
    default:
      throw unknown();
  }
}

/** Cuts the output into lines, whatever the pipe's chunks are. A line is decoded once it is whole. */
export async function* readLines(output: AsyncIterable<Uint8Array>): AsyncGenerator<string> {
  const decoder = new TextDecoder("utf-8", { fatal: true });
  const decode = (parts: readonly Uint8Array[]): string => {
    try {
      return decoder.decode(Buffer.concat(parts));
    } catch {
      throw new OutputProblem("adapter_incompatible", "output_not_utf8");
    }
  };
  let parts: Uint8Array[] = [];
  let held = 0;
  let total = 0;
  for await (const chunk of output) {
    total += chunk.length;
    if (total > TURN_BYTES) throw new OutputProblem("fatal", "turn_too_large");
    let from = 0;
    for (let end = chunk.indexOf(0x0a); end >= 0; end = chunk.indexOf(0x0a, from)) {
      if (held + end - from > FRAME_BYTES) throw new OutputProblem("fatal", "frame_too_large");
      parts.push(chunk.subarray(from, end));
      const line = decode(parts);
      parts = [];
      held = 0;
      from = end + 1;
      if (line !== "") yield line;
    }
    parts.push(chunk.subarray(from));
    held += chunk.length - from;
    if (held > FRAME_BYTES) throw new OutputProblem("fatal", "frame_too_large");
  }
  if (held > 0) throw new OutputProblem("transient", "output_cut_off");
}
