// Unit tests for the C7 worker hand-off, the one seam a fixture tree cannot reach: the
// worker is real in every fixture run, so a dropped result can only be simulated here.

import assert from "node:assert/strict";
import { test } from "node:test";
import { matchResults } from "../src/bundle.ts";
import type { BundleResult } from "../src/bundle-worker.ts";

const zones = ["packages/feature-a", "packages/feature-b"] as const;
const requested = zones.map((zone) => ({ zone, entry: `/w/${zone}/src/workflows/index.ts` }));
const result = (i: 0 | 1): BundleResult => ({
  zone: zones[i],
  entry: `/w/${zones[i]}/src/workflows/index.ts`,
  modules: [],
  others: [],
});

// Why: a zone whose result the worker dropped would otherwise pass unchecked.
test("C7 refuses worker output that misses a zone's result", () => {
  assert.throws(() => matchResults(requested, [result(0)]), /exactly one result per zone entry/);
});

// Why: a result for the wrong entry, or two for one, proves nothing about the zone asked for.
test("C7 refuses worker output that repeats or reorders results", () => {
  assert.throws(() => matchResults(requested, [result(0), result(0)]), /exactly one result per zone entry/);
  assert.throws(() => matchResults(requested, [result(1), result(0)]), /exactly one result per zone entry/);
  assert.equal(matchResults(requested, [result(0), result(1)]).length, 2);
});
