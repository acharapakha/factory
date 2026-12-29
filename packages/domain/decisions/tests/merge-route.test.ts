import { describe, expect, it } from "bun:test";
import { mergeRoute } from "../src/index.ts";

const queued = { requiresMergeQueue: true };
const direct = { requiresMergeQueue: false };
const unreadable = { requiresMergeQueue: { status: "unknown", reason: "missing_permission" } } as const;

describe("merge route", () => {
  for (const [rules, route] of [
    [queued, "queue"],
    [direct, "direct"],
  ] as const) {
    // Why: without a choice the branch decides which route to take.
    it(`defaults to ${route} from the queue rule`, () => {
      expect(mergeRoute(rules)).toStrictEqual({ route, fit: "fits" });
    });

    // Why: a matching choice needs no correction.
    it(`accepts an explicit ${route} on a matching branch`, () => {
      expect(mergeRoute(rules, route)).toStrictEqual({ route, fit: "fits" });
    });

    // Why: an external merger can follow either branch policy.
    it(`accepts external when the default is ${route}`, () => {
      expect(mergeRoute(rules, "external")).toStrictEqual({ route: "external", fit: "fits" });
    });
  }

  // Why: a direct merge would bypass a required queue.
  it("reports a required queue without overwriting the direct choice", () => {
    expect(mergeRoute(queued, "direct")).toStrictEqual({ route: "direct", fit: "queue_required" });
  });

  // Why: a branch without a queue cannot take a queued change.
  it("reports a queue choice on a branch without one", () => {
    expect(mergeRoute(direct, "queue")).toStrictEqual({ route: "queue", fit: "queue_not_required" });
  });

  // Why: a failed read gives no default.
  it("leaves the route unknown without a choice or readable rules", () => {
    expect(mergeRoute(unreadable)).toStrictEqual({ route: "unknown", fit: "unknown" });
  });

  for (const route of ["direct", "queue", "external"] as const) {
    // Why: a choice records intent even when the rules cannot confirm it.
    it(`keeps ${route} without claiming it fits unknown rules`, () => {
      expect(mergeRoute(unreadable, route)).toStrictEqual({ route, fit: "unknown" });
    });
  }
});
