import {
  type ActivityRow,
  type TurnExecution,
  validateContract,
  validateFence,
  validateLogicalTurn,
} from "@acharapakha/factory-contracts";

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

const reviewTools = new Set(["read_file", "run", "search"]);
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
