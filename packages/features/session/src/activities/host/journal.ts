import { lstat, readdir } from "node:fs/promises";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import {
  type Digest,
  type Fence,
  type JournalRef,
  type JournalRequest,
  type LogicalTurn,
  type RunId,
  type TurnExecution,
  type TurnExecutionResult,
  type TurnHandoffs,
  type TurnLoss,
  validateContract,
  validateJournalRef,
  validateTurnExecution,
  validateTurnHandoffs,
} from "@acharapakha/factory-contracts";
import { canonicalJson } from "@acharapakha/factory-contracts/digest";
import { isCurrent } from "@acharapakha/factory-domain/runs";
import type { SessionHostOptions } from "./bindings.ts";
import { attemptPath, hostClean } from "./cleanup.ts";
import { hash, Refusal, read, replace, requireHost } from "./private.ts";

type Found = Extract<JournalRef, { variant: "found" }>;
const blank: Digest = `sha256:${"0".repeat(64)}`;
/** The files that the turn left in the file store, by digest, and its handoffs. The seal covers them. */
interface SealedFiles {
  readonly summaryDigest?: Digest | undefined;
  readonly resultDigest?: Digest | undefined;
  readonly answerDigest?: Digest | undefined;
  readonly reportDigest?: Digest | undefined;
  readonly handoffs?: TurnHandoffs | undefined;
}
function seal(
  record: Found,
  execution: TurnExecution,
  { summaryDigest, answerDigest, resultDigest, reportDigest, handoffs }: SealedFiles,
) {
  // Both digest fields name this same seal. Normalize their slots before hashing.
  const copy = structuredClone(record);
  copy.digest = blank;
  if (copy.result?.variant === "completed") copy.result.journalDigest = blank;
  return hash(
    canonicalJson(
      JSON.parse(
        JSON.stringify({ execution, record: copy, summaryDigest, answerDigest, resultDigest, reportDigest, handoffs }),
      ),
    ),
  );
}
/** One file for each turn of one attempt. Its name follows from them alone. */
function nameOf({ projectId, assignmentId, logicalTurnSeq }: LogicalTurn, runId: string, attemptId: string) {
  const logicalTurn = { projectId, assignmentId, logicalTurnSeq };
  return `journal-${hash(canonicalJson({ logicalTurn, runId, attemptId })).slice(7)}`;
}
/** Whether the record tells of exactly this execution. */
function tells(record: unknown, execution: TurnExecution): record is Found {
  const { logicalTurn, fence, batchId, deliveryIds } = execution;
  return (
    validateJournalRef(record) &&
    record.variant === "found" &&
    validateContract("urn:factory:session:JournalRef:1", record).ok &&
    (record.result?.variant !== "completed" ||
      record.result.consumedDeliveryIds.every((id) => deliveryIds.includes(id))) &&
    record.journalId === nameOf(logicalTurn, fence.runId, fence.attemptId) &&
    record.batchId === batchId &&
    isDeepStrictEqual(fence, record.fence) &&
    isDeepStrictEqual(logicalTurn, record.logicalTurn) &&
    record.projectId === logicalTurn.projectId &&
    record.runId === fence.runId
  );
}
/** The record under this name and the execution it was sealed with. A file that isn't whole is refused. */
async function open(root: string, journalId: string) {
  const raw = await read(join(root, `${journalId}.json`));
  if (raw === undefined) return undefined;
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    throw new Refusal("journal_invalid");
  }
  requireHost(
    data &&
      typeof data === "object" &&
      "execution" in data &&
      validateTurnExecution(data.execution) &&
      "record" in data &&
      tells(data.record, data.execution) &&
      data.record.journalId === journalId,
    "journal_conflict",
  );
  const { execution, record } = data;
  const summaryDigest = "summaryDigest" in data ? data.summaryDigest : undefined;
  const answerDigest = "answerDigest" in data ? data.answerDigest : undefined;
  const resultDigest = "resultDigest" in data ? data.resultDigest : undefined;
  const reportDigest = "reportDigest" in data ? data.reportDigest : undefined;
  const handoffs = "handoffs" in data ? data.handoffs : undefined;
  requireHost(
    resultDigest === undefined ||
      (isDigest(resultDigest) &&
        !answerDigest &&
        !summaryDigest &&
        !reportDigest &&
        record.result?.variant === "completed" &&
        record.result.turnOutcome === "result" &&
        !record.result.wipCommit),
    "journal_invalid",
  );
  requireHost(
    reportDigest === undefined ||
      (isDigest(reportDigest) &&
        !answerDigest &&
        !resultDigest &&
        record.result?.variant === "completed" &&
        record.result.turnOutcome === "result"),
    "journal_invalid",
  );
  requireHost(summaryDigest === undefined || isDigest(summaryDigest), "journal_invalid");
  requireHost(answerDigest === undefined || isDigest(answerDigest), "journal_invalid");
  requireHost(handoffs === undefined || validateTurnHandoffs(handoffs), "journal_invalid");
  requireHost(
    seal(record, execution, { summaryDigest, answerDigest, resultDigest, reportDigest, handoffs }) === record.digest,
    "journal_invalid",
  );
  return { execution, record, summaryDigest };
}

