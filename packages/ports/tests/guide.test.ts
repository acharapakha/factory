// The guide's example is a connector that the check passes, from a folder outside the repository, as a user has it.

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { cpSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";

const folder = mkdtempSync(join(tmpdir(), "guide-"));
after(() => rmSync(folder, { recursive: true, force: true }));

test("the example work-source connector passes the check", () => {
  cpSync(join(import.meta.dirname, "../guide/work-source"), folder, { recursive: true });
  // Without the test runner's variable, the script's own report is plain text, as in a shell.
  const { NODE_TEST_CONTEXT: _, ...env } = process.env;
  const script = join(import.meta.dirname, "../scripts/check-connector.ts");
  const run = spawnSync(process.execPath, [script, "work-source", folder], { encoding: "utf8", env });
  assert.equal(run.status, 0, run.stdout + run.stderr);
});
