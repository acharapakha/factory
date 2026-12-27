import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { outOfDate } from "./apple-generate.ts";

// Why: no TypeScript job builds the apps, so a new word or a new contract would leave them behind unseen.
test("the apps for Mac and iPhone have the present words and the present contract", () => {
  assert.deepEqual(outOfDate(), [], "Run: node scripts/apple-generate.ts");
});

// Why: the macOS job costs minutes, so it starts for the fixtures that the Swift tests read, and for all of those.
test("the job for the apps starts for the fixtures that their tests read, not for others", () => {
  const read = (path: string) => readFileSync(join(import.meta.dirname, "..", path), "utf8");
  const [, selector = ""] = /job apple '([^']+)'/.exec(read(".github/workflows/ci.yml")) ?? [];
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
for (const job of ["ios-ui-tests", "ios-behavior-tests"])
  test(`the steps on the simulator time out before the job ${job}`, () => {
    const ci = readFileSync(new URL("../.github/workflows/ci.yml", import.meta.url), "utf8");
    const block = ci.split(`\n  ${job}:`)[1]?.split(/\n  \w/)[0] ?? "";
    const [limit = 0, ...steps] = [...block.matchAll(/timeout-minutes: (\d+)/g)].map(([, minutes]) => Number(minutes));
    assert.equal(steps.length, 2);
    assert.ok(steps.reduce((sum, minutes) => sum + minutes) < limit);
  });
