import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { join, resolve } from "node:path";
import { test } from "node:test";

const CONTRACTS = resolve(import.meta.dirname, "..");
const TICKET = resolve(CONTRACTS, "../packs/pack-ticket");

// Package-scoped tests use the same authoring gate as pack contributors.
test("the shipped ticket pack passes check-pack", () => {
  const result = spawnSync(process.execPath, [join(CONTRACTS, "scripts/cli.ts"), "check-pack", TICKET], {
    encoding: "utf8",
  });
  assert.equal(result.status, 0, result.stderr || result.stdout);
  assert.match(result.stdout, /^packs ok \(authoring, 4 files,/);
});
