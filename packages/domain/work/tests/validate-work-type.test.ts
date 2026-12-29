// Work-type validation through the package entry: structural shape only (the stage graph refers only to
// stages it declares). Every error is reported, not just the first, so an author fixes them in one pass.

import { describe, expect, it } from "bun:test";
import type { WorkDefinition } from "@acharapakha/factory-contracts";
import { type DefinitionError, type ValidWorkType, validateWorkType } from "../src/index.ts";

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

const planned = stageEdge("planned", "plan", "build");
const fallback = stageEdge("fallback", "plan", "build");
const capped = { ...planned, cap: 1, onCap: "fallback" };
const cycle = [
  { ...fallback, cap: 1, onCap: "loop" },
  { ...fallback, edgeId: "loop", cap: 1, onCap: "fallback" },
] as const;

const routingDefects: readonly {
  why: string;
  patch: Partial<WorkDefinition>;
  errors: readonly DefinitionError[];
}[] = [
  {
    why: "duplicate edge IDs would share a counter",
    patch: { edges: [planned, planned] },
    errors: [{ error: "duplicate_edge", edgeId: "planned" }],
  },
  {
    why: "a capped edge needs a fallback",
    patch: { edges: [{ ...planned, cap: 1 }] },
    errors: [{ error: "cap_on_cap_mismatch", edgeId: "planned" }],
  },
  {
    why: "a fallback without a cap can never be taken on cap",
    patch: { edges: [{ ...planned, onCap: "fallback" }, fallback] },
    errors: [{ error: "cap_on_cap_mismatch", edgeId: "planned" }],
  },
  ...[-1, 0, 1.5, Number.MAX_SAFE_INTEGER + 1, Number.POSITIVE_INFINITY].map(
    (cap): (typeof routingDefects)[number] => ({
      why: `edge cap ${cap} is not a positive safe integer`,
      patch: { edges: [{ ...capped, cap }, fallback] },
      errors: [{ error: "cap_on_cap_mismatch", edgeId: "planned" }],
    }),
  ),
  {
    why: "a cap cannot send routing to an undeclared edge",
    patch: { edges: [capped] },
    errors: [{ error: "unknown_on_cap", edgeId: "planned", onCap: "fallback" }],
  },
  {
    why: "a cap cannot borrow an edge that leaves another stage",
    patch: { edges: [capped, { ...fallback, from: "build" }] },
    errors: [{ error: "on_cap_wrong_stage", edgeId: "planned", onCap: "fallback" }],
  },
  {
    why: "a cap cannot send an edge back to itself",
    patch: { edges: [{ ...capped, onCap: "planned" }] },
    errors: [{ error: "on_cap_cycle", edgeId: "planned" }],
  },
  {
    why: "a chain entering a multi-edge cycle has no uncapped exit",
    patch: { edges: [capped, ...cycle] },
    errors: [
      { error: "on_cap_cycle", edgeId: "planned" },
      { error: "on_cap_cycle", edgeId: "fallback" },
      { error: "on_cap_cycle", edgeId: "loop" },
    ],
  },
  {
    why: "a chain entering an already checked cycle still has no uncapped exit",
    patch: { edges: [...cycle, capped] },
    errors: [
      { error: "on_cap_cycle", edgeId: "fallback" },
      { error: "on_cap_cycle", edgeId: "loop" },
      { error: "on_cap_cycle", edgeId: "planned" },
    ],
  },
  {
    why: "an item cannot terminate with an undeclared outcome",
    patch: { edges: [{ ...planned, to: { variant: "terminate", outcomeId: "unknown" } }] },
    errors: [{ error: "unknown_terminate_outcome", edgeId: "planned", outcomeId: "unknown" }],
  },
  {
    why: "a spawn rule must admit both this edge and its target type",
    patch: {
      edges: [{ ...planned, to: { variant: "spawn", typeId: "review" } }],
      linkedAdmissionRules: [
        { variant: "route_spawn", edgeId: "planned", typeId: "incident" },
        { variant: "route_spawn", edgeId: "other", typeId: "review" },
      ],
    },
    errors: [{ error: "missing_route_spawn", edgeId: "planned", typeId: "review" }],
  },
  ...[-1, 0, 1.5, Number.MAX_SAFE_INTEGER + 1, Number.NaN].map((maxTransitions): (typeof routingDefects)[number] => ({
    why: `transition limit ${maxTransitions} is not a positive safe integer`,
    patch: { limits: { maxTransitions } },
    errors: [{ error: "invalid_max_transitions", maxTransitions }],
  })),
];

