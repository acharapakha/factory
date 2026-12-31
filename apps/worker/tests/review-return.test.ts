import { describe, expect, it } from "bun:test";
import { type ReviewAnswer, type ReviewReturnRequest, validateItemId } from "@acharapakha/factory-contracts";
import { digest, digestBytes } from "@acharapakha/factory-contracts/digest";
import { reviewFinding } from "@acharapakha/factory-features/ship/activities";
import type { Reads } from "@acharapakha/factory-platform-db";
import { reviewReturns } from "../src/bindings/review-return.ts";
import type { cleanFinding } from "../src/bindings/shipping.ts";
import { ids, service } from "./fixtures.ts";
import { change, item, itemId, prior, read } from "./shipping-fixture.ts";

type Scan = Awaited<ReturnType<Parameters<typeof cleanFinding>[2]["scan"]>>;

describe("review return", () => {
  it("the worker withholds private review text, retries outages and checks both reads", async () => {
    if (!validateItemId(itemId)) return expect.unreachable();
    const request = {
      projectId: ids.projectId,
      itemId,
      requestId: "request",
      stageId: "ship",
      traversalId: "ship",
      approvalId: "approval",
    } satisfies ReviewReturnRequest;
    const previous = { stageId: "review", traversalId: "review" };
    const writer = { ...change, assignmentId: ids.assignmentId };
    const answer: ReviewAnswer = {
      schemaVersion: 1,
      headRevision: change.headRevision,
      diffDigest: change.diffDigest,
      answer: "ask_owner",
      summary: "Review",
      reasons: [{ code: "not_the_ticket", text: "The owner asked for the old name, and it is gone.", paths: [] }],
      lookedAt: [],
    };
    const review = { runId: ids.runId, phase: "completed", ...previous, headRevision: change.headRevision, answer };
    const shipped = { ...change, headRevision: "c".repeat(40), diffDigest: digest("joined diff") };
    const clean: Scan = { ok: true, value: [] };
    const yes = { variant: "returned", ref: "finding", number: 1 } as const;
    const no = { variant: "not_needed" } as const;
    let bytes: Uint8Array | null = null;
    let run: NonNullable<Awaited<ReturnType<Reads["review"]>>> = review;
    let pass = previous;
    let selected = writer;
    let allowed = true;
    let joined = false;
    let owner: Awaited<ReturnType<Reads["ownerReturn"]>> = "read";
    const db = read({
      item: async () => ({ ...item, route: [pass, request] }),
      review: async () => run,
      ownerReturn: async () => owner,
      approval: async () => null,
      changeSummary: async (_, head) => (head === shipped.headRevision ? shipped : null),
      shipRecords: async (kind) =>
        kind === "assessment"
          ? [{ mayReturn: allowed }]
          : joined
            ? [
                {
                  request: { ...request, number: 1 },
                  result: { variant: "joined" },
                  joined: {
                    from: change.headRevision,
                    previousBase: change.baseRevision,
                    baseRevision: "d".repeat(40),
                    headRevision: shipped.headRevision,
                    mirror: "mirror",
                  },
                },
              ]
            : [],
    });
    async function check({
      result = clean,
      during = () => {},
      text,
    }: {
      result?: Scan;
      during?: () => void;
      text?: string;
    } = {}) {
      bytes = null;
      const binding = reviewReturns(
        {
          context: { projectId: ids.projectId },
          service,
          accountEmails: async () => ["reader@example.org"],
          scanner: {
            scan: async (input) => {
              expect(input.toString()).toBe(
                text ?? JSON.stringify({ summary: answer.summary, reasons: answer.reasons, omittedReasons: 0 }),
              );
              during();
              return result;
            },
          },
          files: {
            put: async (projectId, input) => {
              bytes = input;
              return { ok: true, value: { projectId, digest: digestBytes(input), size: input.length } };
            },
          },
        },
        async () => selected,
        {
          readTogether: <T>(_: unknown, work: (read: Reads) => Promise<T>) => work(db),
          async recordReviewReturn(_, input, finding, verify) {
            if (!bytes) return expect.unreachable();
            const commit = joined ? shipped : change;
            expect(finding).toMatchObject({
              digest: digestBytes(bytes),
              headRevision: commit.headRevision,
              diffDigest: commit.diffDigest,
              assignmentId: ids.assignmentId,
              objections: joined ? ["not_the_ticket", "unsure"] : ["not_the_ticket"],
              provenance: { sourceRevision: change.headRevision },
            });
            const id = await verify(db, input);
            if (!id) return { variant: "ineligible", reason: "stale_revision" };
            expect(id).toBe(review.runId);
            return yes;
          },
        },
      );
      const prepared = await binding.prepare(request);
      if (!prepared) return null;
      const finding = text ?? reviewFinding(prepared.answer, prepared);
      return finding && prepared.record(finding);
    }
    async function none(options?: Parameters<typeof check>[0]) {
      expect([await check(options), bytes]).toEqual([null, null]);
    }
    // The objection says that the owner's remark was not followed, so the change goes back to the agent.
    expect(await check()).toEqual(yes);
    // An owner who asked to see this version gets it with the objection, also if they ask only now.
    owner = "look";
    await none();
    owner = "read";
    expect(
      await check({
        during: () => {
          owner = "look";
        },
      }),
    ).toEqual(no);
    owner = "read";
    expect(
      await check({
        during: () => {
          run = { ...review, runId: prior.runId };
        },
      }),
    ).toEqual(no);
    run = review;
    expect(
      await check({
        during: () => {
          selected = { ...writer, diffDigest: digest("changed") };
        },
      }),
    ).toEqual(no);
    selected = writer;
    await none({ text: "READER%40example.org" });
    await none({
      result: {
        ok: true,
        value: [{ kind: "rule", rule: "private", startLine: 1, endLine: 1, startColumn: 1, endColumn: 6 }],
      },
    });
    const limits = [
      { kind: "input-too-large", size: 5, limit: 4 },
      { kind: "report-too-large", limit: 4 },
      { kind: "decode-budget-exceeded", limit: 4 },
      { kind: "decode-depth-exceeded", limit: 4 },
      { kind: "too-many-findings", limit: 4 },
    ];
    for (const error of limits) await none({ result: { ok: false, error } });
    const timeout = { kind: "timeout", limitMs: 1 };
    await expect(check({ result: { ok: false, error: timeout } })).rejects.toThrow(/scan failed/);
    expect(bytes).toBeNull();
    for (const other of [{ phase: "running" }, { traversalId: "older" }, { headRevision: shipped.headRevision }]) {
      run = { ...review, ...other };
      await none();
    }
    run = review;
    pass = { ...previous, stageId: "build" };
    await none();
    pass = previous;
    allowed = false;
    await none();
    allowed = true;
    // The gate assesses the join, but the writer must still get both reasons about the original diff.
    joined = true;
    answer.reasons.push({ code: "unsure", text: "Does this cover the empty case?", paths: [] });
    expect(await check()).toEqual(yes);
  });
});