/** The seal identifies both the source run and the exact commit the host put in its mirror. */
export async function savedChanges(root: string, projectId: string, runs: ReadonlySet<RunId>) {
  const changes = [];
  const names = new Set((await readdir(root)).sort());
  for (const name of names) {
    // Without its journal, a mirror cannot be assigned to any run.
    if (/^journal-[a-f0-9]{64}\.git$/.test(name))
      requireHost(names.has(`${name.slice(0, -4)}.json`), "journal_missing");
    if (!/^journal-[a-f0-9]{64}\.json$/.test(name)) continue;
    requireHost((await lstat(join(root, name))).isFile(), "journal_invalid");
    const journalId = name.slice(0, -5);
    const found = await open(root, journalId);
    requireHost(found, "journal_missing");
    const { record, summaryDigest } = found;
    if (record.projectId !== projectId || !runs.has(record.runId) || !summaryDigest) continue;
    const revision = record.result?.wipCommit;
    requireHost(revision && /^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(revision), "journal_invalid");
    changes.push({ runId: record.runId, journalId, revision });
  }
  return changes;
}
/** After workflow closure a host may still be sealing a completion or limit. Check every attempt after cleanup. */
export async function canAbandonTurn(root: string, turn: LogicalTurn, lineage: readonly Fence[]) {
  const runs = lineage.map(({ runId }) => runId);
  if (!(await hostClean(root, runs))) return false;
  for (const { runId, attemptId } of lineage) {
    const found = await open(root, nameOf(turn, runId, attemptId));
    if (found?.record.result) return false;
  }
  return true;
}

/** The run that a stored journal is of, or `undefined` when there is none under this name. */
export const runOf = async (root: string, journalId: string) => (await open(root, journalId))?.record.runId;
export function journal(root: string, execution: TurnExecution) {
  const { logicalTurn, fence, batchId } = execution;
  const { projectId } = logicalTurn;
  const { runId, attemptId } = fence;
  const journalId = nameOf(logicalTurn, runId, attemptId);
  const base = { variant: "found", logicalTurn, fence, projectId, runId, batchId, journalId } as const;
  async function load() {
    const found = await open(root, journalId);
    requireHost(!found || isDeepStrictEqual(execution, found.execution), "journal_conflict");
    return found?.record;
  }
  async function write(
    phase: Found["phase"],
    fields: { result?: TurnExecutionResult; loss?: TurnLoss; resumeRef?: string } = {},
    files: SealedFiles = {},
    beforeSeal?: (seal: Digest) => Promise<void>,
  ) {
    const record: Found = { ...base, phase, ...fields, digest: blank };
    record.digest = seal(record, execution, files);
    if (record.result?.variant === "completed") record.result.journalDigest = record.digest;
    requireHost(tells(record, execution), "journal_invalid");
    if (beforeSeal) await beforeSeal(record.digest);
    await replace(join(root, `${journalId}.json`), JSON.stringify({ execution, record, ...files }));
    return record;
  }
  return { journalId, load, write };
}
function isDigest(value: unknown): value is Digest {
  return typeof value === "string" && /^sha256:[a-f0-9]{64}$/.test(value);
}

/** What the named attempt left of this turn. Control confirms the live fence and what it stored of the presentation. */
export async function readJournal(host: SessionHostOptions, request: JournalRequest): Promise<JournalRef> {
  const { logicalTurn, runId, projectId, originalAttemptId, fence } = request;
  requireHost(
    projectId === host.projectId && logicalTurn.projectId === projectId && fence.runId === runId,
    "journal_scope",
  );
  const stored = await host.original(structuredClone(request));
  const found = await open(host.root, nameOf(logicalTurn, runId, originalAttemptId));
  async function stopMarker(generation: number | undefined) {
    if (generation === undefined) return;
    const path = attemptPath(host.root, { runId, attemptId: originalAttemptId, generation });
    if ((await read(path)) === "stopped") return { stoppedByFactory: true } as const;
  }
  if (!found)
    return { variant: "missing", projectId, runId, logicalTurn, ...(await stopMarker(request.originalGeneration)) };
  const { execution, record } = found;
  requireHost(
    stored &&
      execution.batchId === stored.batchId &&
      execution.turnContentDigest === stored.turnContentDigest &&
      // Every new fence of a run has a higher generation, so the writer's is the live one or an older one.
      (isCurrent(fence, execution.fence) || execution.fence.generation < fence.generation),
    "journal_scope",
  );
  return record.phase === "started" ? { ...record, ...(await stopMarker(record.fence.generation)) } : record;
}
