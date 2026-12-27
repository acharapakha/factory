import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

// Why: a passing reference connector alone cannot tell us whether the suite catches a broken one.
test("the conformance suite rejects each defective connector", () => {
  const file = fileURLToPath(new URL("./defects.ts", import.meta.url));
  const env = { ...process.env };
  delete env.NODE_TEST_CONTEXT;
  // CI gives each job its part of the tests here. A part of this one file can be empty.
  delete env.NODE_OPTIONS;
  const result = spawnSync(process.execPath, ["--test", "--test-reporter=tap", file], { env, encoding: "utf8" });
  assert.ok(/^ok \d+ - step-up conformance: control$/m.test(result.stdout), "control binding failed");
  const rejected = Array.from(
    result.stdout.matchAll(/^not ok \d+ - step-up conformance: (.+)$/gm),
    (match) => match[1],
  );
  assert.deepEqual(rejected, [
    "per challenge",
    "late issue",
    "double proof",
    "spent loser",
    "lock probe",
    "health",
    "result",
    "bytes",
    "error",
    "readiness",
    "stdout",
    "stderr",
  ]);
  assert.equal(result.status, 1);
});
