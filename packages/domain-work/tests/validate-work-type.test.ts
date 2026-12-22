// Work-type validation through the package entry: structural shape only (the stage graph refers only to
// stages it declares). Every error is reported, not just the first, so an author fixes them in one pass.

import assert from "node:assert/strict";
import { test } from "node:test";
import { validateWorkType, type WorkTypeDefinition } from "../src/index.ts";

const definition: WorkTypeDefinition = {
  typeId: "feature",
  version: 1,
  initialStage: "plan",
  stages: [{ id: "plan" }, { id: "build" }],
  edges: [
    { from: "plan", to: "build" },
    { from: "build", to: "plan" },
  ],
  requiredOutputs: ["pull_request", "test_report"],
};

// Why: the main path; a well-formed definition comes back unchanged, now typed as valid.
test("a well-formed definition is valid", () => {
  assert.deepEqual(validateWorkType(definition), { ok: true, value: definition });
});

// Why: a work type with no stage has nowhere for an item to start.
test("a definition without stages is refused", () => {
  const result = validateWorkType({ ...definition, stages: [], edges: [] });
  // The initial stage is then undeclared too; both are reported.
  assert.deepEqual(result, {
    ok: false,
    error: [{ error: "no_stages" }, { error: "unknown_initial_stage", stageId: "plan" }],
  });
});

// Why: two stages with one id make every edge to that id ambiguous.
test("a duplicate stage id is refused", () => {
  const result = validateWorkType({ ...definition, stages: [{ id: "plan" }, { id: "build" }, { id: "plan" }] });
  assert.deepEqual(result, { ok: false, error: [{ error: "duplicate_stage", stageId: "plan" }] });
});

// Why: an item would be admitted into a stage that does not exist.
test("an initial stage that is not declared is refused", () => {
  const result = validateWorkType({ ...definition, initialStage: "triage" });
  assert.deepEqual(result, { ok: false, error: [{ error: "unknown_initial_stage", stageId: "triage" }] });
});

// Why: routing would offer an edge into or out of nowhere; the error names the edge and which end.
test("an edge to or from an undeclared stage is refused, once per bad end", () => {
  const result = validateWorkType({
    ...definition,
    edges: [
      { from: "plan", to: "build" },
      { from: "review", to: "ship" },
    ],
  });
  assert.deepEqual(result, {
    ok: false,
    error: [
      { error: "unknown_edge_stage", edgeIndex: 1, end: "from", stageId: "review" },
      { error: "unknown_edge_stage", edgeIndex: 1, end: "to", stageId: "ship" },
    ],
  });
});

// Why: a repeated required output would demand the same evidence twice before delivery.
test("a duplicate required output is refused", () => {
  const result = validateWorkType({ ...definition, requiredOutputs: ["pull_request", "pull_request"] });
  assert.deepEqual(result, { ok: false, error: [{ error: "duplicate_required_output", output: "pull_request" }] });
});

// Why: errors accumulate; one pass reports every problem with the definition.
test("several problems are reported together", () => {
  const result = validateWorkType({ ...definition, initialStage: "triage", requiredOutputs: ["a", "a"] });
  assert.deepEqual(result, {
    ok: false,
    error: [
      { error: "unknown_initial_stage", stageId: "triage" },
      { error: "duplicate_required_output", output: "a" },
    ],
  });
});
