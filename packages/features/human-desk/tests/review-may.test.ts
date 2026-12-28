import assert from "node:assert/strict";
import { test } from "node:test";
import { digest } from "@acharapakha/factory-contracts/digest";
import type { Reads } from "@acharapakha/factory-platform-db";
import { programApprovalHolds, reviewApprovalHolds, reviewMay } from "../src/api/index.ts";

const writer = { runId: "writer", review: false, provider: "first" };
const reviewer = { runId: "reader", review: true, provider: "second" };
const headRevision = "a".repeat(40);
const diffDigest = digest("change");

function given({
  answer = "approve",
  phase = "completed",
  traversalId = "visit",
  head = headRevision,
  diff = diffDigest,
  stage = true,
  evidence = stage,
  attempts = [writer, reviewer],
  rules = [],
  marked = true,
  ownerInput = [],
  returns = [],
  questions = [],
  sensitive = false,
  revoked = false,
  files = [],
  projectPaths = [],
  paths = [],
  joins = [],
  summaryDigest = diffDigest,
  action = "merge",
}: {
  answer?: string | null;
  phase?: string;
  traversalId?: string;
  head?: string;
  diff?: string;
  stage?: boolean;
  evidence?: boolean;
  marked?: boolean;
  rules?: string[];
  sensitive?: boolean;
  revoked?: boolean;
  files?: string[];
  projectPaths?: string[];
  paths?: string[];
  joins?: object[];
  summaryDigest?: string;
  action?: string;
  attempts?: { runId: string; review: boolean; provider: string }[];
  ownerInput?: object[];
  returns?: object[];
  questions?: string[];
} = {}) {
  const review = answer && { answer, headRevision: head, diffDigest: diff };
  const mark = { hits: rules.map((rule) => ({ rule, reason: "Look here.", subjects: ["a"], subjectCount: 1 })) };
  const read = {
    item: async () => ({
      route: [
        { stageId: "implement", traversalId: "writer-pass" },
        ...(stage ? [{ stageId: "review", traversalId: "visit" }] : []),
        { stageId: "ship", traversalId: "shipping" },
      ],
    }),
    review: async (_: string, evenRevoked = false) =>
      revoked && !evenRevoked
        ? null
        : { runId: reviewer.runId, phase, traversalId, headRevision: head, answer: review },
    changeSummary: async () => ({
      headRevision,
      diffDigest: summaryDigest,
      files: files.map((path) => ({ path })),
      truncated: false,
    }),
    itemAttemptUsage: async () => attempts,
    shipRecords: async (kind: string) =>
      kind === "joined" ? joins : marked ? [{ mark, facts: { ownerInput: [], projectPaths } }] : [],
    ownerInput: async () => ownerInput,
    openQuestions: async () => questions,
    returns: async () => returns,
  } as unknown as Reads;
  const stored = {
    waiter: { kind: "item", itemId: "item" },
    state: { scope: { kind: "gate", approvalId: "gate", steps: [{ action, artifactRevision: headRevision }] } },
    bundle: {
      labels: { sensitive },
      items: [
        { variant: "diff", digest: diffDigest, ref: { kind: "diff" } },
        { ref: { kind: "critical_mark" }, digest: digest(mark) },
        ...(evidence
          ? [{ ref: { kind: "agent_review", id: reviewer.runId, provenanceRef: "visit" }, digest: digest(review) }]
          : []),
      ],
    },
  } as unknown as Parameters<typeof reviewApprovalHolds>[1];
  return [read, stored, paths] as const;
}
type Case = Parameters<typeof given>[0];
function judge({ holds, ...change }: Case & { holds?: boolean } = {}) {
  const [read, stored, paths] = given(change);
  return holds ? reviewApprovalHolds(read, stored, paths) : reviewMay(paths)(read, stored);
}
const programHolds = (change: Case) => programApprovalHolds(...given(change));

// Missing evidence can itself be a check. Acknowledging a check cannot supply the review.
test("only a completed yes on this pass and this exact change can answer", async () => {
  for (const change of [
    { answer: "ask_owner", rules: ["review_objection"] },
    { answer: null },
    { phase: "failed" },
    { head: "b".repeat(40) },
    { diff: digest("old") },
    { traversalId: "earlier" },
    { stage: false },
    { evidence: false, rules: ["missing_review"] },
  ])
    assert.equal(await judge(change), null, JSON.stringify(change));
});

