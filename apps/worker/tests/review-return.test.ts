import { execFileSync } from "node:child_process";
import { test } from "node:test";

// Exercise the binding up to the transaction it requests, including its second read.
// After a join storage expects the assessed commit in the finding, though the review was of the writer's own.
test("the worker withholds private review text, retries outages and checks both reads", () => {
  const script = `
  import assert from "node:assert/strict";
  import { mock } from "node:test";
  import * as db from "@acharapakha/factory-platform-db";
  import { digest, digestBytes } from "@acharapakha/factory-contracts/digest";

  const request = { projectId: "project", itemId: "item", requestId: "request", stageId: "ship", traversalId: "pass", approvalId: "approval" };
  const previous = { stageId: "review", traversalId: "before" };
  const change = { assignmentId: "writer", headRevision: "head", diffDigest: digest("diff") };
  const review = { runId: "reviewer", phase: "completed", ...previous, headRevision: "head", answer: {} };
  const clean = { ok: true, value: [] };
  const no = { variant: "not_needed" };
  const yes = { variant: "returned", ref: "finding", number: 1 };
  const shipped = { headRevision: "joined", diffDigest: digest("joined diff") };
  let bytes, run = review, pass = previous, writer = change, allowed = true;
  const joins = [];
  const read = {
    item: async () => ({ status: "running", route: [pass, request] }),
    review: async () => run,
    approval: async () => null,
    changeSummary: async (_, headRevision) => headRevision === "joined" ? shipped : null,
    shipRecords: async kind => kind === "assessment" ? [{ mayReturn: allowed }] : joins,
  };
  mock.module("@acharapakha/factory-platform-db", { exports: { ...db, readTogether: (_, work) => work(read) } });
  mock.module("@acharapakha/factory-features/human-desk/activities", { exports: {
    readReviewReturn: assert.fail,
    declineReviewReturn: assert.fail,
    recordReviewReturn: async (_, input, finding, verify) => {
      assert.equal(finding.digest, digestBytes(bytes));
      const commit = joins.length ? shipped : change;
      assert.partialDeepStrictEqual(finding, { ...commit, assignmentId: "writer", provenance: { sourceRevision: review.headRevision } });
      const id = await verify(read, input);
      if (!id) return { variant: "ineligible", reason: "stale_revision" };
      assert.equal(id, review.runId);
      return yes;
    },
  } });
  const { reviewReturns } = await import("./src/bindings/review-return.ts");
  async function check({ result = clean, during = () => {}, text = "finding" } = {}) {
    bytes = null;
    const binding = reviewReturns({
      context: { projectId: "project" },
      accountEmails: async () => ["reader@example.org"],
      scanner: { scan: async input => { assert.equal(input.toString(), text); during(); return result; } },
      files: { put: async (_, input) => { bytes = input; return { ok: true }; } },
    }, async () => writer);
    const prepared = await binding.prepare(request);
    return prepared && prepared.record(text);
  }
  async function none(options) {
    assert.deepEqual([await check(options), bytes], [null, null]);
  }
  assert.deepEqual(await check(), yes);
  assert.deepEqual(await check({ during: () => run = { ...review, runId: "replacement" } }), no);
  run = review;
  assert.deepEqual(await check({ during: () => writer = { ...change, diffDigest: digest("changed") } }), no);
  writer = change;
  await none({ text: "READER%40example.org" });
  await none({ result: { ok: true, value: [{ kind: "rule" }] } });
  for (const kind of ["input-too-large", "report-too-large", "decode-budget-exceeded", "decode-depth-exceeded", "too-many-findings"]) {
    await none({ result: { ok: false, error: { kind } } });
  }
  await assert.rejects(check({ result: { ok: false, error: { kind: "timeout" } } }), /scan failed/);
  assert.equal(bytes, null);
  for (const other of [{ phase: "running" }, { traversalId: "older" }, { headRevision: "joined" }]) {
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
  joins.push({ request: { ...request, number: 1 }, result: { variant: "joined" },
    joined: { from: "head", previousBase: "old", baseRevision: "base", headRevision: "joined", mirror: "mirror" } });
  assert.deepEqual(await check(), yes);
  Object.assign(review, shipped);
  assert.deepEqual(await check(), yes);
  await none({ text: "READER%40example.org" });
  `;
  execFileSync(process.execPath, ["--experimental-test-module-mocks", "--input-type=module", "--eval", script], {
    cwd: new URL("../", import.meta.url),
  });
});
