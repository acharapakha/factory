// Reads the program's output: one JSON object per line. A line this file doesn't know stops the turn, because
// it means the program changed.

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

/** Why the program says that a turn failed. `unknown`: in words this file doesn't know. */
export type Cause = "quota" | "rate" | "login" | "provider" | "settings" | "unknown";

export type Frame =
  | { readonly kind: "session"; readonly id: string }
  /** A piece of an answer of the model. An answer has several pieces and may have no words at all. */
  | {
      readonly kind: "text";
      readonly id: string;
      readonly text: string;
      readonly done: boolean;
      readonly usage?: Usage;
    }
  /** An answer that broke off and may have used tokens. */
  | { readonly kind: "broken_answer"; readonly id: string; readonly text: string; readonly usage?: Usage }
  | ({
      readonly kind: "tool";
      readonly id: string;
      /** The program's name for it. */
      readonly name: string;
      /** `missing`: the program has no such tool, so nothing ran. */
    } & (
      | { readonly state: "open" | "ok" | "error" | "missing" }
      | { readonly state: "other"; readonly reportedState: string }
    ))
  /** A tool of the program that it doesn't name. */
  | { readonly kind: "unnamed" }
  /** The model could not be reached or gave nothing. The program tries again by itself. */
  | { readonly kind: "retry" }
  /** The program shortened a long conversation. */
  | { readonly kind: "shortened" }
  | { readonly kind: "completed"; readonly usage: Usage; readonly response: string }
  | ({ readonly kind: "failed"; readonly usage: Usage; readonly interrupted: boolean } & Reason);

export interface Reason {
  readonly cause: Cause;
  /** How long a used-up allowance stays so. */
  readonly resetsInMs?: number;
}

const MISSING = /^unknown tool: "/;

const stepId = (step: Fields) => `${text(step, "conversation_id")}/${count(step, "step_index") ?? ""}`;

function tool(step: Fields): Frame {
  const { tool_info: info, state } = step;
  if (!isFields(info)) throw unknown();
  const id = stepId(step);
  const name = text(info, "name");
  switch (state) {
    case "ACTIVE":
      return { kind: "tool", id, name, state: "open" };
    case "DONE":
      return { kind: "tool", id, name, state: "ok" };
    case "ERROR": {
      const said = isFields(info.error) && typeof info.error.message === "string" ? info.error.message : "";
      return { kind: "tool", id, name, state: MISSING.test(said) ? "missing" : "error" };
    }
    // Of a host tool even this is a sign that it ran.
    default:
      return { kind: "tool", id, name, state: "other", reportedState: stateName(state) };
  }
}

function step(step: Fields): readonly Frame[] {
  if (step.subagent_info !== undefined) throw new OutputProblem("adapter_incompatible", "host_tool_answered");
  switch (step.step_type) {
    case "agent_response": {
      const { text_delta: words = "", state } = step;
      if (typeof words !== "string") throw unknown();
      const id = stepId(step);
      const answer = { id, text: words, ...(step.usage !== undefined && { usage: answerCounts(step.usage) }) };
      if (state !== "ACTIVE" && state !== "DONE") return [{ kind: "broken_answer", ...answer }];
      return [{ kind: "text", ...answer, done: state === "DONE" }];
    }
    case "tool":
      return [tool(step)];
    case "error_message":
      return [{ kind: "retry" }];
    case "user_input":
    // When agy resumes an interrupted conversation, this step carries no text.
    case "system_message":
      return [];
    case "checkpoint":
      return [{ kind: "shortened" }];
    // So it calls its two readers of what a tool server offers beside tools, and doesn't say more.
    case "unknown":
      return [{ kind: "unnamed" }];
    default:
      throw unknown();
  }
}

/** The program tells a cause only in words. They are its own: neither a ticket nor the model can write this line. */
const QUOTA = /quota reached\./i;
const COMPLAINT = "AGY_ERROR: ";
const CAUSES: readonly (readonly [words: RegExp, cause: Cause])[] = [
  [QUOTA, "quota"],
  [/\bError 429, /, "rate"],
  [/\bError 40[13], |^authentication failed/, "login"],
  [/\bError 5\d\d, /, "provider"],
  [/^invalid model selection/, "settings"],
];

