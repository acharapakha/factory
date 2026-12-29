// Lineage depth of spawned items and the project's wait-for graph, through the package entry.

import { describe, expect, it } from "bun:test";
import { addWaitForEdge, childLineageDepth, type WaitForEdge } from "../src/index.ts";

const graph: readonly WaitForEdge[] = [
  { waiter: "item-a", waitsOn: "item-b" },
  { waiter: "item-b", waitsOn: "lease-db" },
  { waiter: "lease-db", waitsOn: "item-c" },
];

describe("lineage", () => {
  // Why: each spawn adds one level, and a spawn past the limit is refused so a chain of items cannot
  // grow without bound (limit 3: a child of a depth-3 item would be depth 4).
  it("a spawn adds one level of depth and one past the limit is refused", () => {
    expect(childLineageDepth(0, 3)).toStrictEqual({ ok: true, value: 1 });
    expect(childLineageDepth(2, 3)).toStrictEqual({ ok: true, value: 3 });
    expect(childLineageDepth(3, 3)).toStrictEqual({ ok: false, error: { rejected: "depth_exceeded", limit: 3 } });
  });

  // Why: an edge that keeps the graph acyclic is recorded, so later checks see it.
  it("a wait that closes no cycle is added", () => {
    const added = addWaitForEdge(graph, { waiter: "item-d", waitsOn: "item-a" });
    expect(added).toStrictEqual({ ok: true, value: [...graph, { waiter: "item-d", waitsOn: "item-a" }] });
  });

  // Why: a wait that would close a cycle is a deadlock; it is refused at creation with the cycle it
  // closes, so the caller can escalate with that evidence.
  it("a wait that closes a cycle is refused with wait_cycle", () => {
    expect(addWaitForEdge(graph, { waiter: "item-c", waitsOn: "item-a" })).toStrictEqual({
      ok: false,
      error: { rejected: "wait_cycle", cycle: ["item-c", "item-a", "item-b", "lease-db", "item-c"] },
    });
  });
});
