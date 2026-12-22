// Black-box tests of C8 through the `boundaries` CLI. Which rule each fixture trips is
// proved by the fixture runner (cli.test.ts); fixtures cannot hold symlinks, so the
// refusal to follow one is proved here.

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { cpSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

const PACKAGE = join(import.meta.dirname, "..");
const CLI = join(PACKAGE, "src/cli.ts");

function c8(root: string): { status: number | null; stdout: string } {
  const run = spawnSync(process.execPath, [CLI, "check", "--only", "C8", "--root", root], { encoding: "utf8" });
  return { status: run.status, stdout: `${run.stdout}${run.stderr}` };
}

// Why: a binding that is a symlink can point at any code, in the repo or outside it; C8
// must report it rather than follow it or skip it.
test("C8 reports a symlinked binding and a symlinked folder in a server app without following them", () => {
  const dir = mkdtempSync(join(tmpdir(), "boundaries-c8-"));
  const outside = mkdtempSync(join(tmpdir(), "boundaries-c8-outside-"));
  try {
    cpSync(join(PACKAGE, "fixtures/clean"), dir, { recursive: true });
    writeFileSync(join(outside, "logic.ts"), "export const logic = 1;\n");
    symlinkSync(join(outside, "logic.ts"), join(dir, "apps/api/src/bindings/logic.ts"));
    symlinkSync(outside, join(dir, "apps/api/src/helpers"));
    const run = c8(dir);
    assert.equal(run.status, 1);
    assert.match(run.stdout, /^C8 app-unanalysable apps\/api\/src\/bindings\/logic\.ts: is a symlink/m);
    assert.match(run.stdout, /^C8 app-unanalysable apps\/api\/src\/helpers: is a symlink/m);
    assert.doesNotMatch(run.stdout, /helpers\/logic\.ts/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
    rmSync(outside, { recursive: true, force: true });
  }
});
