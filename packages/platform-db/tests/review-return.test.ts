import assert from "node:assert/strict";
import { type TestContext, test } from "node:test";
import { validateItemId } from "@acharapakha/factory-contracts";
import { digest } from "@acharapakha/factory-contracts/digest";
import { aFence, aLogicalTurn, approvalPolicy, testRunRules } from "@acharapakha/factory-testkit";
import { Pool } from "pg";
import { openRepositories, readTogether, recordApproval } from "../src/index.ts";

const { runId } = aFence();
const { projectId, assignmentId } = aLogicalTurn({ projectId: "10000000-0000-4000-8000-000000000001" });
const worker = { kind: "service", actorId: "worker", instanceId: "local" } as const;
const itemId = "item";
assert.ok(validateItemId(itemId));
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

async function session(t: TestContext, history: string[]) {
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
      assert.match(sql, /'review_return'/);
      assert.match(sql, /order by .*number.*::int/);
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
      assert.deepEqual(params, ["assessment", request.approvalId]);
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
    assert.fail(sql);
  }
  t.mock.method(Pool.prototype, "connect", async () => ({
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
  t.after(() => db.close());
  const opened = await db.resolveScope(worker, projectId);
  assert.ok(opened.ok);
  const ctx = opened.value;
  const save = (input = request, evidence = finding, verify = async (): Promise<typeof runId | null> => runId) =>
    recordApproval(
      ctx,
      { workflowId: "return", effectSeq: 0, operation: "approval.reviewReturn", input },
      approvalPolicy,
      ({ area }) => area.reviewReturn(input, "finding", 2, evidence, verify, testRunRules.joinLabels),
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

test("history includes review returns in ordinal order without a program citation", async (t) => {
  const { ctx } = await session(t, ["review_return", "sent_back"]);
  assert.deepEqual(await readTogether(ctx, (read) => read.returns(itemId)), [
    { kind: "review_return", number: 1, approvalId: "approval-0", recordId: "record-0" },
    { kind: "sent_back", number: 2, approvalId: "approval-1", recordId: "record-1" },
  ]);
});

test("a review after two returns saves only the exhausted answer", async (t) => {
  const { save, writes, locks } = await session(t, ["automatic_return", "review_return"]);
  assert.equal(await save(), "exhausted");
  assert.deepEqual(locks, ["labels", "item"]);
  assert.deepEqual(writes, []);
});

test("a review cannot send back another pass or a paused item", async (t) => {
  const { save, writes, item } = await session(t, []);
  assert.equal(await save({ ...request, traversalId: "other" }), "stale_revision");
  item.status = "paused";
  assert.equal(await save(), "stale_revision");
  assert.deepEqual(writes, []);
});

test("only the gate assessment for this item and pass can allow the return", async (t) => {
  const { save, writes, assessment } = await session(t, []);
  assessment.mayReturn = false;
  assert.equal(await save(), "invalid_request");
  assessment.mayReturn = true;
  assessment.assessment.scope.traversalId = "other";
  assert.equal(await save(), "invalid_request");
  assert.deepEqual(writes, []);
});

test("a sensitive source without a recorded return cannot reach the writer", async (t) => {
  const { save, writes } = await session(t, []);
  assert.equal(await save(), "not_needed");
  assert.deepEqual(writes, []);
});

test("the stored assessment binds the review to its head, diff and finding carrying a recorded failed check", async (t) => {
  const { save, writes } = await session(t, ["automatic_return"]);
  assert.equal(await save(request, { ...finding, diffDigest: digest("other") }), "invalid_request");
  assert.equal(await save(request, { ...finding, headRevision: "b".repeat(40) }), "invalid_request");
  assert.equal(await save(), 2);
  assert.deepEqual(writes[0], [
    "review_return",
    { ...request, ...change, number: 2, artifactId: "finding", digest: finding.digest, assignmentId },
  ]);
  assert.partialDeepStrictEqual(writes[1], {
    mediaKind: "stage_finding",
    id: "finding",
    labels: { ...labels, sensitive: true, sSources: ["private", "review"] },
    provenance: { provenanceId: "review" },
  });
});

test("a review replaced during scanning closes the request without spending a return", async (t) => {
  const { save, writes } = await session(t, []);
  assert.equal(await save(request, finding, async () => null), "stale_revision");
  assert.deepEqual(writes, []);
});

test("reviewLabels joins verified turn labels and drops incomplete reviews", async (t) => {
  const { ctx, setTurns } = await session(t, []);
  const readLabels = () => readTogether(ctx, (read) => read.reviewLabels(runId));
  assert.equal(await readLabels(), null);
  setTurns([{ labels, reviewed: false }]);
  assert.equal(await readLabels(), null);
  setTurns([
    { labels, reviewed: false },
    { labels: null, reviewed: true },
  ]);
  assert.equal(await readLabels(), null);
  setTurns([
    { labels: { ...labels, uSources: ["ticket"] }, reviewed: false },
    { labels: { ...labels, sensitive: true, uSources: ["note"], sSources: ["secret"] }, reviewed: true },
  ]);
  assert.deepEqual(await readLabels(), {
    untrusted: true,
    sensitive: true,
    uSources: ["note", "ticket"],
    sSources: ["secret"],
  });
});

test("researchReport returns null labels for missing or invalid stored labels without rejecting the read", async (t) => {
  const { ctx, setResearch } = await session(t, []);
  const resultDigest = digest("report");
  const readReport = () => readTogether(ctx, (read) => read.researchReport(itemId));
  assert.equal(await readReport(), null);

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
    if (rejectsBrief) await assert.rejects(readTogether(ctx, (read) => read.researchBrief(itemId)));
    assert.deepEqual(await readReport(), {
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
  assert.deepEqual(await readReport(), {
    artifactId: "checkpoint",
    runId,
    traversalId: scope.traversalId,
    resultDigest,
    labels: sensitiveOnly,
  });
});
