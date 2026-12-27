import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { outOfDate } from "./apple-generate.ts";

// Why: each client ships its own copy. A change to just one must fail even when the apps aren't built.
test("the terminal, board and Apple apps have the current words and the apps have the current contract", async () => {
  assert.deepEqual(await outOfDate(), [], "Run: node scripts/apple-generate.ts");
});

// Why: the macOS job costs minutes, so it starts for the fixtures that the Swift tests read, and for all of those.
test("the job for the apps starts for the fixtures that their tests read, not for others", () => {
  const read = (path: string) => readFileSync(join(import.meta.dirname, "..", path), "utf8");
  const [, selector = ""] = /job apple '([^']+)'/.exec(read(".github/workflows/ci.yml")) ?? [];
  const starts = (path: string) => new RegExp(`^(${selector})`).test(path);
  const tests = read("apps/apple/FactoryKit/Tests/FactoryAPITests/HTTPSourceTests.swift");
  const used = new Set([...tests.matchAll(/"([a-z-]+\/[A-Z]\w+)[/"]/g)].map(([, schema]) => schema));
  assert.ok(used.size > 5);
  const fixture = (schema: string | undefined) => `packages/contracts/fixtures/valid/${schema}/basic.json`;
  for (const schema of used) assert.ok(starts(fixture(schema)), schema);
  for (const schema of ["bootstrap/VersionsResponse", "messaging/Message", "work/WorkStatus"])
    assert.ok(used.has(schema) || !starts(fixture(schema)), schema);
});
