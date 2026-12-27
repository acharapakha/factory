import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

test("a change to the reproduction fixture alone runs the live job", () => {
  const ci = readFileSync(new URL("../.github/workflows/ci.yml", import.meta.url), "utf8");
  const selector = /job live-path '([^']+)'/.exec(ci)?.[1];
  assert.ok(selector && new RegExp(`^(${selector})`).test("scripts/runner-reproduction.live.ts"));
});