// Why: the gate's evidence alone can't show that the writer's change survived the latest join.
test("the desk verifies the join again both when answering and at dispatch", async () => {
  const from = "b".repeat(40);
  const request = { itemId: "item", traversalId: "shipping", number: 2 };
  const joined = { from, headRevision, apart: from };
  const join = { request, result: { variant: "joined", headRevision }, joined };
  const later = { ...join, request: { ...request, number: 7 }, joined: { ...joined, headRevision: "later" } };
  const change = { head: from, joins: [join] };
  assert.deepEqual(await judge(change), { reviewRunId: reviewer.runId, rules: [], join: { from, headRevision } });
  assert.equal(await judge({ ...change, holds: true }), true);
  assert.equal(await programHolds(change), true);
  for (const bad of [
    { joins: [{ ...join, joined: { from, headRevision, apart: true } }] },
    { joins: [{ ...join, joined: { from, headRevision } }] },
    { joins: [{ ...join, joined: { ...joined, from: "other" } }] },
    { joins: [{ ...join, request: { ...request, traversalId: "earlier" } }] },
    { joins: [later, join] },
    { summaryDigest: digest("different") },
    { answer: "ask_owner", rules: ["review_objection"] },
    { ownerInput: [{ kind: "remark" }] },
    { attempts: [writer, { ...reviewer, provider: writer.provider }] },
  ]) {
    const input = { ...change, ...bad };
    assert.equal(await judge(input), null, JSON.stringify(bad));
    assert.equal(await judge({ ...input, holds: true }), false, JSON.stringify(bad));
  }
  assert.equal(await programHolds({ ...change, joins: [] }), false);
  // A later join can carry the review of a join, even with the same reviewer as before.
  const earlier = {
    writerTraversalId: "writer-pass",
    request: { ...request, traversalId: "previous", number: 1 },
    result: { variant: "joined", headRevision: from },
    joined: { from: "writer", headRevision: from },
  };
  const next = { ...join, writerTraversalId: "writer-pass", joined: { ...joined, from: "writer" } };
  const again = { ...change, attempts: [writer, { ...reviewer, runId: "first-review" }, reviewer] };
  assert.ok(await judge({ ...again, joins: [next, earlier] }));
  assert.equal(await judge({ ...again, joins: [next, { ...earlier, writerTraversalId: "old" }] }), null);
  assert.equal(
    await judge({ ...again, joins: [earlier, { ...next, joined: { ...next.joined, apart: "writer" } }] }),
    null,
  );
});

// Scheduling can allow the same provider. Every helper and earlier pass matters, even with no token counts.
test("the reviewer has one known provider distinct from every writer's", async () => {
  for (const attempts of [
    [],
    [writer],
    [reviewer],
    [writer, { ...reviewer, provider: writer.provider }],
    [writer, reviewer, { ...reviewer, provider: "third" }],
    [writer, reviewer, { ...writer, runId: "helper", provider: reviewer.provider }],
    [writer, reviewer, { ...writer, runId: "earlier-writer", provider: reviewer.provider }],
    [writer, { ...reviewer, review: false }],
  ])
    assert.equal(await judge({ attempts }), null, JSON.stringify(attempts));
});

// The mark can be older than a return, question or remark.
test("unknown marks and the owner's decisions stay pending", async () => {
  for (const rule of ["private_text", "taken_back", "sent_back", "open_question", "unknown"])
    assert.equal(await judge({ rules: ["mode_guard", rule] }), null, rule);
  for (const change of [
    { marked: false },
    { sensitive: true },
    { ownerInput: [{ kind: "remark" }] },
    { returns: [{ kind: "sent_back" }] },
    { questions: ["open"] },
  ])
    assert.equal(await judge(change), null, JSON.stringify(change));
});

// The machine requires each distinct check once, including a change to the approval rules themselves.
test("a matching independent review answers ordinary changes and check rules", async () => {
  for (const rules of [[], ["mode_guard", "stored_data"]])
    assert.deepEqual(await judge({ rules }), { reviewRunId: reviewer.runId, rules });
});

