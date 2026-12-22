// Black-box tests of C3 (import rules) through the `boundaries` CLI. Which rule each import
// form and zone trips is proved by the C3 fixtures (fx-domain-to-domain and the rest).

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { cpSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { linkWorkspace } from "../src/index.ts";

const PACKAGE = join(import.meta.dirname, "..");
const CLI = join(PACKAGE, "src/cli.ts");
const FIXTURES = join(PACKAGE, "fixtures");

function boundaries(...args: string[]): { status: number | null; stdout: string; stderr: string } {
  const run = spawnSync(process.execPath, [CLI, ...args], { encoding: "utf8" });
  return { status: run.status, stdout: run.stdout, stderr: run.stderr };
}

/** The clean tree plus an optional fixture overlay, linked as pnpm install would. */
function withTree(overlay: string | undefined, body: (dir: string) => void): void {
  const dir = mkdtempSync(join(tmpdir(), "boundaries-c3-"));
  try {
    cpSync(join(FIXTURES, "clean"), dir, { recursive: true });
    if (overlay !== undefined) cpSync(join(FIXTURES, overlay, "tree"), dir, { recursive: true });
    linkWorkspace(dir);
    body(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

// Why: the finding line is what a developer reads in CI: the importing file, what it
// imports, and how to fix it, one line per import.
test("a C3 finding names the importing file, the imported module and the fix", () => {
  withTree("fx-domain-to-domain", (dir) => {
    const run = boundaries("check", "--only", "C3", "--root", dir);
    assert.equal(run.status, 1);
    assert.equal(
      run.stdout,
      [
        "C3 no-domain-to-domain packages/domain-beta/src/index.ts: imports packages/domain-alpha/src/index.ts. A domain never imports another domain, type-only included. Compose them in a feature",
        "boundaries failed: C3 failed",
        "",
      ].join("\n"),
    );
  });
});

// Why: a cruise that sees no modules proves nothing; it must fail the gate, never pass it.
test("C3 is unavailable when there is no source to cruise", () => {
  withTree(undefined, (dir) => {
    for (const unit of ["kernel", "domain-alpha", "testkit", "platform-db", "feature-session", "feature-pipeline"])
      for (const folder of ["src", "tests"])
        rmSync(join(dir, "packages", unit, folder), { recursive: true, force: true });
    const run = boundaries("check", "--only", "C3", "--root", dir);
    assert.equal(run.status, 1);
    assert.match(run.stdout, /^C3 unavailable: dependency-cruiser cruised 0 modules$/m);
  });
});

// Why: the workflow zone's contracts allowance is exact: `.` type-only and `./temporal` at
// run time pass, so a workflow can use declared names without reaching validators or digests.
test("a workflow may import contracts types from . and names from ./temporal", () => {
  withTree("fx-workflow-contracts-digest", (dir) => {
    writeFileSync(
      join(dir, "packages/feature-pipeline/src/workflows/index.ts"),
      [
        'import type { Shape } from "@fixture/contracts";',
        'import { activityName } from "@fixture/contracts/temporal";',
        "",
        "export const step = (shape: Shape): string => activityName + shape.id;",
        "",
      ].join("\n"),
    );
    const run = boundaries("check", "--only", "C3", "--root", dir);
    assert.equal(run.stdout, "boundaries passed: C3 passed (9 units)\n");
    assert.equal(run.status, 0);
  });
});
