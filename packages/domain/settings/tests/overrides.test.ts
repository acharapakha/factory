import { describe, expect, it } from "bun:test";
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

describe("overrides", () => {
  // Why: valid loop-cap and max-transition overrides compose into a frozen WorkTypePackEntry while preserving outputs, checkpoints, predicates and effect ceilings.
  it("composes valid loop cap and transition limit overrides without mutating the pack entry", () => {
    const checked = validatePackOverrides(SAMPLE_WORK_TYPE, CORE_PACK, {
      [CAPS]: { "ticket.val_fix": 5 },
      "limits.max_transitions": 6,
      "session.tools": ["pipeline_read"],
    });
    if (!checked.ok) expect.unreachable();
    const applied = applyWorkTypeOverrides(SAMPLE_WORK_TYPE, checked.value);
    if (!applied.ok) expect.unreachable();
    expect(Object.isFrozen(applied.value)).toBe(true);
    if (applied.value.definition.limits.maxTransitions !== 6) expect.unreachable();
    if (applied.value.definition.edges.find((e) => e.edgeId === "val_fix")?.cap !== 5) expect.unreachable();
    if (SAMPLE_WORK_TYPE.definition.edges.find((e) => e.edgeId === "val_fix")?.cap !== 3) expect.unreachable();
    for (const k of [
      "requiredOutputs",
      "humanCheckpoints",
      "completionPredicates",
      "permittedEffectClasses",
    ] as const) {
      expect(applied.value.definition[k]).toStrictEqual(SAMPLE_WORK_TYPE.definition[k]);
    }
    if (applyWorkTypeOverrides({ ...SAMPLE_WORK_TYPE, description: "other" }, checked.value).ok !== false)
      expect.unreachable();
  });

  // Why: unknown or uncapped edge overrides, non-positive caps, unreachable transition limits, tool permission violations and incomplete role bindings must be rejected with conflict paths.
  it("validatePackOverrides rejects unknown or uncapped edges, low max_transitions, disallowed tools and empty required bindings", () => {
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
    const noFloor = { ...COMMON_DEFAULTS, hardDenyFloor: COMMON_DEFAULTS.hardDenyFloor.slice(1) };
    const { knownWorkTypeIds: _, ...unlisted } = CORE_PACK;
    const packs: readonly [string, CorePack, ProjectOverrides, string][] = [
      ["floor entry missing", { ...CORE_PACK, common: noFloor }, {}, "/corePack/common/hardDenyFloor"],
      [
        "no list of work types",
        unlisted as CorePack,
        { [CAPS]: { "tikcet.val_fix": 2 } },
        "/corePack/knownWorkTypeIds",
      ],
    ];
    for (const [name, core, overrides, expectedPath] of [
      ...packs,
      ...cases.map(([name, ov, path]) => [name, CORE_PACK, ov, path] as const),
    ]) {
      const res = validatePackOverrides(SAMPLE_WORK_TYPE, core, overrides);
      expect(res.ok, name).toBe(false);
      if (!res.ok) if (!res.error.some((c) => c.path.startsWith(expectedPath))) expect.unreachable(name);
    }
  });

  // Why: a project override is laid over the bindings its pack entry already ships; judging it alone would refuse an override that leaves the pack's own roles bound.
  it("validatePackOverrides checks project bindings together with the pack entry's own", () => {
    const profile = (modelClass: "coding" | "review") => ({
      provider: "claude" as const,
      model: "m",
      effort: "high",
      modelClass,
    });
    const entry = {
      ...SAMPLE_WORK_TYPE,
      settingsDefaults: { "project.bindings.{role}": { validator: { chain: ["r"] } } },
    };
    const res = validatePackOverrides(entry, CORE_PACK, {
      "user.model_profiles.{id}": { c: profile("coding"), r: profile("review") },
      "project.bindings.{role}": { lead: { chain: ["c"] } },
    });
    if (res.ok !== true) expect.unreachable();
  });

  // Why: a tool whose effect the floor denies must be refused even when the role, stage and work type all permit that effect.
  it("validatePackOverrides refuses a tool whose effect the floor denies", () => {
    const stage = SAMPLE_WORK_TYPE.stageBindings[0];
    if (!stage) expect.unreachable();
    const entry = {
      ...SAMPLE_WORK_TYPE,
      stageBindings: SAMPLE_WORK_TYPE.stageBindings.map((s) => ({ ...stage, stageId: s.stageId })),
    };
    const check = (hardDenyFloor: string[]) =>
      validatePackOverrides(
        entry,
        { ...CORE_PACK, common: { ...COMMON_DEFAULTS, hardDenyFloor } },
        {
          "session.tools": ["propose_git_push"],
        },
      );
    const paths = (r: ReturnType<typeof check>) =>
      (r.ok ? [] : r.error.map((c) => c.path)).filter((x) => x.startsWith("/session.tools"));
    expect(paths(check(COMMON_DEFAULTS.hardDenyFloor))).toStrictEqual([]);
    if (paths(check([...COMMON_DEFAULTS.hardDenyFloor, "effect:git_push"])).length !== 3) expect.unreachable();
  });
});
