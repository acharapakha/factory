import { expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { join, resolve } from "node:path";

const CONTRACTS = resolve(import.meta.dirname, "..");
const TICKET = resolve(CONTRACTS, "../packs/pack-ticket");

// Package-scoped tests use the same authoring gate as pack contributors.
test("the shipped ticket pack passes check-pack", () => {
  const result = spawnSync(process.execPath, [join(CONTRACTS, "scripts/cli.ts"), "check-pack", TICKET], {
    encoding: "utf8",
  });
  expect(result.status, result.stderr || result.stdout).toBe(0);
  expect(result.stdout).toMatch(/^packs ok \(authoring, 5 files,/);
});
