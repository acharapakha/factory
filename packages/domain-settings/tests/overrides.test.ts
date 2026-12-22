import assert from "node:assert/strict";
import { test } from "node:test";
import type { ToolCatalogueEntry } from "@acharapakha/factory-contracts";
import { applyWorkTypeOverrides, type CorePack, type ProjectOverrides, validatePackOverrides } from "../src/index.ts";
import { COMMON_DEFAULTS, CORE_ROLES, PRESETS, SAMPLE_WORK_TYPE } from "./fixtures.ts";

const TOOLS: readonly ToolCatalogueEntry[] = [
  {
    name: "pipeline_read",
    version: "1.0.0",
    inputSchemaId: "urn:factory:tools:PipelineReadInput:1",
    outputSchemaId: "urn:factory:tools:PipelineReadOutput:1",
    owner: "pipeline",
    requiredScope: "pipeline.read",
    actors: ["run"],
    audience: "run",
    idempotency: ["R"],
    labels: ["D"],
    reach: ["local"],
    effects: [],
    failures: ["invalid_request"],
    outageSafe: false,
  },
  {
    name: "propose_git_push",
    version: "1.0.0",
    inputSchemaId: "urn:factory:tools:ProposeGitPushInput:1",
    outputSchemaId: "urn:factory:tools:ProposeGitPushOutput:1",
    owner: "broker",
    requiredScope: "effect.propose",
    actors: ["run"],
    audience: "run",
    idempotency: ["O"],
    labels: ["L", "F"],
    reach: ["outside"],
    effects: ["git_push"],
    failures: ["invalid_request"],
    outageSafe: false,
  },
  {
    name: "lease_force_release",
    version: "1.0.0",
    inputSchemaId: "urn:factory:tools:LeaseReleaseInput:1",
    outputSchemaId: "urn:factory:tools:LeasePage:1",
    owner: "leases",
    requiredScope: "lease.force_release",
    actors: ["human"],
    audience: "human",
    idempotency: ["C"],
    labels: ["D"],
    reach: ["project_active"],
    effects: [],
    failures: ["invalid_request"],
    outageSafe: false,
  },
];

const CORE_PACK: CorePack = {
  common: COMMON_DEFAULTS,
  roles: CORE_ROLES,
  presets: PRESETS,
  tools: TOOLS,
  knownWorkTypeIds: ["ticket"],
};

// Why: valid loop-cap and max-transition overrides compose into a frozen WorkTypePackEntry while preserving outputs, checkpoints, predicates and effect ceilings.
test("composes valid loop cap and transition limit overrides without mutating the pack entry", () => {
  const checked = validatePackOverrides(SAMPLE_WORK_TYPE, CORE_PACK, {
    "work_type.{id}.loop_caps.{edge}": { "ticket.val_fix": 5 },
    "limits.max_transitions": 6,
    "session.tools": ["pipeline_read"],
  });
  assert.ok(checked.ok, JSON.stringify(!checked.ok ? checked.error : null));

  const applied = applyWorkTypeOverrides(SAMPLE_WORK_TYPE, checked.value);
  assert.ok(applied.ok);
  assert.equal(Object.isFrozen(applied.value), true);
  assert.equal(applied.value.definition.limits.maxTransitions, 6);
  assert.equal(applied.value.definition.edges.find((e) => e.edgeId === "val_fix")?.cap, 5);
  assert.equal(SAMPLE_WORK_TYPE.definition.edges.find((e) => e.edgeId === "val_fix")?.cap, 3);
  assert.deepEqual(applied.value.definition.requiredOutputs, SAMPLE_WORK_TYPE.definition.requiredOutputs);
  assert.deepEqual(applied.value.definition.humanCheckpoints, SAMPLE_WORK_TYPE.definition.humanCheckpoints);
  assert.deepEqual(applied.value.definition.completionPredicates, SAMPLE_WORK_TYPE.definition.completionPredicates);
  assert.deepEqual(applied.value.definition.permittedEffectClasses, SAMPLE_WORK_TYPE.definition.permittedEffectClasses);

  // Applying a token validated for one work-type entry onto a modified entry fails closed.
  const altered = { ...SAMPLE_WORK_TYPE, description: "different entry" };
  assert.equal(applyWorkTypeOverrides(altered, checked.value).ok, false);
});

// Why: unknown or uncapped edge overrides, non-positive caps, unreachable transition limits, tool permission violations and incomplete role bindings must be rejected with conflict paths.
test("validatePackOverrides rejects unknown or uncapped edges, low max_transitions, disallowed tools and empty required bindings", () => {
  const cases: readonly [string, ProjectOverrides, string][] = [
    [
      "unknown edge cap is never silently dropped",
      { "work_type.{id}.loop_caps.{edge}": { "ticket.no_such_edge": 2 } },
      "/work_type.{id}.loop_caps.{edge}/ticket.no_such_edge",
    ],
    [
      "capping an uncapped edge without onCap",
      { "work_type.{id}.loop_caps.{edge}": { "ticket.impl_done": 2 } },
      "/work_type.{id}.loop_caps.{edge}/ticket.impl_done",
    ],
    [
      "unknown work type id in loop caps",
      { "work_type.{id}.loop_caps.{edge}": { "other.val_fix": 2 } },
      "/work_type.{id}.loop_caps.{edge}/other.val_fix",
    ],
    [
      "zero loop cap",
      { "work_type.{id}.loop_caps.{edge}": { "ticket.val_fix": 0 } },
      "/work_type.{id}.loop_caps.{edge}",
    ],
    [
      "max_transitions below shortest successful path of 2 transitions",
      { "limits.max_transitions": 1 },
      "/definition/limits",
    ],
    [
      "session.tools grants effectful propose tool across read-only validate stage",
      { "session.tools": ["propose_git_push"] },
      "/session.tools",
    ],
    [
      "session.tools grants human-only denied floor tool",
      { "session.tools": ["lease_force_release"] },
      "/session.tools",
    ],
    [
      "project bindings missing required validator role",
      {
        "user.model_profiles.{id}": {
          "p-lead": { provider: "claude", model: "c1", effort: "high", modelClass: "coding" },
        },
        "project.bindings.{role}": { lead: { chain: ["p-lead"] } },
      },
      "/project.bindings.{role}",
    ],
  ];

  for (const [name, overrides, expectedPath] of cases) {
    const res = validatePackOverrides(SAMPLE_WORK_TYPE, CORE_PACK, overrides);
    assert.equal(res.ok, false, name);
    if (!res.ok) {
      assert.ok(
        res.error.some((c) => c.path.startsWith(expectedPath)),
        `${name}: ${JSON.stringify(res.error)}`,
      );
    }
  }
});
