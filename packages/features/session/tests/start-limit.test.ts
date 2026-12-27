import assert from "node:assert/strict";
import { test } from "node:test";
import { runnerStartLimitMs } from "../src/activities/host/index.ts";

// Why: the checks run one after the other, for each project again. A limit for one project alone would give up a report
// of passed checks although the start is still in time.
test("a runner may take as long as the checks of all its projects", () => {
  const minutes = (...given: Parameters<typeof runnerStartLimitMs>) => runnerStartLimitMs(...given) / 60_000;
  const one = { profiles: { main: {} } };
  const three = { profiles: { main: {}, review: {}, research: {} } };
  assert.equal(minutes(["a"], one), 5);
  // Without settings of their own, all projects have the same profiles.
  assert.equal(minutes(["a", "b"], three), 20);
  const projects = new Map([
    ["a", one],
    ["b", three],
  ]);
  assert.equal(minutes(["a", "b"], { projects }), 14);
});
