import { execFileSync } from "node:child_process";
import { test } from "node:test";

// Why: compared with the wrong commit, a failure in the merge queue reads as unknown and never reaches its writer.
test("a failed job is compared with the commit before the one that was tested", () => {
  const script = `
  import assert from "node:assert/strict";
  import { mock } from "node:test";
  import * as db from "@acharapakha/factory-platform-db";
  import * as broker from "@acharapakha/factory-features/broker/activities";
  import * as ship from "@acharapakha/factory-features/ship/activities";

  const repo = { owner: "octo", name: "widget" };
  const request = { itemId: "item", operationId: "operation", dispatchAttemptId: "try" };
  let headSha = "head";
  const proof = () => ({ repo, baseBranch: "main", branch: "factory/item", headRevision: "head", baseRevision: "base",
    checks: { headSha }, publicVisibility: true, observedAt: "2026-01-01T00:00:00.000Z" });
  mock.module("@acharapakha/factory-platform-db", { exports: { ...db, readTogether: (_, work) => work({ effect: async () => ({}) }) } });
  mock.module("@acharapakha/factory-features/broker/activities", { exports: { ...broker, readFailedMerge: proof } });
  mock.module("@acharapakha/factory-features/ship/activities", { exports: { ...ship, lastJoin: async () => null } });
  const { ciReturns } = await import("./src/bindings/ci-return.ts");
  let parent = "before";
  const compared = [];
  const returns = ciReturns({
    context: { projectId: "project" },
    host: {
      firstParent: async (_, sha) => (assert.equal(sha, "group"), parent),
      readCheckEvidence: async (input) => {
        compared.push([input.headSha, input.baseSha]);
        return { kind: "unavailable", reason: "base_unknown" };
      },
    },
    repository: { place: { repo }, baseRef: "main" },
  }, async () => ({ assignmentId: "writer", headRevision: "head", baseRevision: "base" }));
  const read = async () => (await returns.prepare(request)).readLog();
  await read();
  headSha = "group";
  await read();
  assert.deepEqual(compared, [["head", "base"], ["group", "before"]]);
  parent = null;
  await assert.rejects(read(), /can't be read now/);
  `;
  execFileSync(process.execPath, ["--experimental-test-module-mocks", "--input-type=module", "--eval", script], {
    cwd: new URL("../", import.meta.url),
  });
});
