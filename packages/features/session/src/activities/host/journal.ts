import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import {
  type Digest,
  type JournalRef,
  type JournalRequest,
  type TurnExecution,
  type TurnExecutionResult,
  type TurnLoss,
  validateContract,
  validateJournalRef,
  validateTurnExecution,
} from "@acharapakha/factory-contracts";
import { canonicalJson } from "@acharapakha/factory-contracts/digest";
import type { SessionHostOptions } from "./bindings.ts";
import { hash, read, replace, requireHost } from "./private.ts";

type Found = Extract<JournalRef, { variant: "found" }>;
const blank: Digest = `sha256:${"0".repeat(64)}`;
function seal(record: Found, execution: TurnExecution, summaryDigest?: Digest) {
  // Both digest fields name this same seal. Normalize their slots before hashing.
  const copy = structuredClone(record);
  copy.digest = blank;
  if (copy.result?.variant === "completed") copy.result.journalDigest = blank;
  return hash(canonicalJson(JSON.parse(JSON.stringify({ execution, record: copy, summaryDigest }))));
}
export function journal(root: string, execution: TurnExecution) {
  const { logicalTurn, fence, batchId } = execution;
  const { projectId } = logicalTurn;
  const { runId, attemptId } = fence;
  const journalId = `journal-${hash(canonicalJson({ logicalTurn: { ...logicalTurn }, runId, attemptId })).slice(7)}`;
  const path = join(root, `${journalId}.json`);
  const base = { variant: "found", logicalTurn, fence, projectId, runId, batchId, journalId } as const;
  function valid(record: unknown): record is Found {
    return (
      validateJournalRef(record) &&
      record.variant === "found" &&
      validateContract("urn:factory:session:JournalRef:1", record).ok &&
      (record.result?.variant !== "completed" ||
        record.result.consumedDeliveryIds.every((id) => execution.deliveryIds.includes(id))) &&
      record.journalId === journalId &&
      record.batchId === batchId &&
      isDeepStrictEqual(fence, record.fence) &&
      isDeepStrictEqual(logicalTurn, record.logicalTurn) &&
      record.projectId === projectId &&
      record.runId === runId
    );
  }
  async function load() {
    const raw = await read(path);
    if (raw === undefined) return undefined;
    const data: unknown = JSON.parse(raw);
    requireHost(
      data &&
        typeof data === "object" &&
        "record" in data &&
        valid(data.record) &&
        "execution" in data &&
        isDeepStrictEqual(execution, data.execution),
      "journal_conflict",
    );
    const summary = "summaryDigest" in data ? data.summaryDigest : undefined;
    requireHost(summary === undefined || isDigest(summary), "journal_invalid");
    requireHost(seal(data.record, execution, summary) === data.record.digest, "journal_invalid");
    return data.record;
  }
  async function write(
    phase: Found["phase"],
    fields: { result?: TurnExecutionResult; loss?: TurnLoss; resumeRef?: string } = {},
    summaryDigest?: Digest,
  ) {
    const record: Found = { ...base, phase, ...fields, digest: blank };
    record.digest = seal(record, execution, summaryDigest);
    if (record.result?.variant === "completed") record.result.journalDigest = record.digest;
    requireHost(valid(record), "journal_invalid");
    await replace(path, JSON.stringify({ execution, record, summaryDigest }));
    return record;
  }
  return { journalId, load, write };
}
function isDigest(value: unknown): value is Digest {
  return typeof value === "string" && /^sha256:[a-f0-9]{64}$/.test(value);
}

export async function readJournal(host: SessionHostOptions, request: JournalRequest): Promise<JournalRef> {
  const { logicalTurn, runId, projectId, originalAttemptId } = request;
  requireHost(projectId === host.projectId, "journal_scope");
  const original = await host.original(structuredClone(request));
  requireHost(
    validateTurnExecution(original) &&
      original.fence.attemptId === originalAttemptId &&
      original.fence.runId === runId &&
      isDeepStrictEqual(original.logicalTurn, logicalTurn),
    "journal_scope",
  );
  return (await journal(host.root, original).load()) ?? { variant: "missing", projectId, runId, logicalTurn };
}
