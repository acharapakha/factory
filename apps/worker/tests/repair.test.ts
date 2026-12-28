import { execFileSync } from "node:child_process";
import { test } from "node:test";

test("the scanned repair finding must explain this merge against its first parent", () => {
  const check = `
  import assert from "node:assert/strict";
  import {repairFailure} from "./src/bindings/check-log.ts";
  const repo = { owner: "org", name: "repo" };
  const repository = { place: { repo }, connectorInstanceId: "host", baseRef: "main" };
  const headSha = "a".repeat(40);
  const baseSha = "b".repeat(40);
  const target = { system: "host", object: "org/repo:refs/heads/main", revision: headSha };
  const failed = {
    appId: 1,
    workflowId: 2,
    runId: 3,
    attempt: 2,
    jobId: 4,
    checkRunId: 5,
    suiteId: 6,
    name: "unit",
    conclusion: "failure",
  };
  const earlier = { ...failed, attempt: 1, jobId: 7, checkRunId: 8 };
  const passed = { ...earlier, runId: 9, suiteId: 10, jobId: 11, checkRunId: 12, conclusion: "success" };
  const checks = {
    headSha,
    overall: "failed",
    entries: [{ ...failed, kind: "check_run", status: "completed" }],
  };
  let repeated = true;
  const host = {
    async firstParent(place, sha) {
      assert.deepEqual([place, sha], [repo, headSha]);
      return baseSha;
    },
    async getChecks(place, sha, branch) {
      assert.deepEqual([place, sha, branch], [repo, headSha, "main"]);
      return { ok: true, value: checks };
    },
    async readCheckEvidence(input, observe) {
      assert.deepEqual(input, { repo, headSha, baseSha, checks, preferNewFailure: true });
      observe?.(repeated ? [failed, earlier] : [failed], [passed]);
      return { kind: "available", failed, passed, extract: "scanned", stepNumber: 2 };
    },
  };
  const read = () => repairFailure({ host, repository }, target);
  assert.partialDeepStrictEqual(await read(), {
    jobId: 4,
    check: "unit",
    extract: "scanned",
    labels: { untrusted: true, sensitive: true },
  });
  repeated = false;
  assert.equal(await read(), "evidence_changed");
  host.readCheckEvidence = async () => ({ kind: "unavailable", reason: "log_withheld" });
  assert.equal(await read(), null);
 `;
  execFileSync(process.execPath, ["--input-type=module", "--eval", check], { cwd: new URL("../", import.meta.url) });
});
