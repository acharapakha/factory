import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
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
  const [, selector = ""] = /job mac '([^']+)'/.exec(read(".github/workflows/ci.yml")) ?? [];
  const starts = (path: string) => new RegExp(`^(${selector})`).test(path);
  const folder = "apps/apple/FactoryKit/Tests/FactoryAPITests";
  const tests = readdirSync(join(import.meta.dirname, "..", folder))
    .map((name) => read(`${folder}/${name}`))
    .join("\n");
  const used = new Set([...tests.matchAll(/"([a-z-]+\/[A-Z]\w+)[/"]/g)].map(([, schema]) => schema));
  assert.ok(used.size > 5);
  const fixture = (schema: string | undefined) => `packages/contracts/fixtures/valid/${schema}/basic.json`;
  for (const schema of used) assert.ok(starts(fixture(schema)), schema);
  for (const schema of ["bootstrap/VersionsResponse", "messaging/Message", "work/SteerWork"])
    assert.ok(used.has(schema) || !starts(fixture(schema)), schema);
});

// A stalled simulator needs its own limit so the job can still report which check began last.
for (const job of ["ui-tests", "behavior-tests"])
  test(`the steps on the simulator time out before the job ${job}`, () => {
    const ios = readFileSync(new URL("../.github/workflows/ios.yml", import.meta.url), "utf8");
    const block = ios.split(`\n  ${job}:`)[1]?.split(/\n {2}\w/)[0] ?? "";
    const [limit = 0, ...steps] = [...block.matchAll(/timeout-minutes: (\d+)/g)].map(([, minutes]) => Number(minutes));
    assert.equal(steps.length, 2);
    assert.ok(steps.reduce((sum, minutes) => sum + minutes) < limit);
  });
