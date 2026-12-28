import assert from "node:assert/strict";
import { test } from "node:test";
import { mergeRoute } from "../src/index.ts";

const queued = { requiresMergeQueue: true };
const direct = { requiresMergeQueue: false };
const unreadable = { requiresMergeQueue: { status: "unknown", reason: "missing_permission" } } as const;

for (const [rules, route] of [
  [queued, "queue"],
  [direct, "direct"],
] as const) {
  // Why: without a choice the branch decides which route to take.
  test(`defaults to ${route} from the queue rule`, () => {
    assert.deepEqual(mergeRoute(rules), { route, fit: "fits" });
  });

  // Why: a matching choice needs no correction.
  test(`accepts an explicit ${route} on a matching branch`, () => {
    assert.deepEqual(mergeRoute(rules, route), { route, fit: "fits" });
  });

  // Why: an external merger can follow either branch policy.
  test(`accepts external when the default is ${route}`, () => {
    assert.deepEqual(mergeRoute(rules, "external"), { route: "external", fit: "fits" });
  });
}

// Why: a direct merge would bypass a required queue.
test("reports a required queue without overwriting the direct choice", () => {
  assert.deepEqual(mergeRoute(queued, "direct"), { route: "direct", fit: "queue_required" });
});

// Why: a branch without a queue cannot take a queued change.
test("reports a queue choice on a branch without one", () => {
  assert.deepEqual(mergeRoute(direct, "queue"), { route: "queue", fit: "queue_not_required" });
});

// Why: a failed read gives no default.
test("leaves the route unknown without a choice or readable rules", () => {
  assert.deepEqual(mergeRoute(unreadable), { route: "unknown", fit: "unknown" });
});

for (const route of ["direct", "queue", "external"] as const) {
  // Why: a choice records intent even when the rules cannot confirm it.
  test(`keeps ${route} without claiming it fits unknown rules`, () => {
    assert.deepEqual(mergeRoute(unreadable, route), { route, fit: "unknown" });
  });
}
