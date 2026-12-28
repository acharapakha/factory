import assert from "node:assert/strict";
import { test } from "node:test";
import type { ReviewAnswer, ReviewReturn } from "@acharapakha/factory-contracts";
import { digest } from "@acharapakha/factory-contracts/digest";
import { type ReviewReturns, shipActivities } from "../src/activities/index.ts";
import { head, Store, stage } from "./fixture.ts";

const request = { ...stage, approvalId: "approval" };
const change = { headRevision: head, diffDigest: digest("diff") };
const answer: ReviewAnswer = {
  ...change,
  schemaVersion: 1,
  answer: "ask_owner",
  summary: "Check the test.",
  reasons: [{ code: "weaker_test", text: "Restore the assertion.", paths: ["test.ts"] }],
  lookedAt: [],
};
const declined = { variant: "not_needed" } as const;
const returned = { variant: "returned", ref: "finding", number: 1 } as const;
const exhausted = { variant: "exhausted" } as const;

function gate(binding: Partial<ReviewReturns>) {
  const unexpected = async () => assert.fail("unexpected call");
  return shipActivities(
    new Store(),
    { liveFacts: unexpected, prStatus: unexpected, mergeRule: unexpected },
    undefined,
    {
      prior: async () => null,
      prepare: unexpected,
      decline: unexpected,
      ...binding,
    },
  )["gate.returnReview.v1"];
}

test("all prior answers bypass the review, scan and write", async () => {
  for (const prior of [returned, exhausted, declined]) {
    const run = gate({
      prior: async (input) => {
        assert.deepEqual(input, request);
        return prior;
      },
    });
    assert.deepEqual(await run(request), prior);
  }
  await assert.rejects(gate({})({ ...request, ...change }), { code: "invalid_request" });
});

test("only quoted findings reach the binding and the first stored answer wins", async () => {
  for (const result of [returned, exhausted, declined]) {
    const run = gate({
      prepare: async () => ({
        ...change,
        answer,
        async record(text) {
          assert.deepEqual(JSON.parse(text), { summary: answer.summary, reasons: answer.reasons, omittedReasons: 0 });
          return result;
        },
      }),
    });
    assert.deepEqual(await run(request), result);
  }
});

test("missing, stale, approved and owner-only reviews close the request before returning", async () => {
  for (const review of [
    null,
    { ...answer, headRevision: "b".repeat(40) },
    { ...answer, diffDigest: digest("other") },
    { ...answer, answer: "approve", reasons: [] },
    { ...answer, reasons: [{ ...answer.reasons[0], code: "unsure" }] },
  ]) {
    let saved: ReviewReturn | null = null;
    const run = gate({
      prior: async () => saved,
      prepare: async () => review && { ...change, answer: review, record: async () => assert.fail() },
      decline: async () => {
        saved = declined;
        return saved;
      },
    });
    assert.deepEqual(await run(request), declined);
    assert.deepEqual(saved, declined);
  }
});

test("a withheld finding closes the request and a temporary failure leaves it open", async () => {
  const run = gate({
    prepare: async () => ({ ...change, answer, record: async () => null }),
    decline: async () => returned,
  });
  assert.deepEqual(await run(request), returned);
  const retry = gate({
    prepare: async () => ({
      ...change,
      answer,
      record: async () => {
        throw new Error("offline");
      },
    }),
  });
  await assert.rejects(retry(request), /offline/);
});
