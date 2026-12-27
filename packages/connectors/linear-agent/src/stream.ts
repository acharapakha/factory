// Reads the agent's event stream in order. The answer is the tool's own result; what the model says about it is
// never used, and a stream with anything unexpected in it gives no answer at all.

import { isDeepStrictEqual } from "node:util";
import { MAX_REPORTED_QUOTA_WAIT_MS } from "@acharapakha/factory-contracts/temporal";
import { Fault, malformed } from "./fault.ts";
import { LOADER } from "./gate.ts";

export type Fields = Readonly<Record<string, unknown>>;
export const isRecord = (value: unknown): value is Fields =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const list = (value: unknown): readonly unknown[] => (Array.isArray(value) ? value : []);
export const unavailable = (reason: string) => new Fault({ kind: "unavailable", statusCode: null, reason });
const outside = (reason: string) => new Fault({ kind: "scope_violation", rule: "agent_tools", reason });

/** What a message may hold besides the calls and their results. */
const WORDS = ["text", "thinking", "redacted_thinking"];

export interface Expected {
  readonly prefix: string;
  readonly serverName: string;
  readonly name: string;
  readonly args: Fields;
}

export function parseEvents(stdout: string): readonly Fields[] {
  return stdout.split("\n").flatMap((line) => {
    if (line.trim() === "") return [];
    let event: unknown;
    try {
      event = JSON.parse(line);
    } catch {
      throw malformed("the agent's output is not a stream of JSON events");
    }
    if (!isRecord(event)) throw malformed("the agent's output holds something other than events");
    return [event];
  });
}

/** Only the program's own events can report a refusal. A warning or words in a tool result cannot. */
export function rejectedUntil(events: readonly Fields[], now: number): number | undefined {
  let rejected = false;
  let latest = 0;
  for (const event of events) {
    if (
      event.type === "result" &&
      (event.api_error_status === 429 ||
        (event.is_error === true &&
          event.api_error_status === undefined &&
          event.api_error_type === "rate_limit_error"))
    ) {
      rejected = true;
    }
    if (event.type !== "rate_limit_event" || !isRecord(event.rate_limit_info)) continue;
    const info = event.rate_limit_info;
    if (info.status !== "rejected") continue;
    rejected = true;
    const reset = info.resetsAt ?? info.resets_at;
    const at =
      typeof reset === "number"
        ? Math.round(reset >= 1e12 ? reset : reset * 1000)
        : typeof reset === "string" && /(Z|[+-]\d\d:\d\d)$/.test(reset)
          ? Date.parse(reset)
          : NaN;
    if (at > now && at - now <= MAX_REPORTED_QUOTA_WAIT_MS) latest = Math.max(latest, at);
  }
  if (rejected) return latest || now + 30_000;
}

/** Names what the agent's surroundings lack or have too much of, also when the agent did not finish. */
export function checkSurroundings(events: readonly Fields[], { prefix, serverName }: Expected) {
  for (const event of events) {
    if (event.type !== "system") continue;
    if (event.subtype === "hook_started" && event.hook_event !== "PreToolUse")
      throw outside("the agent has other hooks");
    if (event.subtype !== "init") continue;
    if (list(event.tools).some((tool) => typeof tool !== "string" || !(tool === LOADER || tool.startsWith(prefix)))) {
      throw outside("the agent has tools outside Linear");
    }
    const server = list(event.mcp_servers)
      .filter(isRecord)
      .find(({ name }) => name === serverName);
    if (server === undefined) throw unavailable("the agent does not have the Linear integration");
    if (server.status === "needs-auth") {
      throw new Fault({ kind: "unauthenticated", reason: "the agent's Linear integration needs a new login" });
    }
  }
}

function resultText(content: unknown): string {
  if (typeof content === "string") return content;
  return list(content)
    .map((part) => {
      if (isRecord(part) && part.type === "text" && typeof part.text === "string") return part.text;
      throw malformed("Linear's result is not text");
    })
    .join("");
}

/** Start, one exact call, its result, one successful end: any other order or extra step fails. */
export function answerOf(events: readonly Fields[], { name, args }: Expected): string {
  const names = new Map<unknown, string>();
  const waiting = new Set<unknown>();
  let phase: "new" | "running" | "ended" = "new";
  let answer: Fields | undefined;

  const accept = (speaker: string, block: unknown) => {
    if (!isRecord(block)) throw malformed("a message is not made of blocks");
    if (speaker === "assistant" && block.type === "tool_use") {
      const { id, name: called } = block;
      if (typeof id !== "string" || id === "" || names.has(id)) throw malformed("a call has no ID of its own");
      const repeated = [...names.values()].includes(name);
      if (called !== LOADER && (called !== name || repeated || !isDeepStrictEqual(block.input, args))) {
        throw malformed("the agent made another call than the one it was given");
      }
      names.set(id, called);
      waiting.add(id);
    } else if (speaker === "user" && block.type === "tool_result") {
      if (!waiting.delete(block.tool_use_id)) throw malformed("a result belongs to no open call");
      if (names.get(block.tool_use_id) === name) answer = block;
    } else if (!WORDS.includes(String(block.type))) {
      throw malformed("the agent took a step that is not known");
    }
  };

  for (const event of events) {
    const { type } = event;
    if (type === "system" && event.subtype === "init") {
      if (phase !== "new") throw malformed("the agent started twice");
      phase = "running";
    } else if (type === "assistant" || type === "user") {
      if (phase !== "running") throw malformed("the agent acted before its start or after its end");
      for (const block of list(isRecord(event.message) ? event.message.content : undefined)) accept(type, block);
    } else if (type === "result") {
      if (phase !== "running") throw malformed("the agent ended twice or never started");
      if (event.subtype !== "success" || event.is_error !== false)
        throw unavailable("the agent did not finish its task");
      phase = "ended";
    }
  }
  if (phase !== "ended") throw unavailable("the agent did not finish its task");
  if (waiting.size > 0) throw malformed("a call has no result");
  if (answer === undefined) throw unavailable("the agent did not call Linear");
  if (answer.is_error !== undefined && answer.is_error !== false)
    throw unavailable("Linear or the agent's permissions refused the call");
  return resultText(answer.content);
}
