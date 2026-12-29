import assert from "node:assert/strict";
import { test } from "node:test";
import { assessCandidate, type LocalCandidateState, selectLabeledWorkType } from "../src/index.ts";

import { readPack } from "./pack.ts";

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

test("exact kind labels can choose read-only work or keep every required stage", () => {
  const plain = readPack("pack-ticket/work-types/ticket-first.yaml");
  const reviewed = readPack("pack-ticket/work-types/ticket-with-review.yaml");
  const research = readPack("pack-ticket/work-types/research.yaml");
  const reading = { ...research, definition: { ...research.definition, typeId: "reading" } };
  const kinds = [plain, reviewed, reading];
  const plainId = plain.definition.typeId;
  const reviewedId = reviewed.definition.typeId;
  assert.deepEqual(selectLabeledWorkType(["reading", "reading"], reviewed, kinds), { ok: true, value: reading });
  assert.deepEqual(selectLabeledWorkType([reviewedId], plain, kinds), { ok: true, value: reviewed });
  assert.deepEqual(selectLabeledWorkType([plainId], reviewed, kinds), { ok: false, error: "work_type_not_allowed" });
  assert.deepEqual(selectLabeledWorkType(["reading", reviewedId], plain, kinds), {
    ok: false,
    error: "conflicting_work_types",
  });
  for (const labels of [undefined, [], ["Reading", " reading", "unknown"]]) {
    assert.deepEqual(selectLabeledWorkType(labels, plain, kinds), { ok: true, value: undefined });
  }
});
