import assert from "node:assert/strict";
import { test } from "node:test";
import type { ToolCatalogueEntry } from "@acharapakha/factory-contracts";
import { applyWorkTypeOverrides, type CorePack, type ProjectOverrides, validatePackOverrides } from "../src/index.ts";
import { COMMON_DEFAULTS, CORE_ROLES, PRESETS, SAMPLE_WORK_TYPE } from "./fixtures.ts";

const TOOLS: readonly ToolCatalogueEntry[] = (
  [
    [
      "pipeline_read",
      "PipelineReadInput",
      "PipelineReadOutput",
      "pipeline",
      "pipeline.read",
      "run",
      ["R"],
      ["D"],
      ["local"],
      [],
    ],
    [
      "propose_git_push",
      "ProposeGitPushInput",
      "ProposeGitPushOutput",
      "broker",
      "effect.propose",
      "run",
      ["O"],
      ["L", "F"],
      ["outside"],
      ["git_push"],
    ],
    [
      "lease_force_release",
      "LeaseReleaseInput",
      "LeasePage",
      "leases",
      "lease.force_release",
      "human",
      ["C"],
      ["D"],
      ["project_active"],
      [],
    ],
  ] as const
).map(([name, inId, outId, owner, requiredScope, actor, idempotency, labels, reach, effects]) => ({
  name,
  version: "1.0.0",
  inputSchemaId: `urn:factory:tools:${inId}:1`,
  outputSchemaId: `urn:factory:tools:${outId}:1`,
  owner,
  requiredScope,
  actors: [actor],
  audience: actor,
  idempotency: [...idempotency],
  labels: [...labels],
  reach: [...reach],
  effects: [...effects],
  failures: ["invalid_request"],
  outageSafe: false,
}));

const CORE_PACK: CorePack = {
  common: COMMON_DEFAULTS,
  roles: CORE_ROLES,
  presets: PRESETS,
  tools: TOOLS,
  knownWorkTypeIds: ["ticket"],
};
const CAPS = "work_type.{id}.loop_caps.{edge}" as const;

// Why: valid loop-cap and max-transition overrides compose into a frozen WorkTypePackEntry while preserving outputs, checkpoints, predicates and effect ceilings.
test("composes valid loop cap and transition limit overrides without mutating the pack entry", () => {
  const checked = validatePackOverrides(SAMPLE_WORK_TYPE, CORE_PACK, {
    [CAPS]: { "ticket.val_fix": 5 },
    "limits.max_transitions": 6,
    "session.tools": ["pipeline_read"],
  });
  assert.ok(checked.ok);
  const applied = applyWorkTypeOverrides(SAMPLE_WORK_TYPE, checked.value);
  assert.ok(applied.ok);
  assert.equal(Object.isFrozen(applied.value), true);
  assert.equal(applied.value.definition.limits.maxTransitions, 6);
  assert.equal(applied.value.definition.edges.find((e) => e.edgeId === "val_fix")?.cap, 5);
  assert.equal(SAMPLE_WORK_TYPE.definition.edges.find((e) => e.edgeId === "val_fix")?.cap, 3);
  for (const k of ["requiredOutputs", "humanCheckpoints", "completionPredicates", "permittedEffectClasses"] as const) {
    assert.deepEqual(applied.value.definition[k], SAMPLE_WORK_TYPE.definition[k]);
  }
  assert.equal(applyWorkTypeOverrides({ ...SAMPLE_WORK_TYPE, description: "other" }, checked.value).ok, false);
});

// Why: unknown or uncapped edge overrides, non-positive caps, unreachable transition limits, tool permission violations and incomplete role bindings must be rejected with conflict paths.
test("validatePackOverrides rejects unknown or uncapped edges, low max_transitions, disallowed tools and empty required bindings", () => {
  const prof = { p1: { provider: "claude" as const, model: "c1", effort: "high", modelClass: "coding" as const } };
  const cases: readonly [string, ProjectOverrides, string][] = [
    ["unknown edge", { [CAPS]: { "ticket.no_such_edge": 2 } }, `/${CAPS}/ticket.no_such_edge`],
    ["uncapped edge", { [CAPS]: { "ticket.impl_done": 2 } }, `/${CAPS}/ticket.impl_done`],
    ["unknown work type", { [CAPS]: { "other.val_fix": 2 } }, `/${CAPS}/other.val_fix`],
    ["zero cap", { [CAPS]: { "ticket.val_fix": 0 } }, `/${CAPS}`],
    ["low max_transitions", { "limits.max_transitions": 1 }, "/definition/limits"],
    ["disallowed stage tool", { "session.tools": ["propose_git_push"] }, "/session.tools"],
    ["human floor tool", { "session.tools": ["lease_force_release"] }, "/session.tools"],
    [
      "missing validator role",
      { "user.model_profiles.{id}": prof, "project.bindings.{role}": { lead: { chain: ["p1"] } } },
      "/project.bindings.{role}",
    ],
  ];
  for (const [name, overrides, expectedPath] of cases) {
    const res = validatePackOverrides(SAMPLE_WORK_TYPE, CORE_PACK, overrides);
    assert.equal(res.ok, false, name);
    if (!res.ok)
      assert.ok(
        res.error.some((c) => c.path.startsWith(expectedPath)),
        name,
      );
  }
});
