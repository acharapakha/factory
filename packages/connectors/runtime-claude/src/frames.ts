// Reads the program's output: one JSON object per line. A frame this file doesn't know stops the turn, because
// it means the program changed.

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
      readonly loggedOut: boolean;
      readonly usage: Usage;
    };

type Fields = Readonly<Record<string, unknown>>;

export const isFields = (value: unknown): value is Fields =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const unknown = () => new OutputProblem("adapter_incompatible", "unknown_frame");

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
    loggedOut: fields.api_error === "no_credential",
    usage: {
      ...(fresh === undefined ? {} : { inputTokens: fresh + (written ?? 0) + (cached ?? 0) }),
      ...(output === undefined ? {} : { outputTokens: output }),
      ...(cached === undefined ? {} : { cachedTokens: cached }),
    },
  };
}

/** Lines that only report progress, by their exact names. The program printed each of them in the middle of good work. */
const PROGRESS: ReadonlySet<unknown> = new Set([
  "thinking_tokens",
  "api_retry",
  // The program starts or ends the shortening of a long conversation.
  "status",
  // The conversation was shortened here. The work goes on in the same session.
  "compact_boundary",
]);

/** What one line of session `sessionId` says. Frames that only report progress give nothing. */
export function readFrames(line: string, sessionId: string): readonly Frame[] {
  let fields: unknown;
  try {
    fields = JSON.parse(line);
  } catch {
    throw unknown();
  }
  if (!isFields(fields)) throw unknown();
  const own = fields.session_id ?? (fields.type === "assistant" || fields.type === "user" ? null : sessionId);
  if (own !== sessionId) throw new OutputProblem("fatal", "session_mismatch");
  switch (fields.type) {
    case "system":
      if (fields.subtype === "init") return [initialization(fields)];
      if (PROGRESS.has(fields.subtype)) return [];
      if (typeof fields.subtype === "string" && fields.subtype.startsWith("hook_"))
        throw new OutputProblem("adapter_incompatible", "hook_ran");
      throw unknown();
    case "assistant":
      return assistant(fields);
    case "user":
      return user(fields);
    case "result":
      return [result(fields)];
    case "rate_limit_event":
    // Every 30 seconds while one tool call runs. Its parent is that call, not a subagent.
    case "tool_progress":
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
