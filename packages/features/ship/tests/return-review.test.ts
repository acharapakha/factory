import { describe, expect, it } from "bun:test";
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
  const unexpected = async () => expect.unreachable("unexpected call");
  return shipActivities(new Store(), { liveFacts: unexpected }, undefined, {
    prior: async () => null,
    prepare: unexpected,
    decline: unexpected,
    ...binding,
  })["gate.returnReview.v1"];
}

describe("return review", () => {
  it("all prior answers bypass the review, scan and write", async () => {
    for (const prior of [returned, exhausted, declined]) {
      const run = gate({
        prior: async (input) => {
          expect(input).toStrictEqual(request);
          return prior;
        },
      });
      expect(await run(request)).toStrictEqual(prior);
    }
    await expect(gate({})({ ...request, ...change })).rejects.toMatchObject({ code: "invalid_request" });
  });

  it("only quoted findings reach the binding and the first stored answer wins", async () => {
    for (const result of [returned, exhausted, declined]) {
      const run = gate({
        prepare: async () => ({
          ...change,
          answer,
          async record(text) {
            expect(JSON.parse(text)).toStrictEqual({
              summary: answer.summary,
              reasons: answer.reasons,
              omittedReasons: 0,
            });
            return result;
          },
        }),
      });
      expect(await run(request)).toStrictEqual(result);
    }
  });

  it("missing, stale, approved and owner-only reviews close the request before returning", async () => {
    for (const review of [
      null,
      { ...answer, headRevision: "b".repeat(40) },
      { ...answer, diffDigest: digest("other") },
      { ...answer, answer: "approve", reasons: [] },
      { ...answer, reasons: [{ ...answer.reasons[0], code: "hard_to_undo" }] },
    ]) {
      let saved: ReviewReturn | null = null;
      const run = gate({
        prior: async () => saved,
        prepare: async () => review && { ...change, answer: review, record: async () => expect.unreachable() },
        decline: async () => {
          saved = declined;
          return saved;
        },
      });
      expect(await run(request)).toStrictEqual(declined);
      expect<unknown>(saved).toStrictEqual(declined);
    }
  });

  it("a withheld finding closes the request and a temporary failure leaves it open", async () => {
    const run = gate({
      prepare: async () => ({ ...change, answer, record: async () => null }),
      decline: async () => returned,
    });
    expect(await run(request)).toStrictEqual(returned);
    const retry = gate({
      prepare: async () => ({
        ...change,
        answer,
        record: async () => {
          throw new Error("offline");
        },
      }),
    });
    await expect(retry(request)).rejects.toThrow(/offline/);
  });
});
