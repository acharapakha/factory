// Black-box tests of C6 through the `boundaries` CLI. Which rule each fixture trips is
// proved by the fixture runner (cli.test.ts); fixtures cannot hold symlinks, so the
// refusal to read through one is proved here.

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { cpSync, mkdtempSync, renameSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

const PACKAGE = join(import.meta.dirname, "..");
const CLI = join(PACKAGE, "src/cli.ts");
const TEMPORAL = "packages/contracts/temporal";

function c6(root: string): { status: number | null; stdout: string } {
  const run = spawnSync(process.execPath, [CLI, "check", "--only", "C6", "--root", root], { encoding: "utf8" });
  return { status: run.status, stdout: `${run.stdout}${run.stderr}` };
}

// Why: a declaration read through a symlink could come from outside the repo, where no
// review sees it; C6 must refuse it rather than trust it.
test("C6 refuses a symlinked declaration and a symlinked declarations folder", () => {
  const dir = mkdtempSync(join(tmpdir(), "boundaries-c6-"));
  const outside = mkdtempSync(join(tmpdir(), "boundaries-c6-outside-"));
  try {
    cpSync(join(PACKAGE, "fixtures/clean"), dir, { recursive: true });
    const declaration = join(dir, TEMPORAL, "activities/flow.greet.v1.yaml");
    renameSync(declaration, join(outside, "flow.greet.v1.yaml"));
    symlinkSync(join(outside, "flow.greet.v1.yaml"), declaration);
    const file = c6(dir);
    assert.equal(file.status, 1);
    assert.match(
      file.stdout,
      /^C6 contracts-unreadable packages\/contracts\/temporal\/activities\/flow\.greet\.v1\.yaml: is a symlink/m,
    );

    rmSync(join(dir, TEMPORAL), { recursive: true });
    cpSync(join(PACKAGE, "fixtures/clean", TEMPORAL), join(outside, "temporal"), { recursive: true });
    symlinkSync(join(outside, "temporal"), join(dir, TEMPORAL));
    const folder = c6(dir);
    assert.equal(folder.status, 1);
    assert.match(folder.stdout, /^C6 contracts-unreadable packages\/contracts\/temporal: is a symlink/m);
  } finally {
    rmSync(dir, { recursive: true, force: true });
    rmSync(outside, { recursive: true, force: true });
  }
});
