// Reads the program's output: one JSON object per line. A frame this file doesn't know stops the turn, because
// it means the program changed. Quota is advisory, so an unsupported quota frame is ignored.

import { formats } from "@acharapakha/factory-contracts";
import {
  count,
  type Fields,
  isFields,
  OutputProblem,
  parseLine,
  readNamed,
  text,
  type Usage,
  unknown,
} from "@acharapakha/factory-platform/host-program";

export type RateLimitStatus = "allowed" | "allowed_warning" | "rejected";
export type FieldReading<T> = { readonly kind: "present"; readonly value: T } | { readonly kind: "absent" | "invalid" };

export const missingConversation = /No conversation found with session ID|Session not found/i;

export type Frame =
  | { readonly kind: "session_unknown" }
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
  /** `message`: the message whose block or line has no words, so that the host knows that it began. */
  | { readonly kind: "working"; readonly message?: string }
  | { readonly kind: "counts"; readonly id: string; readonly usage?: Required<Usage> }
  /** `message`: the program can print each block of one message on a line of its own. */
  | { readonly kind: "text"; readonly text: string; readonly message?: string }
  /** The program tells a provider's error where an answer would stand. `alone`: the line holds nothing else. */
  | { readonly kind: "provider_error"; readonly alone: boolean }
  | { readonly kind: "call"; readonly id: string; readonly tool: string; readonly message?: string }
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
      readonly billingLimited: boolean;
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

function list(fields: Fields, name: string): readonly unknown[] {
  const value = fields[name];
  if (!Array.isArray(value)) throw unknown();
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
  const id = isFields(fields.message) && typeof fields.message.id === "string" ? fields.message.id : undefined;
  const message = id === undefined ? {} : { message: id };
  const frames = blocks(fields).flatMap((block): Frame[] => {
    switch (block.type) {
      case "text":
        if (typeof block.text !== "string") throw unknown();
        return [{ kind: "text", text: block.text, ...message }];
      case "tool_use":
        return [{ kind: "call", id: text(block, "id"), tool: text(block, "name"), ...message }];
      case "thinking":
      case "redacted_thinking":
        return [{ kind: "working", ...message }];
      default:
        throw unknown();
    }
  });
  if (frames.length === 0) frames.push({ kind: "working", ...message });
  // The program writes a provider's error as if the model had said it. The result frame carries it as a code.
  if (typeof fields.error !== "string") {
    const measured = assistantCounts(fields);
    return measured ? [measured, ...frames] : frames;
  }
  const alone = blocks(fields).every((block) => block.type === "text");
  return [{ kind: "provider_error", alone }, ...frames.filter((frame) => frame.kind !== "text")];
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

function counts(usage: Fields): Usage {
  const fresh = count(usage, "input_tokens");
  const written = count(usage, "cache_creation_input_tokens");
  const cached = count(usage, "cache_read_input_tokens");
  const output = count(usage, "output_tokens");
  return {
    // With a part missing the sum would look whole and be too small.
    ...(fresh === undefined || written === undefined || cached === undefined
      ? {}
      : { inputTokens: fresh + written + cached }),
    ...(output === undefined ? {} : { outputTokens: output }),
    ...(cached === undefined ? {} : { cachedTokens: cached }),
    ...(written === undefined ? {} : { cacheWriteTokens: written }),
  };
}

export function assistantCounts(fields: Fields): Extract<Frame, { kind: "counts" }> | undefined {
  const { message } = fields;
  if (
    !isFields(message) ||
    message.usage === undefined ||
    message.model === "<synthetic>" ||
    typeof fields.error === "string"
  )
    return;
  const id = typeof message.id === "string" ? message.id : "";
  const incomplete = { kind: "counts", id } as const;
  if (!id || !isFields(message.usage)) return incomplete;
  try {
    const { inputTokens, cachedTokens, outputTokens, cacheWriteTokens } = counts(message.usage);
    if (
      inputTokens === undefined ||
      cachedTokens === undefined ||
      outputTokens === undefined ||
      cacheWriteTokens === undefined ||
      !(inputTokens || outputTokens)
    )
      return incomplete;
    return { kind: "counts", id, usage: { inputTokens, cachedTokens, outputTokens, cacheWriteTokens } };
  } catch {
    // A malformed usage snapshot does not discard the assistant message.
    return incomplete;
  }
}

function result(fields: Fields): Frame {
  const usage = fields.usage;
  if (!isFields(usage) || typeof fields.is_error !== "boolean") throw unknown();
  return {
    kind: "result",
    sessionId: text(fields, "session_id"),
    subtype: text(fields, "subtype"),
    failed: fields.is_error,
    stopReason: typeof fields.stop_reason === "string" ? fields.stop_reason : undefined,
    terminalReason: typeof fields.terminal_reason === "string" ? fields.terminal_reason : undefined,
    status: count(fields, "api_error_status"),
    rateLimited: fields.api_error_type === "rate_limit_error",
    billingLimited:
      fields.api_error_type === "billing_error" &&
      (fields.api_error_status === undefined || fields.api_error_status === 402 || fields.api_error_status === 429),
    loggedOut: fields.api_error === "no_credential",
    usage: counts(usage),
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
export function parseReset(value: unknown): string | undefined {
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

  const overageRejected =
    (info.overageStatus ?? info.overage_status) === "rejected" ||
    typeof (info.overageDisabledReason ?? info.overage_disabled_reason) === "string";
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
    creditsRequired: errorCode === "credits_required" || overageRejected,
  };
}
/** Whether a line names its session. Another session's was refused before. */
const ownLine = (fields: Fields): boolean => typeof fields.session_id === "string";

/** An unknown name is the program's or the provider's word, and a reason is stored and logged. So only these are told. */
const TYPES: readonly unknown[] = ["system", "assistant", "user", "result", "tool_progress"];
const SUBTYPES: readonly unknown[] = ["status", "compact_boundary", "task_started", "success"];
const named = (names: readonly unknown[], name: unknown) => (names.includes(name) ? name : undefined);

/** What one line of session `sessionId` says. */
export function readFrames(line: string, sessionId: string, openingResume = false): readonly Frame[] {
  const fields = parseLine(line);
  if (
    openingResume &&
    fields.type === "result" &&
    fields.subtype === "error_during_execution" &&
    fields.is_error === true &&
    Array.isArray(fields.errors) &&
    fields.errors.some((error) => typeof error === "string" && missingConversation.test(error))
  )
    return [{ kind: "session_unknown" }];
  if (fields.type === "rate_limit_event")
    return [fields.session_id === sessionId ? rateLimit(fields) : { kind: "quota_ignored" }];
  const own = fields.session_id ?? (fields.type === "assistant" || fields.type === "user" ? null : sessionId);
  if (own !== sessionId) throw new OutputProblem("fatal", "session_mismatch");
  return readNamed([named(TYPES, fields.type), named(SUBTYPES, fields.subtype)], () => known(fields));
}

function known(fields: Fields): readonly Frame[] {
  switch (fields.type) {
    case "system":
      if (fields.subtype === "init") return [initialization(fields)];
      if (fields.subtype === "api_retry") return [];
      if (reportsProgress(fields)) return [{ kind: "working" }];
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
