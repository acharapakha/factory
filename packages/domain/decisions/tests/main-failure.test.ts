import assert from "node:assert/strict";
import { test } from "node:test";
import { classifyMainFailure } from "../src/index.ts";

const failed = { appId: 1, workflowId: 2, runId: 4, attempt: 1, jobId: 10, name: "release", conclusion: "failure" };
const passed = { ...failed, runId: 3, jobId: 9, conclusion: "success" };

test("one failure after a pass could be chance, even if seen twice", () => {
  assert.equal(classifyMainFailure([failed, failed], [passed]), "maybe_chance");
});

test("missing or unrelated evidence cannot explain the merge", () => {
  assert.equal(classifyMainFailure([failed], []), "unknown");
  assert.equal(classifyMainFailure([failed], [{ ...passed, name: "build" }]), "unknown");
  assert.equal(classifyMainFailure([failed], [{ ...passed, runId: failed.runId }]), "unknown");
});

// A job that runs only on the target branch can break even though the pull request passed.
test("two failed attempts implicate the first merge and the next merge inherits the failure", () => {
  const again = { ...failed, attempt: 2, jobId: 11 };
  const next = { ...failed, runId: 5, jobId: 12 };
  assert.equal(classifyMainFailure([again, failed], [passed]), "caused_here");
  assert.equal(classifyMainFailure([next], [again]), "broken_before");
});
