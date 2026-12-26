import assert from "node:assert/strict";
import { test } from "node:test";
import { assessCandidate, type LocalCandidateState } from "../src/index.ts";

const ticket = { key: "EX-1", sourceId: "issue-1", state: "unstarted", dependsOn: [] } as const;
const after = { ...ticket, key: "EX-2", sourceId: "issue-2", dependsOn: [{ ...ticket, state: "closed" }] } as const;

// A completed try releases a successor but never makes its own ticket eligible for another automatic start.
test("only confirmed local completion releases a closed dependency", () => {
  for (const state of ["working", "unconfirmed_done", "failed", "completed"] as const) {
    const local = new Map([[ticket.sourceId, state]]);
    assert.equal(assessCandidate(ticket, local).state, state === "working" ? "working" : "ended_try");
    assert.equal(assessCandidate(after, local).state, state === "completed" ? "eligible" : "blocked");
  }
});

test("disagreement between source ID and key blocks both the ticket and its successor", () => {
  for (const active of [ticket.sourceId, ticket.key]) {
    const local = new Map<string, LocalCandidateState>([
      [ticket.key, "completed"],
      [ticket.sourceId, "completed"],
    ]);
    local.set(active, "working");
    assert.equal(assessCandidate(ticket, local).state, "blocked");
    assert.equal(assessCandidate(after, local).dependsOn[0]?.state, "unknown");
  }
});
