import assert from "node:assert/strict";
import { test } from "node:test";
import { jobLines } from "../src/api/jobs.ts";

const job = (jobId: string, event: string, more: object = {}) => ({
  source: "base",
  workflowPath: ".github/workflows/after.yml",
  jobId,
  event,
  runsOn: ["self-hosted"],
  ...more,
});
const step = (...triggeredJobs: object[]) => ({ live: { triggers_executor: { status: "known", triggeredJobs } } });
const lines = (...steps: object[]) => jobLines(steps, JSON.stringify);

// Why: a job that follows another run starts at every step. Listed each time, a long list left nothing to approve.
test("a job that several steps start is listed once, under all of them", () => {
  const after = Array.from({ length: 180 }, (_, n) => job(`j${n}`, "workflow_run"));
  const all = lines(
    step(job("ci", "push"), ...after),
    step(...after),
    step(job("release", "push", { runsOn: [], unresolved: "dynamic_runs_on" }), ...after),
  );
  assert.equal(all.length, 180 + 5);
  assert.deepEqual(
    all.filter((line) => !/ job "j\d+"/.test(line)),
    [
      "  The push:",
      '    ".github/workflows/after.yml" job "ci", runner "self-hosted" (on push; from the workflow files the repository has now)',
      "  The push, the pull request and the merge:",
      "  The merge:",
      '    ".github/workflows/after.yml" job "release", runner unknown, because a job names its runner only when it runs (on push; from the workflow files the repository has now)',
    ],
  );
});
