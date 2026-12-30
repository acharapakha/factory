import { expect } from "bun:test";
import { type ChangeSummary, validateRunId, type WorkTypePackEntry } from "@acharapakha/factory-contracts";
import { digest } from "@acharapakha/factory-contracts/digest";
import type { Reads } from "@acharapakha/factory-platform-db";
import { aLogicalTurn } from "@acharapakha/factory-testkit";
import { type ShippingOptions, shipping } from "../src/bindings/shipping.ts";
import { ids, intake, service } from "./fixtures.ts";
import { database } from "./reads.ts";

export const itemId = "item-1";
export const baseRevision = "a".repeat(40);
export const headRevision = "b".repeat(40);
export const repo = { owner: "org", name: "repo" };
export const labels = { untrusted: true, sensitive: false, uSources: ["ticket"], sSources: [] };
export const ticket = {
  identifier: "EX-1",
  objective: { text: 'Implement the ticket.\n{"title":{"text":"same","source":{"revision":"1"}}}', labels },
};
export const stored = {
  endReason: null,
  undelivered: false,
  record: intake,
  itemId,
  tryNumber: 1,
  workType: "work",
  repository: "repo",
  baseRevision,
  ticket,
};
export const item = {
  workType: "work",
  route: ["writer", "review", "ship"].map((stageId) => ({ stageId, traversalId: stageId })),
  status: "running" as const,
  depth: 0,
  cohort: { variant: "stable" as const },
  manifestId: null,
  revision: 1,
  factRef: "fact",
  edges: [],
  links: [],
  endReason: null,
  ciWaitUntil: null,
};
export const run = { ...ids, itemId, phase: "completed", provider: "claude", headRevision };
export const change: ChangeSummary = {
  baseRevision,
  headRevision,
  repository: "repo",
  files: [],
  labels,
  diffDigest: digest("diff"),
  diffRef: "diff",
  commitCount: 1,
  truncated: false,
};
export const scope = { itemId, traversalId: "ship" };
export const options: ShippingOptions = {
  projectId: ids.projectId,
  machineId: "machine",
  dataRoot: "/data",
  repository: { repoId: "repo", baseRef: "main", connectorInstanceId: "code", place: { repo } },
  workTypes: [],
  service,
  writes: (_, stage) => stage === "writer",
  criticalPaths: [],
  passthrough: false,
  accountEmails: async () => ["owner@example.org"],
  scanner: { scan: async () => ({ ok: true, value: [] }) },
  files: { put: async () => expect.unreachable() },
  report: () => {},
  updateSource: async () => expect.unreachable(),
};
export function resolver(message = "Clean change") {
  return shipping(options, {
    publishedTexts: async ({ headSha }) => ({
      ok: true,
      value: { commits: [{ id: headSha, message }], names: [], added: [] },
    }),
    changedFiles: async () => ({ ok: true, value: [] }),
  });
}
export function read(overrides: Partial<Reads> = {}) {
  return database({
    item: async () => item,
    intake: async () => stored,
    stageFinal: async () => null,
    delegation: async () => null,
    traversalRuns: async (_, id) =>
      id === "review" ? [{ ...run, provider: "codex", headRevision: "c".repeat(40) }] : [run],
    changeSummary: async () => change,
    runResult: async () => "journal",
    earlierLabels: async () => [],
    reviewRuns: async () => [],
    publications: async () => [],
    returns: async () => [],
    itemAttemptUsage: async () => [],
    shipRecords: async () => [],
    review: async () => null,
    ...overrides,
  });
}
export function writer(id: string, provider: string, head: string) {
  if (!validateRunId(id)) throw new Error(id);
  return { ...run, runId: id, provider, headRevision: head };
}
export const prior = writer("first", "codex", "e".repeat(40));
export const attempt = (
  row: Pick<ReturnType<typeof writer>, "runId" | "provider">,
  traversalId: string,
  review = false,
) => ({
  runId: row.runId,
  provider: row.provider,
  model: "model",
  generation: 1,
  turn: 1,
  counts: null,
  receivedAt: null,
  traversalId,
  stageId: null,
  review,
});

export function twoWriterKind(workTypes: readonly WorkTypePackEntry[], workType: string) {
  const twoWriter = structuredClone(workTypes.find(({ definition }) => definition.typeId === "ticket_with_review"));
  if (!twoWriter) expect.unreachable();
  const [lead] = twoWriter.stageBindings;
  const implPassed = twoWriter.definition.edges.find((e) => e.edgeId === "impl_passed");
  const sentBack = twoWriter.definition.edges.find((e) => e.onOutcome === "sent_back");
  if (!lead || !implPassed || sentBack?.to.variant !== "stage") expect.unreachable();
  twoWriter.definition.typeId = workType;
  twoWriter.definition.stages.splice(1, 0, { stageId: "complete" });
  twoWriter.stageBindings.splice(1, 0, { ...structuredClone(lead), stageId: "complete" });
  twoWriter.definition.edges.push({ ...structuredClone(implPassed), edgeId: "complete_passed", from: "complete" });
  implPassed.to = { variant: "stage", stageId: "complete" };
  sentBack.to.stageId = "complete";

  return twoWriter;
}

export function secondWriterTurn(
  targetId: string,
  failureClass?: "no_commit" | "change_checks_failed",
): Reads["committedTurn"] {
  const logicalTurn = aLogicalTurn();
  return async (_, resultRef) => ({
    logicalTurn,
    checkpointId: "checkpoint",
    turnOutcome: "result",
    askIds: [],
    checkIns: [],
    resultRef,
    failureObservations: failureClass
      ? [
          {
            logicalTurn,
            checkId: failureClass === "no_commit" ? "workspace" : "change_checks",
            failureClass,
            targetId,
            resultRef,
          },
        ]
      : [],
  });
}
