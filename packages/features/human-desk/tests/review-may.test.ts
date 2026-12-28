import assert from "node:assert/strict";
import { test } from "node:test";
import { digest } from "@acharapakha/factory-contracts/digest";
import type { Reads } from "@acharapakha/factory-platform-db";
import { reviewMay } from "../src/api/index.ts";

const writer = { runId: "writer", stageId: "implement", provider: "first" };
const reviewer = { runId: "reader", stageId: "review", provider: "second" };
const headRevision = "a".repeat(40);
const diffDigest = digest("change");

function judge({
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
  attempts?: { runId: string; stageId: string | null; provider: string }[];
  ownerInput?: object[];
  returns?: object[];
  questions?: string[];
} = {}) {
  const review = answer && { answer, headRevision: head, diffDigest: diff };
  const mark = { hits: rules.map((rule) => ({ rule, reason: "Look here.", subjects: ["a"], subjectCount: 1 })) };
  const read = {
    item: async () => ({
      route: [...(stage ? [{ stageId: "review", traversalId: "visit" }] : []), { stageId: "ship" }],
    }),
    review: async () => ({ runId: reviewer.runId, phase, traversalId, answer: review }),
    itemAttemptUsage: async () => attempts,
    shipRecords: async () => (marked ? [{ mark, facts: { ownerInput: [], projectPaths: [] } }] : []),
    ownerInput: async () => ownerInput,
    openQuestions: async () => questions,
    returns: async () => returns,
  } as unknown as Reads;
  const stored = {
    waiter: { kind: "item", itemId: "item" },
    state: { scope: { kind: "gate", approvalId: "gate", steps: [{ artifactRevision: headRevision }] } },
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
  } as unknown as Parameters<typeof reviewMay>[1];
  return reviewMay(read, stored);
}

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

// Scheduling can allow the same provider. Every helper and earlier pass matters, even with no token counts.
test("the reviewer has one known provider distinct from every writer's", async () => {
  for (const attempts of [
    [],
    [writer],
    [reviewer],
    [writer, { ...reviewer, provider: writer.provider }],
    [writer, reviewer, { ...reviewer, provider: "third" }],
    [writer, reviewer, { ...writer, runId: "helper", provider: reviewer.provider }],
    [writer, reviewer, { ...reviewer, runId: "prior", stageId: null }],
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
