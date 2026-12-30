import { afterEach, describe, expect, it, mock, spyOn } from "bun:test";
import { validateItemId } from "@acharapakha/factory-contracts";
import { digest } from "@acharapakha/factory-contracts/digest";
import { aFence, aLogicalTurn, approvalPolicy, testRunRules } from "@acharapakha/factory-testkit";
import { Pool } from "pg";
import { openRepositories, readTogether, recordApproval } from "../src/index.ts";

const testCleanups: (() => unknown)[] = [];
function registerTestCleanup(cleanup: () => unknown): void {
  testCleanups.push(cleanup);
}

const { runId } = aFence();
const { projectId, assignmentId } = aLogicalTurn({ projectId: "10000000-0000-4000-8000-000000000001" });
const worker = { kind: "service", actorId: "worker", instanceId: "local" } as const;
const itemId = "item";
if (!validateItemId(itemId)) expect.unreachable();
const scope = { projectId, itemId, traversalId: "pass" };
const request = {
  ...scope,
  stageId: "ship",
  requestId: "request",
  approvalId: "approval",
};
const change = {
  headRevision: "a".repeat(40),
  diffDigest: digest("diff"),
};
const labels = { untrusted: true, sensitive: false, uSources: ["review"], sSources: [] };
const finding = {
  ...change,
  assignmentId,
  digest: digest("finding"),
  size: 9,
  provenance: {
    provenanceId: "review",
    sourceKind: "review",
    sourceObjectId: assignmentId,
    producer: worker,
    parentRefs: [],
    observedAt: "2026-01-01T00:00:00.000Z",
    labels,
  },
};
const assessed = {
  mayReturn: true,
  assessment: {
    assessmentId: request.approvalId,
    approvalId: request.approvalId,
    scope,
    gateKind: "ship",
    operationKey: "ship",
    headRevision: change.headRevision,
    inputDigest: digest("input"),
    ci: "green",
    verdict: "owner_required",
    questions: [],
    findings: [],
    labels,
  },
  bundle: {
    operationKey: "ship",
    labels,
    items: [
      {
        variant: "diff",
        digest: change.diffDigest,
        ref: {
          projectId,
          kind: "diff",
          id: "diff",
          schemaId: "urn:factory:common:Ref:1",
          labels,
          provenanceRef: "review",
        },
      },
    ],
  },
};

const check = {
  id: "check",
  digest: digest("check"),
  labels: { ...labels, sensitive: true, uSources: ["private"], sSources: ["private"] },
  provenanceRef: "private",
  observedAt: finding.provenance.observedAt,
  mediaKind: "stage_finding",
  sourceObjectId: assignmentId,
  size: 9,
  inputs: [],
};