// After a failed check the same two providers often write and review again. The earlier review wrote nothing.
test("a reviewer that read an earlier pass can approve the corrected change", async () => {
  const attempts = [writer, { ...reviewer, runId: "earlier" }, { ...writer, runId: "correction" }, reviewer];
  const rules = ["changed_after_red_check"];
  const returns = [{ kind: "automatic_return" }];
  assert.deepEqual(await judge({ attempts, rules, returns }), { reviewRunId: reviewer.runId, rules });
});

// The owner can name a path while the card is open. The worker would refuse such an approval at the merge.
test("a path that became critical after the mark was made waits for the owner", async () => {
  const change = { files: ["infra/main.tf"], paths: ["infra/**"] };
  const known = { ...change, projectPaths: ["infra/main.tf"], rules: ["project_path"] };
  for (const holds of [false, true]) {
    assert.ok(!(await judge({ ...change, holds })));
    assert.ok(await judge({ ...known, holds }));
  }
});

// A withdrawn runtime says nothing about a change that its review approved before.
test("a review counts at the merge although its runtime was withdrawn, but can't approve any more", async () => {
  assert.equal(await judge({ revoked: true }), null);
  assert.equal(await judge({ revoked: true, holds: true }), true);
  assert.equal(await judge({ revoked: true, holds: true, answer: "return" }), false);
});

// The reviewer read the corrected change again, so its answer says whether the mistake is gone.
test("only a fresh yes to the corrected change answers after a review sent it back", async () => {
  const attempts = [writer, { ...reviewer, runId: "earlier" }, { ...writer, runId: "correction" }, reviewer];
  const returns = [{ kind: "review_return" }];
  assert.deepEqual(await judge({ attempts, returns }), { reviewRunId: reviewer.runId, rules: [] });
  assert.equal(await judge({ attempts, returns, holds: true }), true);
  assert.equal(await programHolds({ returns }), true);
  for (const change of [
    { answer: "ask_owner", rules: ["review_objection"] },
    { head: "b".repeat(40), rules: ["review_objection"] },
    { diff: digest("old"), rules: ["review_objection"] },
    { evidence: false, rules: ["missing_review"] },
    { stage: false },
  ]) {
    assert.equal(await programHolds({ ...change, returns }), false, JSON.stringify(change));
    assert.equal(await judge({ ...change, attempts, returns }), null, JSON.stringify(change));
  }
});

test("a review return hides neither the owner's return nor a failed check beside it", async () => {
  for (const other of ["sent_back", "automatic_return"])
    for (const returns of [
      [{ kind: other }, { kind: "review_return" }],
      [{ kind: "review_return" }, { kind: other }],
    ]) {
      assert.equal(await judge({ returns }), null, JSON.stringify(returns));
      assert.equal(await programHolds({ returns }), false, JSON.stringify(returns));
    }
});

test("a fresh yes answers a mixed history in any order, and nothing replaces it", async () => {
  const attempts = [writer, { ...reviewer, runId: "earlier" }, { ...writer, runId: "correction" }, reviewer];
  const back = { kind: "review_return" };
  for (const { other, rules } of [
    { other: { kind: "sent_back", program: "helper" }, rules: [] },
    { other: { kind: "automatic_return" }, rules: ["changed_after_red_check"] },
  ])
    for (const returns of [
      [other, back],
      [back, other],
    ]) {
      const now = { attempts, returns, rules };
      assert.deepEqual(await judge(now), { reviewRunId: reviewer.runId, rules }, JSON.stringify(returns));
      assert.equal(await programHolds(now), true);
      for (const change of [
        { answer: "ask_owner", rules: [...rules, "review_objection"] },
        { evidence: false, rules: [...rules, "missing_review"] },
      ]) {
        assert.equal(await judge({ ...now, ...change }), null, JSON.stringify(change));
        assert.equal(await programHolds({ ...now, ...change }), false, JSON.stringify(change));
      }
    }
});

// Why: a change can be published before its merge is asked about. A yes to that must not count as one to the merge.
test("neither a review nor a program answers for a plan that merges nothing", async () => {
  for (const action of ["git_push", "open_pr", "update_pr"]) {
    assert.equal(await judge({ action }), null, action);
    assert.equal(await judge({ action, holds: true }), false, action);
    assert.equal(await programHolds({ action }), false, action);
  }
});
