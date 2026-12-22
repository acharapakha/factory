// Work-type validation through the package entry: structural shape only (the stage graph refers only to
// stages it declares). Every error is reported, not just the first, so an author fixes them in one pass.

import assert from "node:assert/strict";
import { test } from "node:test";
import type { WorkDefinition } from "@acharapakha/factory-contracts";
import { type ValidWorkType, validateWorkType } from "../src/index.ts";

type Edge = WorkDefinition["edges"][number];

function stageEdge(edgeId: string, from: string, to: string): Edge {
  return { edgeId, from, onOutcome: "passed", to: { variant: "stage", stageId: to } };
}

function outputs(...ids: string[]): WorkDefinition["requiredOutputs"] {
  return ids.map((outputId) => ({ outputId, stageId: "build" }));
}

const definition: WorkDefinition = {
  schemaVersion: 1,
  typeId: "feature",
  version: "1.0.0",
  initialStage: "plan",
  stages: [{ stageId: "plan" }, { stageId: "build" }],
  edges: [
    stageEdge("planned", "plan", "build"),
    stageEdge("replan", "build", "plan"),
    { edgeId: "done", from: "build", onOutcome: "shipped", to: { variant: "terminate", outcomeId: "delivered" } },
  ],
  requiredOutputs: outputs("pull_request", "test_report"),
  humanCheckpoints: [],
  permittedEffectClasses: [],
  completionPredicates: [],
  terminationOutcomes: [{ outcomeId: "delivered", successful: true }],
  linkedAdmissionRules: [],
  limits: { maxTransitions: 10 },
  lineageRules: { maximumDepth: 3 },
};

// Why: the main path; a well-formed definition comes back with the same content, now typed as valid.
test("a well-formed definition is valid", () => {
  const result = validateWorkType(definition);
  assert.ok(result.ok);
  assert.deepEqual(result.value.definition, definition);
});

// Why: routing trusts what was checked; a valid form neither follows later changes to the object it was
// made from nor accepts changes of its own, and no spread of it passes for valid.
test("a valid definition is a frozen copy that cannot be forged", () => {
  const raw: WorkDefinition = structuredClone(definition);
  const result = validateWorkType(raw);
  assert.ok(result.ok);
  raw.stages.length = 0;
  assert.deepEqual(result.value.definition.stages, definition.stages);
  assert.equal(Reflect.set(result.value.definition, "initialStage", "ghost"), false);
  assert.equal(Reflect.set(result.value.definition.edges, 0, undefined), false);
  // @ts-expect-error: a spread is not a ValidWorkType, and carries no definition either.
  const forged: ValidWorkType = { ...result.value };
  assert.equal(forged.definition, undefined);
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
  const result = validateWorkType({
    ...definition,
    stages: [{ stageId: "plan" }, { stageId: "build" }, { stageId: "plan" }],
  });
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
    edges: [stageEdge("planned", "plan", "build"), stageEdge("stray", "review", "ship")],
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
  const result = validateWorkType({ ...definition, requiredOutputs: outputs("pull_request", "pull_request") });
  assert.deepEqual(result, { ok: false, error: [{ error: "duplicate_required_output", output: "pull_request" }] });
});

// Why: errors accumulate; one pass reports every problem with the definition.
test("several problems are reported together", () => {
  const result = validateWorkType({ ...definition, initialStage: "triage", requiredOutputs: outputs("a", "a") });
  assert.deepEqual(result, {
    ok: false,
    error: [
      { error: "unknown_initial_stage", stageId: "triage" },
      { error: "duplicate_required_output", output: "a" },
    ],
  });
});

// Why: the valid form is a plain-data copy made without globals, so it behaves the same inside a
// workflow; a value that is not plain JSON data cannot be copied faithfully and fails by its path.
test("a definition holding non-JSON data fails by its path", () => {
  const raw: WorkDefinition = structuredClone(definition);
  Reflect.set(raw.limits, "maxTransitions", new Date(0));
  assert.throws(() => validateWorkType(raw), /definition\/limits\/maxTransitions is not plain JSON data/);
});
