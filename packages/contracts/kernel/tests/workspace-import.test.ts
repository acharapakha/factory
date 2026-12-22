import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const packageDir = resolve(dirname(fileURLToPath(import.meta.url)), "../..");

// Why: other workspace packages consume kernel as TypeScript source through a pnpm
// symlink (node_modules/@acharapakha/factory-contracts -> packages/contracts). If Node does
// not strip types there, every consumer breaks at runtime and kernel needs a dist build.
test("a consumer imports kernel's .ts source through a workspace symlink and runs it", () => {
  const consumer = mkdtempSync(join(tmpdir(), "kernel-consumer-"));
  try {
    const link = join(consumer, "node_modules", "@acharapakha", "factory-contracts");
    mkdirSync(dirname(link), { recursive: true });
    symlinkSync(packageDir, link, "dir");
    writeFileSync(join(consumer, "package.json"), JSON.stringify({ type: "module" }));
    writeFileSync(
      join(consumer, "main.ts"),
      [
        'import { err, ok, type Result } from "@acharapakha/factory-contracts/kernel";',
        'const results: readonly Result<number, string>[] = [ok(1), err("nope")];',
        "console.log(JSON.stringify(results));",
      ].join("\n"),
    );

    const run = spawnSync(process.execPath, ["main.ts"], { cwd: consumer, encoding: "utf8" });

    assert.equal(run.stderr, "");
    assert.equal(run.status, 0);
    assert.deepEqual(JSON.parse(run.stdout), [
      { ok: true, value: 1 },
      { ok: false, error: "nope" },
    ]);
  } finally {
    rmSync(consumer, { recursive: true, force: true });
  }
});
