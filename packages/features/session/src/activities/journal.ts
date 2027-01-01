import { isDeepStrictEqual } from "node:util";
import {
  type ChangeSummary,
  checkRules,
  type Digest,
  type Fence,
  type JournalRef,
  type LogicalTurn,
  type ReviewAnswer,
  type TurnExecutionResult,
  type TurnHandoffs,
  validateChangeSummary,
  validateContract,
  validateDigest,
  validateJournalRef,
  validateReviewAnswer,
  validateTurnExecution,
  validateTurnHandoffs,
} from "@acharapakha/factory-contracts";
import { digest, digestBytes, type JsonValue, readStageResult } from "@acharapakha/factory-contracts/digest";
import { Context } from "@temporalio/activity";
import { refuse } from "./failures.ts";

export type Completion = Extract<TurnExecutionResult, { variant: "completed" }>;
export interface JournalFiles {
  /** The journal file as the host wrote it. `undefined`: this machine has no such file. */
  readJournal(journalId: string): Promise<string | undefined>;
  /** The change summary the host stored under the digest that the seal covers. */
  readSummary(journalId: string, summaryDigest: Digest): Promise<unknown>;
  /** The reviewer's answer, kept in the same way. */
  readAnswer(answerDigest: Digest): Promise<unknown>;
  readResult(digest: Digest): Promise<Uint8Array | undefined>;
}
export interface Sealed {
  record: Extract<JournalRef, { variant: "found" }>;
  completion: Completion;
  summaryDigest?: Digest;
  answerDigest?: Digest;
  resultDigest?: Digest;
  reportDigest?: Digest;
  handoffs?: TurnHandoffs;
}

/** The JSON form, without absent fields, as the host hashed it. */
export const json = (value: object): JsonValue => JSON.parse(JSON.stringify(value));
const blank: Digest = `sha256:${"0".repeat(64)}`;

const FILE_WAIT_MS = 5 * 60_000;
const FILE_MISSES = 5;

/**
 * The host may need some minutes to write a file. Each miss is counted in the heartbeat, which outlives the try. Only
 * several misses over the whole wait end the call: a store that can't be read, or a worker that was away, proves nothing.
 */
async function awaited<T>(
  code: "journal_not_found" | "summary_not_found" | "answer_not_found" | "result_not_found",
  read: () => Promise<T | undefined>,
) {
  const value = await read();
  if (value !== undefined) return value;
  const activity = Context.current();
  const { currentAttemptScheduledTimestampMs: now, heartbeatDetails } = activity.info;
  const earlier: unknown = heartbeatDetails;
  const [since, misses] = Array.isArray(earlier) ? earlier.map(Number) : [];
  const seen = { since: since ?? now, misses: (misses ?? 0) + 1 };
  if (seen.misses >= FILE_MISSES && now - seen.since >= FILE_WAIT_MS)
    refuse(code, "The host's file didn't appear in time");
  activity.heartbeat([seen.since, seen.misses]);
  throw new Error(code);
}

/** The host names a turn's journal after the turn and the attempt that ran it. */
export function journalIdOf(logicalTurn: LogicalTurn, { runId, attemptId }: Fence) {
  return `journal-${digest(json({ logicalTurn, runId, attemptId })).slice(7)}`;
}

function parse(raw: string): object {
  try {
    const value: unknown = JSON.parse(raw);
    if (value && typeof value === "object") return value;
  } catch {
    // The parser's message quotes the content, so it is not passed on.
  }
  return refuse("invalid_request", "The journal is not readable");
}

