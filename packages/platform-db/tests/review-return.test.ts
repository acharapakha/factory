import { afterEach, describe, expect, it, mock, spyOn } from "bun:test";
import { validateItemId } from "@acharapakha/factory-contracts";
import { digest } from "@acharapakha/factory-contracts/digest";
import { aFence, aLogicalTurn, approvalPolicy, testRunRules } from "@acharapakha/factory-testkit";
import { Pool } from "pg";
import { openRepositories, type Reads, readTogether, recordApproval, reviewDigest } from "../src/index.ts";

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
  objections: ["weaker_test"],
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

async function session(
  history: string[],
  reviews?: (sql: string, params: readonly unknown[]) => unknown[] | undefined,
) {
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
    const reviewed = reviews?.(sql, params);
    if (reviewed) return reviewed;
    if (sql.includes("from public.activity_results")) return [];
    if (sql.includes("planOfReview")) return [];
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

  it.each([null, "design"])("a silent correction keeps the objection (focus %s)", async (focus) => {
    const row = (id: string, focus: string | null, traversal: string, head: string, objection = false) => ({
      run_id: id,
      traversal_id: traversal,
      focus,
      launched: true,
      revoked: false,
      phase: "completed",
      head_revision: head,
      diff_digest: digest(head),
      decision: null,
      answer: {
        schemaVersion: 1,
        headRevision: head,
        diffDigest: digest(head),
        answer: objection ? "ask_owner" : "approve",
        summary: "Checked",
        lookedAt: [],
        reasons: objection ? [{ code: "unsure", text: "Check this.", paths: ["f"] }] : [],
      },
    });
    const head = "b".repeat(40);
    const objection = row("two", focus, "before", change.headRevision, true);
    const prior = focus ? [row("one", "correctness", "before", change.headRevision), objection] : [objection];
    const current = row("again", focus, "after", head);
    const planOfReview = {
      kind: "item",
      headRevision: head,
      diffDigest: digest(head),
      previous: "before",
      ...(focus && { only: focus }),
      priorDigest: digest("missing"),
    };
    let answered = false;
    const partial = row("third", "correctness", "partial", head);
    const { ctx } = await session([], (sql, params) => {
      if (params[1] === "partial") {
        if (sql.includes("planOfReview")) return [];
        if (sql.includes("candidates")) return [{ run_id: "third" }];
        return [partial, { ...current, traversal_id: "partial", answer: null }];
      }
      if (sql.includes("planOfReview"))
        return params[1] === "before"
          ? []
          : [
              {
                traversal_id: "after",
                result: {
                  variant: "resolved",
                  stageRuntimeRef: "runtime",
                  runtimeManifestRef: "manifest",
                  compatibilityEvidenceRef: "evidence",
                  selectionRevision: 1,
                  planOfReview,
                },
              },
            ];
      if (sql.includes(") reviews order by began nulls last"))
        return answered ? [...prior, current] : focus ? [...prior, partial] : prior;
      if (sql.includes("visible_launch_content"))
        return params[1] === "before" ? prior : [answered ? current : { ...current, answer: null }];
      if (sql.includes("candidates")) return [{ run_id: params[1] === "before" ? "two" : "again" }];
    });
    const read = () => readTogether(ctx, (db) => db.review(itemId));
    expect(await read()).toBeNull();
    planOfReview.priorDigest = await readTogether(ctx, async (db) =>
      reviewDigest(await db.reviewRuns(itemId, "before")),
    );
    // A silent return leaves the original objection for the next round, under its own run and commit.
    expect(await read()).toMatchObject({ runId: "again", answer: null });
    expect(await readTogether(ctx, (db) => db.review(itemId, false, "answered"))).toMatchObject({
      runId: "two",
      answer: objection.answer,
    });
    const previous = () => readTogether(ctx, (db) => db.reviewRuns(itemId, "next", true));
    expect(await previous()).toContainEqual(
      expect.objectContaining({ runId: "two", headRevision: change.headRevision, answer: objection.answer }),
    );
    answered = true;
    expect(await previous()).toMatchObject([{ runId: "again", answer: current.answer }]);
    if (!focus) return;
    const passed = {
      runId: "again",
      answer: current.answer,
      other: { runId: "one", answer: prior[0]?.answer },
    };
    expect(await read()).toMatchObject(passed);
    expect(await readTogether(ctx, (db) => db.review(itemId, false, { traversalId: "after" }))).toMatchObject(passed);
    expect(await readTogether(ctx, (db) => db.review(itemId, false, "answered"))).toMatchObject({ runId: "again" });
    const approval = prior[0] ?? expect.unreachable();
    approval.revoked = true;
    expect(await read()).toBeNull();
    approval.revoked = false;
    approval.answer.summary = "Different";
    expect(await read()).toBeNull();
  });

  it("a big change names the review that ended without an answer", async () => {
    const answer = { schemaVersion: 1, ...change, answer: "approve", summary: "Read", lookedAt: [], reasons: [] };
    const row = (id: string, focus: string) => ({
      run_id: id,
      traversal_id: "before",
      focus,
      launched: true,
      revoked: false,
      phase: "completed",
      head_revision: change.headRevision,
      diff_digest: change.diffDigest,
      decision: null as string | null,
      answer: answer as typeof answer | null,
    });
    const correctness = row("one", "correctness");
    const design = row("two", "design");
    const { ctx } = await session([], (sql) => {
      if (sql.includes("planOfReview")) return [];
      if (sql.includes("visible_launch_content")) return [design, correctness];
      if (sql.includes("candidates")) return [{ run_id: "two" }];
    });
    const read = () => readTogether(ctx, (db) => db.review(itemId));
    expect(await read()).not.toHaveProperty("unanswered");
    design.answer = null;
    expect(await read()).toMatchObject({ runId: "two", answer: null, unanswered: ["design"], other: { answer } });
    // A spending limit has a reason of its own.
    design.decision = "spend_limit";
    expect(await read()).not.toHaveProperty("unanswered");
    design.decision = null;
    correctness.answer = null;
    expect(await read()).toMatchObject({ answer: null, unanswered: ["correctness", "design"] });
  });

  it("an identical return keeps the original answer and covers only the proved head", async () => {
    const headRevision = "b".repeat(40);
    const planOfReview = {
      kind: "mechanical",
      headRevision,
      diffDigest: change.diffDigest,
      previous: "before",
      priorDigest: digest("missing"),
    };
    const answer = { schemaVersion: 1, ...change, answer: "approve", summary: "Checked", lookedAt: [], reasons: [] };
    const row = {
      run_id: runId,
      traversal_id: "before",
      focus: null,
      launched: true,
      revoked: false,
      phase: "completed",
      head_revision: change.headRevision,
      diff_digest: change.diffDigest,
      decision: null,
      answer,
    };
    let base = "c".repeat(40);
    let selected = false;
    const { ctx } = await session([], (sql, params) => {
      if (sql.includes("planOfReview"))
        return params[1] === null
          ? [
              {
                traversal_id: "after",
                result: {
                  variant: "resolved",
                  stageRuntimeRef: "runtime",
                  runtimeManifestRef: "manifest",
                  compatibilityEvidenceRef: "evidence",
                  selectionRevision: 1,
                  planOfReview,
                },
              },
            ]
          : [];
      if (sql.includes("visible_launch_content")) return [row];
      if (sql.includes("candidates")) return params[1] === "before" || selected ? [{ run_id: runId }] : [];
      if (sql.includes("visible_change_summaries"))
        return [
          {
            body: {
              ...change,
              repository: "repo",
              headRevision: params[1],
              baseRevision: params[1] === headRevision ? base : "c".repeat(40),
              labels,
              files: [],
              truncated: false,
              diffRef: "diff",
              commitCount: 1,
            },
          },
        ];
    });
    const read = () => readTogether(ctx, (db) => db.review(itemId));
    planOfReview.priorDigest = await readTogether(ctx, async (db) =>
      reviewDigest(await db.reviewRuns(itemId, "before")),
    );
    expect(await read()).toMatchObject({
      answer,
      coveredHead: headRevision,
      judgement: "mechanical",
      traversalId: "after",
    });
    selected = true;
    expect(await read()).toBeNull();
    selected = false;
    base = "d".repeat(40);
    expect(await read()).toBeNull();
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
      {
        ...request,
        ...change,
        number: 2,
        artifactId: "finding",
        digest: finding.digest,
        assignmentId,
        objections: ["weaker_test"],
      },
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

describe("the owner's words and the review", () => {
  const back = (citationRef: string, more: object = {}) => ({ kind: "sent_back", citationRef, ...more });
  /** `shown` names the citations that the objective of each review run quoted. */
  async function covers(
    returns: readonly { kind: string }[],
    shown: Record<string, string[]>,
    other?: { runId: string; headRevision: string },
    given = false,
  ) {
    const { ctx } = await session([], (sql, params) => {
      if (sql.includes("select r.kind"))
        return returns.map(({ kind, ...more }, i) => ({
          kind,
          record_id: `approval-${i}`,
          body: { approvalId: `approval-${i}`, number: i + 1, ...more },
        }));
      if (sql.includes("as given")) {
        expect(params).toStrictEqual([itemId, `approval-${returns.findLastIndex(({ kind }) => kind === "sent_back")}`]);
        return [{ given }];
      }
      if (sql.includes("b.batch->>'objectiveRef'")) return (shown[String(params[1])] ?? []).map((id) => ({ id }));
      return undefined;
    });
    const review = {
      runId,
      headRevision: change.headRevision,
      ...(other && { other: { runId: other.runId, answer: { headRevision: other.headRevision } } }),
    } as unknown as Parameters<Reads["ownerReturn"]>[1];
    return readTogether(ctx, (read) => read.ownerReturn(itemId, Object.keys(shown).length ? review : null));
  }

  // Why: a yes from a review that never saw a remark says nothing about it.
  it("only a review that was given every remark covers them", async () => {
    const both = [back("one"), { kind: "review_return" }, back("two")];
    expect(await covers([{ kind: "review_return" }], {})).toBe(false);
    expect(await covers(both, { [runId]: ["one", "two"] })).toBe("read");
    expect(await covers(both, { [runId]: ["one"] })).toBe("unread");
    expect(await covers(both, {})).toBe("unread");
  });

  it("two reviewers of one commit both need the remark, and one of an earlier commit doesn't count", async () => {
    const other = { runId: "other", headRevision: change.headRevision };
    expect(await covers([back("one")], { [runId]: ["one"] }, other)).toBe("unread");
    expect(await covers([back("one")], { [runId]: ["one"], other: ["one"] }, other)).toBe("read");
    expect(await covers([back("one")], { [runId]: ["one"] }, { ...other, headRevision: "b".repeat(40) })).toBe("read");
  });

  it("the wish to see the next version holds until a later return without it", async () => {
    const look = back("one", { showNext: true });
    expect(await covers([look], { [runId]: ["one"] })).toBe("look");
    expect(await covers([look, back("two")], { [runId]: ["one", "two"] })).toBe("read");
  });

  // Why: the wish is for one version. A repair after its owner approved that one is a change like any other.
  it("the wish to see the next version ends once the owner approved one", async () => {
    const history = [back("one", { showNext: true }), { kind: "automatic_return" }];
    expect(await covers(history, { [runId]: ["one"] })).toBe("look");
    expect(await covers(history, { [runId]: ["one"] }, undefined, true)).toBe("read");
    expect(await covers(history, { [runId]: [] }, undefined, true)).toBe("unread");
  });
});
