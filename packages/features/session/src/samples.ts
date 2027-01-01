import {
  type ActivityRow,
  type RunCommand,
  type RunOutput,
  type TurnExecution,
  validateContract,
  validateFence,
  validateInstant,
  validateLogicalTurn,
  validateRunCommand,
} from "@acharapakha/factory-contracts";

import { type ConversationReport, isConversationReport } from "@acharapakha/factory-contracts/words";

export type Execution = Pick<TurnExecution, "logicalTurn" | "fence">;

const roles = ["writer", "reviewer", "researcher"] as const;
export type Role = (typeof roles)[number];

export interface ActivityBatch extends Execution {
  role: Role;
  startedAtMs: number;
  /** Increases even for an empty heartbeat. */
  batch: number;
  rows: ActivityRow[];
}

export interface TimingSample extends Execution {
  startMs: number;
  endMs: number;
  toolMs: number;
  callCount: number;
  incomplete: boolean;
}

export const BATCH_SIZE = 32;
export const WINDOW_SIZE = 200;

const reviewTools = new Set(["read_file", "run", "search", "handoff", "handoff_reasons"]);
const tools = new Set([
  ...reviewTools,
  "write_file",
  "edit_file",
  "checkpoint",
  "evidence_read",
  "get_work_context",
  "pipeline_read",
  "record_evidence",
]);

function sample(value: unknown, fields: number): value is Execution {
  return (
    typeof value === "object" &&
    value !== null &&
    Object.keys(value).length === fields &&
    "logicalTurn" in value &&
    validateLogicalTurn(value.logicalTurn) &&
    "fence" in value &&
    validateFence(value.fence)
  );
}

const count = (n: unknown): n is number => typeof n === "number" && Number.isSafeInteger(n) && n >= 0;
const instant = (n: unknown) => count(n) && n < Date.UTC(10000, 0);

export function isTiming(value: unknown): value is TimingSample {
  return (
    sample(value, 7) &&
    "startMs" in value &&
    instant(value.startMs) &&
    "endMs" in value &&
    instant(value.endMs) &&
    "toolMs" in value &&
    count(value.toolMs) &&
    "callCount" in value &&
    count(value.callCount) &&
    "incomplete" in value &&
    typeof value.incomplete === "boolean"
  );
}

const isRow = (value: unknown): value is ActivityRow => validateContract("urn:factory:session:ActivityRow:1", value).ok;

export function isActivity(value: unknown): value is ActivityBatch {
  if (
    !sample(value, 6) ||
    !("role" in value && roles.some((role) => role === value.role)) ||
    !("startedAtMs" in value && instant(value.startedAtMs)) ||
    !("batch" in value && count(value.batch) && value.batch > 0) ||
    !("rows" in value && Array.isArray(value.rows) && value.rows.length <= BATCH_SIZE)
  )
    return false;
  let previous = 0;
  let finished = false;
  const allowed = value.role === "reviewer" ? reviewTools : tools;
  for (const row of value.rows) {
    if (finished || !isRow(row) || row.sequence <= previous || (row.tool !== null && !allowed.has(row.tool)))
      return false;
    previous = row.sequence;
    finished = row.phase === "turn" && row.status !== "working";
  }
  return true;
}

export const MESSAGE_BYTES = 16 * 1024;

export type CommandSnapshot = NonNullable<RunCommand["snapshot"]>;
export type OutputUpdate =
  | { state: "command"; snapshot: CommandSnapshot }
  | { state: "text"; message: RunOutput["messages"][number] }
  | { state: "report"; line: ConversationReport; at: string }
  | { state: "withheld" | "unavailable" | "omitted" };
export type OutputSample = Execution & OutputUpdate;

export function isOutput(value: unknown): value is OutputSample {
  if (!value || typeof value !== "object" || !("state" in value)) return false;
  if (value.state === "command") {
    if (!sample(value, 4) || !("snapshot" in value) || !value.snapshot) return false;
    const { projectId, logicalTurnSeq: turn } = value.logicalTurn;
    const answer = { projectId, runId: value.fence.runId, turn, snapshot: value.snapshot };
    if (!validateRunCommand(answer) || !answer.snapshot) return false;
    const { view } = answer.snapshot;
    return (
      view.variant !== "visible" ||
      (view.command.isWellFormed() &&
        view.lines.every((line) => line.isWellFormed()) &&
        view.lines.join("\n").length <= 8192)
    );
  }
  if (value.state === "report")
    return (
      sample(value, 5) &&
      "line" in value &&
      isConversationReport(value.line) &&
      "at" in value &&
      validateInstant(value.at)
    );
  if (value.state !== "text")
    return (
      sample(value, 3) && (value.state === "withheld" || value.state === "unavailable" || value.state === "omitted")
    );
  if (!sample(value, 4) || !("message" in value)) return false;
  const { message } = value;
  return (
    typeof message === "object" &&
    message !== null &&
    !Array.isArray(message) &&
    Object.keys(message).length === 4 &&
    "sequence" in message &&
    count(message.sequence) &&
    message.sequence > 0 &&
    "at" in message &&
    validateInstant(message.at) &&
    "text" in message &&
    typeof message.text === "string" &&
    message.text.length > 0 &&
    message.text.isWellFormed() &&
    Buffer.byteLength(message.text) <= MESSAGE_BYTES &&
    "cut" in message &&
    typeof message.cut === "boolean"
  );
}
