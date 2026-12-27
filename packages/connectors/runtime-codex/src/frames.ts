// Reads the program's output: one JSON object per line. A line this file doesn't know stops the turn, because
// it means the program changed.

import type { RuntimeErrorClass } from "@acharapakha/factory-ports/worker-runtime";
import { SERVERS } from "./settings.ts";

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

/** Why the program says that a turn failed. `unknown`: in words this file doesn't know. */
export type Cause = "quota" | "rate" | "login" | "provider" | "conversation" | "unknown";

export type Frame =
  | { readonly kind: "session"; readonly id: string }
  | { readonly kind: "turn" }
  | { readonly kind: "text"; readonly text: string }
  | { readonly kind: "call"; readonly id: string; readonly tool: string }
  | {
      readonly kind: "answer";
      readonly id: string;
      readonly tool: string;
      readonly status: "ok" | "denied" | "error";
    }
  /** The model named a tool that isn't one of a server. The program doesn't say here what became of the call. */
  | { readonly kind: "stray"; readonly id: string; readonly tool: string; readonly done: boolean }
  | { readonly kind: "completed"; readonly usage: Usage }
  | { readonly kind: "failed"; readonly cause: Cause };

type Fields = Readonly<Record<string, unknown>>;

export const isFields = (value: unknown): value is Fields =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const UNKNOWN = "unknown_frame";
const unknown = () => new OutputProblem("adapter_incompatible", UNKNOWN);

/** Whether a reason says that a line was unknown. Its name follows, when it has one. */
export const isUnknownFrame = (reason: string): boolean => reason === UNKNOWN || reason.startsWith(`${UNKNOWN}_`);

const NAME = /^[A-Za-z0-9_.]{1,64}$/;
/** The longest reason that a lost turn can carry. */
const REASON_LENGTH = 64;

/** Names an unknown line by its type and the type of its item. Nothing else of a line may reach a stored reason. */
function named({ type, item }: Fields): OutputProblem {
  const names: string[] = [];
  for (const name of [type, isFields(item) ? item.type : undefined]) {
    if (typeof name !== "string" || !NAME.test(name)) break;
    names.push(name.toLowerCase().replaceAll(".", "_"));
  }
  return new OutputProblem("adapter_incompatible", [UNKNOWN, ...names].join("_").slice(0, REASON_LENGTH));
}

function text(fields: Fields, name: string): string {
  const value = fields[name];
  if (typeof value !== "string" || value === "") throw unknown();
  return value;
}

function count(fields: Fields, name: string): number | undefined {
  const value = fields[name];
  if (value === undefined || value === null) return undefined;
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 0) throw unknown();
  return value;
}

/** Runs the model's script and waits for it. The calls inside the script have lines of their own. */
const DISPATCH: readonly string[] = ["exec", "wait"];

/** The program's own readers of what a tool server offers beside tools. They reach only the session's servers. */
export const RESOURCE_READERS: readonly string[] = [
  "list_mcp_resources",
  "list_mcp_resource_templates",
  "read_mcp_resource",
];

/** Tools of the host. The program has such a line only for a call that it carried out. */
const HOST_ITEMS: readonly unknown[] = ["command_execution", "file_change", "web_search", "collab_tool_call"];

/** The program refused the call by itself, because nobody can be asked. */
const REFUSED = /^MCP tool call requires approval, but approval policy is never/;

function serverTool(item: Fields): string {
  const server = text(item, "server");
  const tool = text(item, "tool");
  // Under its own name the program lists what all servers together offer.
  const known = (SERVERS as readonly string[]).includes(server) || server === "codex";
  if (!known || (server === "codex" && !RESOURCE_READERS.includes(tool)))
    throw new OutputProblem("adapter_incompatible", "host_tool_answered");
  return `mcp__${server}__${tool}`;
}

function item(fields: Fields, done: boolean): readonly Frame[] {
  const { item } = fields;
  if (!isFields(item)) throw unknown();
  if (HOST_ITEMS.includes(item.type)) throw new OutputProblem("adapter_incompatible", "host_tool_answered");
  switch (item.type) {
    case "agent_message":
      return done && item.text !== "" ? [{ kind: "text", text: text(item, "text") }] : [];
    case "reasoning":
    // A warning of the program. What ends a turn has a line of its own.
    case "error":
      return [];
    case "tool_call": {
      const tool = text(item, "tool");
      return DISPATCH.includes(tool) ? [] : [{ kind: "stray", id: text(item, "id"), tool, done }];
    }
    case "mcp_tool_call": {
      const id = text(item, "id");
      const tool = serverTool(item);
      if (!done) return [{ kind: "call", id, tool }];
      if (item.status === "completed") return [{ kind: "answer", id, tool, status: "ok" }];
      if (item.status !== "failed") throw unknown();
      const said = isFields(item.error) && typeof item.error.message === "string" ? item.error.message : "";
      return [{ kind: "answer", id, tool, status: REFUSED.test(said) ? "denied" : "error" }];
    }
    case "hook_prompt":
      throw new OutputProblem("adapter_incompatible", "hook_ran");
    default:
      throw unknown();
  }
}

/**
 * The program tells a cause only in words. They are its own: neither a ticket nor the model can write this line.
 * A reset time in them has no time zone and no seconds, so it is left to the quota reading.
 */
const CAUSES: readonly (readonly [words: RegExp, cause: Cause])[] = [
  [/^You[’']ve hit your usage limit|^Quota exceeded\./, "quota"],
  [/^exceeded retry limit, last status: 429 /, "rate"],
  [/^unexpected status 40[13] |^Your access token could not be refreshed/, "login"],
  [/^unexpected status 5\d\d |^exceeded retry limit, last status: 5\d\d |^Selected model is at capacity/, "provider"],
  [/^We[’']re currently experiencing high demand/, "provider"],
  [/^stream disconnected before completion|^Connection failed: /, "provider"],
  [/^Codex ran out of room in the model's context window/, "conversation"],
];

function known(fields: Fields): readonly Frame[] {
  switch (fields.type) {
    case "thread.started":
      return [{ kind: "session", id: text(fields, "thread_id") }];
    case "turn.started":
      return [{ kind: "turn" }];
    case "item.started":
      return item(fields, false);
    case "item.completed":
      return item(fields, true);
    // The program tries again, or says beforehand what `turn.failed` then says.
    case "error":
      return [];
    case "turn.completed": {
      const { usage } = fields;
      if (!isFields(usage)) throw unknown();
      const input = count(usage, "input_tokens");
      const output = count(usage, "output_tokens");
      const cached = count(usage, "cached_input_tokens");
      return [
        {
          kind: "completed",
          usage: {
            ...(input === undefined ? {} : { inputTokens: input }),
            ...(output === undefined ? {} : { outputTokens: output }),
            ...(cached === undefined ? {} : { cachedTokens: cached }),
          },
        },
      ];
    }
    case "turn.failed": {
      const said = isFields(fields.error) && typeof fields.error.message === "string" ? fields.error.message : "";
      return [{ kind: "failed", cause: CAUSES.find(([words]) => words.test(said))?.[1] ?? "unknown" }];
    }
    default:
      throw unknown();
  }
}

/** What one line says. Lines that only report progress give nothing. */
export function readFrames(line: string): readonly Frame[] {
  let fields: unknown;
  try {
    fields = JSON.parse(line);
  } catch {
    throw unknown();
  }
  if (!isFields(fields)) throw unknown();
  try {
    return known(fields);
  } catch (error) {
    throw error instanceof OutputProblem && error.reason === UNKNOWN ? named(fields) : error;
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