const RESETS_IN = /Resets in (?:(\d{1,4})h)?(?:(\d{1,2})m)?(?:(\d{1,2})s)?\./;
function usedUp(said: string): Reason {
  const [, hours = 0, minutes = 0, seconds = 0] = RESETS_IN.exec(said) ?? [];
  const resetsInMs = ((Number(hours) * 60 + Number(minutes)) * 60 + Number(seconds)) * 1000;
  return { cause: "quota", ...(resetsInMs > 0 && { resetsInMs }) };
}

/** The program's own complaint about a failed turn. Its first words are for people, so only the structured line counts. */
export function readComplaint(complaint: string): Reason | undefined {
  const line = complaint.split("\n").findLast((line) => line.startsWith(COMPLAINT));
  if (line === undefined) return;
  let said: unknown;
  try {
    said = JSON.parse(line.slice(COMPLAINT.length));
  } catch {
    return;
  }
  if (!isFields(said) || typeof said.short_error !== "string") return;
  const { short_error: words, status, error_code: code } = said;
  if (code === 429 && status === "RESOURCE_EXHAUSTED") return QUOTA.test(words) ? usedUp(words) : { cause: "rate" };
  if (code === 401 || code === 403) return { cause: "login" };
  return typeof code === "number" && code >= 500 && code < 600 ? { cause: "provider" } : undefined;
}

function answerCounts(usage: unknown): Usage {
  try {
    return isFields(usage) ? counts(usage) : {};
  } catch {
    // Keep the answer, but invalidate the running measurement.
    return {};
  }
}

/** The program counts cached input apart from the other input. Thinking is already part of its output. */
function counts(usage: Fields): Usage {
  const input = count(usage, "input_tokens");
  const cached = count(usage, "cache_read_tokens");
  const output = count(usage, "output_tokens");
  return {
    ...(input === undefined ? {} : { inputTokens: input + (cached ?? 0) }),
    ...(output === undefined ? {} : { outputTokens: output }),
    ...(cached === undefined ? {} : { cachedTokens: cached }),
  };
}

/** A turn that ran out of time or was denied a tool also ends as a success. Only one with nothing to add is one. */
function result(result: Fields): Frame {
  const { status, error, finished_reason: reason, denied_actions: denied, response } = result;
  if (!isFields(result.usage)) throw unknown();
  const usage = counts(result.usage);
  const plain = error === undefined && reason === undefined && denied === undefined;
  if (status === "SUCCESS" && plain && typeof response === "string" && response.trim() !== "")
    return { kind: "completed", usage, response };
  const said = typeof error === "string" ? error : "";
  const cause = CAUSES.find(([words]) => words.test(said))?.[1] ?? "unknown";
  return {
    kind: "failed",
    usage,
    interrupted: status === "ERROR" && reason === "interrupted" && said === "interrupted",
    ...(cause === "quota" ? usedUp(said) : { cause }),
  };
}

function known(fields: Fields): readonly Frame[] {
  const { event, step_update, result: end } = fields;
  if (event === "init") return [{ kind: "session", id: text(fields, "conversation_id") }];
  if (event === "step_update" && isFields(step_update)) return step(step_update);
  if (event === "result" && isFields(end)) return [result(end)];
  throw unknown();
}

/** An unknown name is the program's or the provider's word, and a reason is stored. So only these are told. */
const EVENTS: readonly unknown[] = ["init", "step_update", "result"];
const STEPS: readonly unknown[] = ["agent_response", "tool"];
const STATES = ["ACTIVE", "DONE", "ERROR", "CANCELLED", "CANCELED", "INTERRUPTED", "PENDING"];
const stateName = (state: unknown) => STATES.find((known) => known === state) ?? "other";

/** What one line says. Lines that only report progress give nothing. */
export function readFrames(line: string): readonly Frame[] {
  const fields = parseLine(line);
  const { event, step_update } = fields;
  const types = [EVENTS.includes(event) ? event : undefined];
  if (event === "step_update" && isFields(step_update)) {
    types.push(STEPS.includes(step_update.step_type) ? step_update.step_type : "other", stateName(step_update.state));
  }
  return readNamed(types, () => known(fields));
}