describe("validate work type", () => {
  // Why: the main path; a well-formed definition comes back with the same content, now typed as valid.
  it("a well-formed definition is valid", () => {
    const result = validateWorkType(definition);
    if (!result.ok) expect.unreachable();
    expect(result.value.definition).toStrictEqual(definition);
  });

  // Why: routing trusts what was checked; a valid form neither follows later changes to the object it was
  // made from nor accepts changes of its own, and no spread of it passes for valid.
  it("a valid definition is a frozen copy that cannot be forged", () => {
    const raw: WorkDefinition = structuredClone(definition);
    const result = validateWorkType(raw);
    if (!result.ok) expect.unreachable();
    raw.stages.length = 0;
    expect(result.value.definition.stages).toStrictEqual(definition.stages);
    expect(Reflect.set(result.value.definition, "initialStage", "ghost")).toBe(false);
    expect(Reflect.set(result.value.definition.edges, 0, undefined)).toBe(false);
    // @ts-expect-error: a spread is not a ValidWorkType, and carries no definition either.
    const forged: ValidWorkType = { ...result.value };
    if (forged.definition !== undefined) expect.unreachable();
  });

  // Why: a work type with no stage has nowhere for an item to start.
  it("a definition without stages is refused", () => {
    const result = validateWorkType({ ...definition, stages: [], edges: [] });
    // The initial stage is then undeclared too; both are reported.
    expect(result).toStrictEqual({
      ok: false,
      error: [{ error: "no_stages" }, { error: "unknown_initial_stage", stageId: "plan" }],
    });
  });

  // Why: two stages with one id make every edge to that id ambiguous.
  it("a duplicate stage id is refused", () => {
    const result = validateWorkType({
      ...definition,
      stages: [{ stageId: "plan" }, { stageId: "build" }, { stageId: "plan" }],
    });
    expect(result).toStrictEqual({ ok: false, error: [{ error: "duplicate_stage", stageId: "plan" }] });
  });

  // Why: an item would be admitted into a stage that does not exist.
  it("an initial stage that is not declared is refused", () => {
    const result = validateWorkType({ ...definition, initialStage: "triage" });
    expect(result).toStrictEqual({ ok: false, error: [{ error: "unknown_initial_stage", stageId: "triage" }] });
  });

  // Why: routing would offer an edge into or out of nowhere; the error names the edge and which end.
  it("an edge to or from an undeclared stage is refused, once per bad end", () => {
    const result = validateWorkType({
      ...definition,
      edges: [stageEdge("planned", "plan", "build"), stageEdge("stray", "review", "ship")],
    });
    expect(result).toStrictEqual({
      ok: false,
      error: [
        { error: "unknown_edge_stage", edgeIndex: 1, end: "from", stageId: "review" },
        { error: "unknown_edge_stage", edgeIndex: 1, end: "to", stageId: "ship" },
      ],
    });
  });

  // Why: a repeated required output would demand the same evidence twice before delivery.
  it("a duplicate required output is refused", () => {
    const result = validateWorkType({ ...definition, requiredOutputs: outputs("pull_request", "pull_request") });
    expect(result).toStrictEqual({
      ok: false,
      error: [{ error: "duplicate_required_output", output: "pull_request" }],
    });
  });

  // Why: errors accumulate; one pass reports every problem with the definition.
  it("several problems are reported together", () => {
    const result = validateWorkType({ ...definition, initialStage: "triage", requiredOutputs: outputs("a", "a") });
    expect(result).toStrictEqual({
      ok: false,
      error: [
        { error: "unknown_initial_stage", stageId: "triage" },
        { error: "duplicate_required_output", output: "a" },
      ],
    });
  });

  // Why: the valid form is a plain-data copy made without globals, so it behaves the same inside a
  // workflow; a value that is not plain JSON data cannot be copied faithfully and fails by its path.
  it("a definition holding non-JSON data fails by its path", () => {
    const raw: WorkDefinition = structuredClone(definition);
    Reflect.set(raw, "version", new Date(0));
    expect(() => validateWorkType(raw)).toThrow(/definition\/version is not plain JSON data/);
  });

  for (const { why, patch, errors } of routingDefects) {
    it(why, () => {
      expect(validateWorkType({ ...definition, ...patch })).toStrictEqual({ ok: false, error: errors });
    });
  }
});
