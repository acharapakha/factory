// Reads the program's output: one JSON object per line. A line this file doesn't know stops the turn, because
// it means the program changed.

import {
  count,
  type Fields,
  isFields,
  OutputProblem,
  parseLine,
  readNamed,
  SERVERS,
  text,
  type Usage,
  unknown,
} from "@acharapakha/factory-platform/host-program";

/** Why the program says that a turn failed. `unknown`: in words this file doesn't know. */
export type Cause = "quota" | "rate" | "login" | "provider" | "conversation" | "unknown";

export type Frame =
  | { readonly kind: "session"; readonly id: string }
  | { readonly kind: "turn" }
  | { readonly kind: "working" }
  /** `commentary`: the program marks what the model says during its work. */
  | { readonly kind: "text"; readonly text: string; readonly commentary?: true }
  | { readonly kind: "call"; readonly id: string; readonly tool: string }
  | {
      readonly kind: "answer";
      readonly id: string;
      readonly tool: string;
      readonly status: "ok" | "denied" | "error";
    }
  | { readonly kind: "completed"; readonly usage: Usage }
  | { readonly kind: "failed"; readonly cause: Cause; readonly usage: Usage };

/** Runs the model's script and waits for it. The calls inside the script have lines of their own. */
const DISPATCH: readonly string[] = ["exec", "wait"];

/** The program's own readers of what a tool server offers beside tools. They reach only the session's servers. */
export const RESOURCE_READERS: readonly string[] = [
  "list_mcp_resources",
  "list_mcp_resource_templates",
  "read_mcp_resource",
].map((name) => `mcp__codex__${name}`);

/** Tools of the host. The program has such a line only for a call that it carried out. */
const HOST_ITEMS: readonly unknown[] = ["command_execution", "file_change", "web_search", "collab_tool_call"];

/** The program refused the call by itself, because nobody can be asked. */
const REFUSED = /^MCP tool call requires approval, but approval policy is never/;

function serverTool(item: Fields): string {
  const server = text(item, "server");
  const tool = text(item, "tool");
  const name = `mcp__${server}__${tool}`;
  // Under its own name the program lists what all servers together offer.
  if (!(SERVERS as readonly string[]).includes(server) && !RESOURCE_READERS.includes(name))
    throw new OutputProblem("adapter_incompatible", "host_tool_answered");
  return name;
}

function item(fields: Fields, done: boolean): readonly Frame[] {
  const { item } = fields;
  if (!isFields(item)) throw unknown();
  if (HOST_ITEMS.includes(item.type)) throw new OutputProblem("adapter_incompatible", "host_tool_answered");
  switch (item.type) {
    case "agent_message":
      if (!done) return [];
      return [
        {
          kind: "text",
          text: item.text === "" ? "" : text(item, "text"),
          ...(item.phase === "commentary" && { commentary: true }),
        },
      ];
    case "reasoning":
      return [{ kind: "working" }];
    // A warning of the program. What ends a turn has a line of its own.
    case "error":
      return [];
    case "tool_call": {
      const tool = text(item, "tool");
      if (DISPATCH.includes(tool)) return [];
      throw new OutputProblem("adapter_incompatible", "host_tool_answered");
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

/** The program already includes cache reads and writes in its input total. */
export function counts(usage: Fields): Usage {
  const input = count(usage, "input_tokens");
  const output = count(usage, "output_tokens");
  const cached = count(usage, "cached_input_tokens");
  const written = count(usage, "cache_write_input_tokens");
  return {
    ...(input === undefined ? {} : { inputTokens: input }),
    ...(output === undefined ? {} : { outputTokens: output }),
    ...(cached === undefined ? {} : { cachedTokens: cached }),
    ...(written === undefined ? {} : { cacheWriteTokens: written }),
  };
}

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
      return [{ kind: "completed", usage: counts(usage) }];
    }
    case "turn.failed": {
      const said = isFields(fields.error) && typeof fields.error.message === "string" ? fields.error.message : "";
      const cause = CAUSES.find(([words]) => words.test(said))?.[1] ?? "unknown";
      const usage = isFields(fields.usage) ? counts(fields.usage) : {};
      return [{ kind: "failed", cause, usage }];
    }
    default:
      throw unknown();
  }
}

/** An unknown name is the program's or the provider's word, and a reason is stored and logged. So only these are told. */
const TYPES = ["thread.started", "item.started", "item.updated", "item.completed", "turn.completed"];
const ITEMS = ["agent_message", "tool_call", "mcp_tool_call"];
/** The program writes the name of a type with points. */
const typeName = (names: readonly string[], type: unknown) => names.find((name) => name === type)?.replaceAll(".", "_");

/** What one line says. */
export function readFrames(line: string): readonly Frame[] {
  const fields = parseLine(line);
  const { type, item } = fields;
  return readNamed([typeName(TYPES, type), isFields(item) ? typeName(ITEMS, item.type) : undefined], () =>
    known(fields),
  );
}
