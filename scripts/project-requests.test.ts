import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

test("changing only the project request binding runs its launcher test", () => {
  const ci = readFileSync(new URL("../.github/workflows/ci.yml", import.meta.url), "utf8");
  const selector = /job local-stack '([^']+)'/.exec(ci)?.[1];
  assert.ok(selector && new RegExp(`^(${selector})`).test("apps/api/src/bindings/project-requests.ts"));
  const launcher = ci.split("\n  launcher-tests:")[1]?.split("\n  trace-storage:")[0] ?? "";
  assert.match(launcher, /needs\.prepare\.outputs\.local-stack == 'true'/);
  assert.match(launcher, /node --test .*deploy\/local\/test\/project-requests\.test\.ts/);
});