async function session(history: string[]) {
  const writes: unknown[] = [];
  const locks: string[] = [];
  let turns: unknown[] = [];
  let research: unknown[] = [];
  const assessment = structuredClone(assessed);
  const item = {
    status: "running",
    depth: 0,
    work_type: "ticket",
    cohort: { variant: "stable" },
    manifest_id: null,
    route: [{ stageId: request.stageId, traversalId: scope.traversalId }],
    revision: "1",
    fact_ref: "fact",
    end_reason: null,
    ci_wait_until: null,
    edges: [],
    links: [],
  };
  function respond(sql: string, params: readonly unknown[]) {
    if (sql.includes("public.principals")) return [{ grant_kind: 1, lifecycle: 2, revision: 1 }];
    if (sql.includes("from public.activity_results")) return [];
    if (sql.includes("public.activity_results")) return [{}];
    if (sql.includes("public.lock_labels")) {
      locks.push("labels");
      return [{ cursor_id: "0" }];
    }
    if (sql.includes("for no key update")) {
      locks.push("item");
      return [{ ended: false }];
    }
    if (sql.includes("select t.checkpoint_id")) return research;
    if (sql.includes("from public.items_projection")) return [item];
    if (sql.includes("select r.kind")) {
      expect(sql).toMatch(/'review_return'/);
      expect(sql).toMatch(/order by .*number.*::bigint/);
      return history.map((kind, i) => ({
        kind,
        record_id: `record-${i}`,
        body: {
          approvalId: `approval-${i}`,
          number: i + 1,
          ...(kind === "automatic_return" && { artifactId: check.id, digest: check.digest }),
        },
      }));
    }
    if (sql.includes("from public.ship_records where kind=$1")) {
      expect(params).toStrictEqual(["assessment", request.approvalId]);
      return [{ body: assessment }];
    }
    if (sql.includes("from public.approvals")) return [];
    // No second reviewer.
    if (sql.includes("visible_launch_content")) return [];
    if (sql.includes("from public.turns where run_id=$1")) return turns;
    if (sql.includes("public.run_labels")) return [{ value: { ...labels, sensitive: true, sSources: ["private"] } }];
    if (sql.includes("public.item_evidence")) return [{ evidence: { artifacts: [check], entries: [] } }];
    if (sql.includes("insert into public.ship_records")) {
      writes.push([params[1], JSON.parse(String(params[4]))]);
      return [{}];
    }
    if (sql.includes("public.append_content")) {
      writes.push(JSON.parse(String(params[0])));
      return [{ outcome: "inserted" }];
    }
    expect.unreachable(sql);
  }
  const pool: {
    connect(): Promise<{
      escapeLiteral(value: string): string;
      release(destroy: boolean): void;
      getTransactionStatus(): string | null;
      query(q: string | { text: string }, params: readonly unknown[]): Promise<unknown>;
    }>;
  } = Pool.prototype;
  spyOn(pool, "connect").mockImplementation(async () => ({
    escapeLiteral: () => "''",
    release() {},
    getTransactionStatus: () => "I",
    async query(q: string | { text: string }, params: readonly unknown[]) {
      if (typeof q !== "string") return { rows: respond(q.text, params) };
      if (q.startsWith("begin ")) return [{}, {}, { rows: [{ unsafe: false }] }];
      return { rows: [{ unsafe: false }], command: q.toUpperCase() };
    },
  }));
  const db = openRepositories({
    host: "local",
    port: 5432,
    database: "factory",
    password: { revealText: () => "test" },
    ready: { open: true },
    max: 1,
  });
  registerTestCleanup(() => db.close());
  const opened = await db.resolveScope(worker, projectId);
  if (!opened.ok) expect.unreachable();
  const ctx = opened.value;
  const save = (input = request, evidence = finding, verify = async (): Promise<typeof runId | null> => runId) =>
    recordApproval(
      ctx,
      { workflowId: "return", effectSeq: 0, operation: "approval.reviewReturn", input },
      approvalPolicy,
      ({ area }) => area.reviewReturn(input, "finding", evidence, verify, testRunRules.joinLabels),
    );
  return {
    ctx,
    writes,
    locks,
    item,
    assessment,
    save,
    setTurns: (rows: unknown[]) => (turns = rows),
    setResearch: (rows: unknown[]) => (research = rows),
  };
}