/** The completion the host sealed for this turn. */
export async function readSealed(files: JournalFiles, logicalTurn: LogicalTurn, journalId: string): Promise<Sealed> {
  const raw = await awaited("journal_not_found", () => files.readJournal(journalId));
  const file = parse(raw);
  const record = "record" in file ? file.record : undefined;
  const execution = "execution" in file ? file.execution : undefined;
  const summaryDigest = "summaryDigest" in file ? file.summaryDigest : undefined;
  const resultDigest = "resultDigest" in file ? file.resultDigest : undefined;
  const answerDigest = "answerDigest" in file ? file.answerDigest : undefined;
  const reportDigest = "reportDigest" in file ? file.reportDigest : undefined;
  const handoffs = "handoffs" in file ? file.handoffs : undefined;
  if (
    !validateJournalRef(record) ||
    !validateContract("urn:factory:session:JournalRef:1", record).ok ||
    !validateTurnExecution(execution) ||
    (summaryDigest !== undefined && !validateDigest(summaryDigest)) ||
    (resultDigest !== undefined && !validateDigest(resultDigest)) ||
    (answerDigest !== undefined && !validateDigest(answerDigest)) ||
    (reportDigest !== undefined && !validateDigest(reportDigest)) ||
    (handoffs !== undefined && !validateTurnHandoffs(handoffs)) ||
    record.variant !== "found" ||
    record.phase !== "completed" ||
    record.result?.variant !== "completed"
  )
    refuse("invalid_request", "The journal holds no completed turn");
  const { result, fence, batchId } = record;
  if (
    record.journalId !== journalId ||
    result.journalRef !== journalId ||
    journalIdOf(logicalTurn, fence) !== journalId ||
    execution.batchId !== batchId ||
    ![record, result, execution].every(
      (part) => isDeepStrictEqual(part.logicalTurn, logicalTurn) && isDeepStrictEqual(part.fence, fence),
    ) ||
    result.consumedDeliveryIds.some((id) => !execution.deliveryIds.includes(id))
  )
    refuse("invalid_request", "The journal belongs to another turn");
  // Both digest fields name the seal itself, so the host hashes the record with both blank.
  const open = { ...record, digest: blank, result: { ...result, journalDigest: blank } };
  const seal = digest(
    json({ execution, record: open, summaryDigest, answerDigest, resultDigest, reportDigest, handoffs }),
  );
  if (record.digest !== seal || result.journalDigest !== seal)
    refuse("IDEMPOTENCY_CONFLICT", "The journal differs from its seal");
  const shipped = result.turnOutcome === "result" && result.wipCommit !== undefined;
  if (shipped !== (summaryDigest !== undefined))
    refuse("invalid_request", "A change summary belongs to every result with a commit, and to nothing else");
  if (answerDigest && (summaryDigest || result.turnOutcome !== "result"))
    refuse("invalid_request", "Only the result of a run that changed nothing can be a review");
  if (resultDigest && (summaryDigest || answerDigest || reportDigest || result.turnOutcome !== "result"))
    refuse("invalid_request", "A brief requires a result without a change or review");
  if (reportDigest && (answerDigest || resultDigest || result.turnOutcome !== "result"))
    refuse("invalid_request", "A helper report requires a result without a review or research");
  return {
    record,
    completion: result,
    ...(resultDigest && { resultDigest }),
    ...(summaryDigest && { summaryDigest }),
    ...(answerDigest && { answerDigest }),
    ...(reportDigest && { reportDigest }),
    ...(handoffs && { handoffs }),
  };
}

export async function readReport(files: JournalFiles, { reportDigest, summaryDigest }: Sealed) {
  if (!reportDigest) return undefined;
  const bytes = await awaited("result_not_found", () => files.readResult(reportDigest));
  if (digestBytes(bytes) !== reportDigest) refuse("IDEMPOTENCY_CONFLICT", "The report differs from the sealed one");
  let decoded: string;
  try {
    decoded = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    refuse("IDEMPOTENCY_CONFLICT", "The report is not valid UTF-8");
  }
  if (!decoded.isWellFormed() || decoded.includes("\0") || (!summaryDigest && !decoded.trim()))
    refuse("IDEMPOTENCY_CONFLICT", "The report is invalid");
  return { digest: reportDigest, size: bytes.byteLength };
}

export async function readResearch(files: JournalFiles, { resultDigest }: Sealed) {
  if (!resultDigest) return undefined;
  const bytes = await awaited("result_not_found", () => files.readResult(resultDigest));
  const result = readStageResult(bytes, resultDigest);
  if (!result) refuse("IDEMPOTENCY_CONFLICT", "The result differs from the sealed one");
  return { result, resultDigest };
}

/** What a review found. Storage compares it with the change that the run was started for. */
export async function readAnswer(files: JournalFiles, { answerDigest }: Sealed): Promise<ReviewAnswer | undefined> {
  if (!answerDigest) return undefined;
  const answer = await awaited("answer_not_found", () => files.readAnswer(answerDigest));
  if (!validateReviewAnswer(answer) || digest(json(answer)) !== answerDigest)
    refuse("IDEMPOTENCY_CONFLICT", "The review differs from the sealed one");
  return answer;
}

export async function readSummary(files: JournalFiles, sealed: Sealed): Promise<ChangeSummary | undefined> {
  const { summaryDigest, completion, record } = sealed;
  if (!summaryDigest) return undefined;
  const summary = await awaited("summary_not_found", () => files.readSummary(record.journalId, summaryDigest));
  if (
    !validateChangeSummary(summary) ||
    checkRules(summary).length ||
    digest(json(summary)) !== summaryDigest ||
    summary.headRevision !== completion.wipCommit
  )
    refuse("IDEMPOTENCY_CONFLICT", "The change summary differs from the sealed one");
  return summary;
}
