// Black-box tests of the `boundaries` CLI, run as CI runs it: a process, its exit code
// and its output. Which rule each fixture trips is proved by the fixture runner itself
// (first test); the rest guard the runner and the output contract.

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { cpSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

const PACKAGE = join(import.meta.dirname, "..");
const CLI = join(PACKAGE, "src/cli.ts");
const FIXTURES = join(PACKAGE, "fixtures");

function boundaries(...args: string[]): { status: number | null; stdout: string; stderr: string } {
  const run = spawnSync(process.execPath, [CLI, ...args], { encoding: "utf8" });
  return { status: run.status, stdout: run.stdout, stderr: run.stderr };
}

function withCopy(source: string, body: (dir: string) => void): void {
  const dir = mkdtempSync(join(tmpdir(), "boundaries-test-"));
  try {
    cpSync(source, dir, { recursive: true });
    body(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

// Why: the ticket's proof. The clean tree passes, and each fixture fails its own check
// alone with only its rule and fails the whole gate, so no rule is dead or over-broad.
test("every fixture fails its own check alone and the whole gate; the clean tree passes", () => {
  const run = boundaries("fixtures");
  assert.equal(run.stderr, "");
  assert.equal(run.status, 0, run.stdout);
  for (const fixture of ["fx-no-charter", "fx-kind-mismatch", "fx-runtime-dep-on-testkit"]) {
    assert.match(run.stdout, new RegExp(`^ok {3}${fixture} \\[isolated\\]`, "m"));
    assert.match(run.stdout, new RegExp(`^ok {3}${fixture} \\[combined\\]`, "m"));
  }
});

// Why: the runner is what keeps the gate honest; it must fail when a fixture stops
// tripping its rule and when a rule has no fixture at all.
test("the fixture runner fails on a rule that stopped biting and on a rule with no fixture", () => {
  withCopy(FIXTURES, (dir) => {
    cpSync(join(dir, "clean/apps/api/package.json"), join(dir, "fx-runtime-dep-on-testkit/tree/apps/api/package.json"));
    rmSync(join(dir, "fx-folder-not-unique"), { recursive: true });

    const run = boundaries("fixtures", "--dir", dir);

    assert.equal(run.status, 1);
    assert.match(run.stdout, /^FAIL fx-runtime-dep-on-testkit \[isolated\] C9 alone: passed$/m);
    assert.match(run.stdout, /^FAIL fx-runtime-dep-on-testkit \[combined\] whole gate: passed$/m);
    assert.match(run.stdout, /^FAIL coverage \[coverage\] C1 folder-not-unique has no fixture$/m);
  });
});

// Why: the finding line and the --json shape are what CI logs and later tools read.
test("check prints one line per finding and the same finding as JSON, and exits 1", () => {
  withCopy(join(FIXTURES, "clean"), (dir) => {
    cpSync(join(FIXTURES, "fx-runtime-dep-on-testkit/tree"), dir, { recursive: true });

    const text = boundaries("check", "--root", dir);
    assert.equal(text.status, 1);
    assert.match(
      text.stdout,
      /^C9 dev-only-in-runtime-deps apps\/api\/package\.json: dependencies lists @fixture\/testkit, a dev-only testkit unit\. Move it to devDependencies$/m,
    );
    assert.match(text.stdout, /^boundaries failed: C1 passed \(4 units\), C9 failed$/m);

    const json = boundaries("check", "--only", "C9", "--json", "--root", dir);
    assert.equal(json.status, 1);
    assert.deepEqual(JSON.parse(json.stdout), {
      state: "failed",
      outcomes: [
        {
          kind: "failed",
          check: "C9",
          findings: [
            {
              check: "C9",
              rule: "dev-only-in-runtime-deps",
              file: "apps/api/package.json",
              detail: "dependencies lists @fixture/testkit, a dev-only testkit unit. Move it to devDependencies",
            },
          ],
        },
      ],
    });
  });
});

// Why: a check that cannot run must fail the gate, never pass it silently.
test("a check with no workspace to read is unavailable and fails", () => {
  const empty = mkdtempSync(join(tmpdir(), "boundaries-empty-"));
  try {
    const run = boundaries("check", "--root", empty);
    assert.equal(run.status, 1);
    assert.match(run.stdout, /^C1 unavailable: no pnpm-workspace\.yaml in /m);
    assert.match(run.stdout, /^boundaries failed: C1 unavailable, C9 unavailable$/m);
  } finally {
    rmSync(empty, { recursive: true, force: true });
  }
});