describe("review return", () => {
  afterEach(() => {
    mock.restore();
  });

  it("history includes review returns in ordinal order without a program citation", async () => {
    const { ctx } = await session(["review_return", "sent_back"]);
    expect(await readTogether(ctx, (read) => read.returns(itemId))).toStrictEqual([
      { kind: "review_return", number: 1, approvalId: "approval-0", recordId: "record-0" },
      { kind: "sent_back", number: 2, approvalId: "approval-1", recordId: "record-1" },
    ]);
  });

  it("a review after two returns saves a third finding under the item lock", async () => {
    const { save, writes, locks } = await session(["automatic_return", "review_return"]);
    expect(await save()).toBe(3);
    expect(locks).toStrictEqual(["labels", "item", "labels"]);
    expect(writes[0]).toEqual(["review_return", expect.objectContaining({ number: 3 })]);
  });

  it("a review cannot send back another pass or a paused item", async () => {
    const { save, writes, item } = await session([]);
    expect(await save({ ...request, traversalId: "other" })).toBe("stale_revision");
    item.status = "paused";
    expect(await save()).toBe("stale_revision");
    expect(writes).toStrictEqual([]);
  });

  it("only the gate assessment for this item and pass can allow the return", async () => {
    const { save, writes, assessment } = await session([]);
    assessment.mayReturn = false;
    expect(await save()).toBe("invalid_request");
    assessment.mayReturn = true;
    assessment.assessment.scope.traversalId = "other";
    expect(await save()).toBe("invalid_request");
    expect(writes).toStrictEqual([]);
  });

  it("a sensitive source without a recorded return cannot reach the writer", async () => {
    const { save, writes } = await session([]);
    expect(await save()).toBe("not_needed");
    expect(writes).toStrictEqual([]);
  });

  it("the stored assessment binds the review to its head, diff and finding carrying a recorded failed check", async () => {
    const { save, writes } = await session(["automatic_return"]);
    expect(await save(request, { ...finding, diffDigest: digest("other") })).toBe("invalid_request");
    expect(await save(request, { ...finding, headRevision: "b".repeat(40) })).toBe("invalid_request");
    expect(await save()).toBe(2);
    expect(writes[0]).toStrictEqual([
      "review_return",
      { ...request, ...change, number: 2, artifactId: "finding", digest: finding.digest, assignmentId },
    ]);
    expect(writes[1]).toMatchObject({
      mediaKind: "stage_finding",
      id: "finding",
      labels: { ...labels, sensitive: true, sSources: ["private", "review"] },
      provenance: { provenanceId: "review" },
    });
  });

  it("a review replaced during scanning closes the request without spending a return", async () => {
    const { save, writes } = await session([]);
    expect(await save(request, finding, async () => null)).toBe("stale_revision");
    expect(writes).toStrictEqual([]);
  });

  it("reviewLabels joins verified turn labels and drops incomplete reviews", async () => {
    const { ctx, setTurns } = await session([]);
    const readLabels = () => readTogether(ctx, (read) => read.reviewLabels(runId));
    expect(await readLabels()).toBe(null);
    setTurns([{ labels, reviewed: false }]);
    expect(await readLabels()).toBe(null);
    setTurns([
      { labels, reviewed: false },
      { labels: null, reviewed: true },
    ]);
    expect(await readLabels()).toBe(null);
    setTurns([
      { labels: { ...labels, uSources: ["ticket"] }, reviewed: false },
      { labels: { ...labels, sensitive: true, uSources: ["note"], sSources: ["secret"] }, reviewed: true },
    ]);
    expect(await readLabels()).toStrictEqual({
      untrusted: true,
      sensitive: true,
      uSources: ["note", "ticket"],
      sSources: ["secret"],
    });
  });

  it("researchReport returns null labels for missing or invalid stored labels without rejecting the read", async () => {
    const { ctx, setResearch } = await session([]);
    const resultDigest = digest("report");
    const readReport = () => readTogether(ctx, (read) => read.researchReport(itemId));
    expect(await readReport()).toBe(null);

    for (const [badLabels, rejectsBrief] of [
      [null, true],
      [{ untrusted: false }, true],
      [{ ...labels, uSources: [] }, false],
    ] as const) {
      setResearch([
        {
          checkpoint_id: "checkpoint",
          run_id: runId,
          traversal_id: scope.traversalId,
          digest: resultDigest,
          labels: badLabels,
        },
      ]);
      if (rejectsBrief) await expect(readTogether(ctx, (read) => read.researchBrief(itemId))).rejects.toThrow();
      expect(await readReport()).toStrictEqual({
        artifactId: "checkpoint",
        runId,
        traversalId: scope.traversalId,
        resultDigest,
        labels: null,
      });
    }

    const sensitiveOnly = { untrusted: false, sensitive: true, uSources: [], sSources: ["private"] };
    setResearch([
      {
        checkpoint_id: "checkpoint",
        run_id: runId,
        traversal_id: scope.traversalId,
        digest: resultDigest,
        labels: sensitiveOnly,
      },
    ]);
    expect(await readReport()).toStrictEqual({
      artifactId: "checkpoint",
      runId,
      traversalId: scope.traversalId,
      resultDigest,
      labels: sensitiveOnly,
    });
  });
});

afterEach(async () => {
  const errors: unknown[] = [];
  for (const cleanup of testCleanups.splice(0).reverse()) {
    try {
      await cleanup();
    } catch (error) {
      errors.push(error);
    }
  }
  if (errors.length) throw new AggregateError(errors, "Test cleanup failed");
});
