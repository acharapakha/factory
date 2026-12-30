// Pure checks over a pack and the catalogues it references. Filesystem access stays in scripts/packs.ts.
import type {
  CommonPackDefaults,
  PackManifest,
  PolicyPreset,
  RoleDefinition,
  ToolCatalogueEntry,
  WorkTypePackEntry,
} from "../generated/index.ts";
import {
  validateCommonPackDefaults,
  validatePolicyPreset,
  validateRoleDefinition,
  validateWorkTypePackEntry,
} from "../generated/validators/packs.js";
import { validateSettingsPatchForWorkType } from "../generated/validators/settings-patch.js";

export type PackValue = CommonPackDefaults | RoleDefinition | PolicyPreset | WorkTypePackEntry;
export interface PackFile {
  readonly path: string;
  readonly value: PackValue;
}

/** The schema for each relative path comes only from the manifest. */
export function declaredFiles({ contents }: PackManifest) {
  return [
    ...(contents.commonDefaults === undefined
      ? []
      : [{ path: contents.commonDefaults, validate: validateCommonPackDefaults }]),
    ...(contents.roles ?? []).map((path) => ({ path, validate: validateRoleDefinition })),
    ...(contents.policyPresets ?? []).map((path) => ({ path, validate: validatePolicyPreset })),
    ...contents.workTypes.map((path) => ({ path, validate: validateWorkTypePackEntry })),
  ];
}

export const MANDATORY_HARD_DENY_FLOOR = [
  "agent_config_write",
  "agent_policy_modify",
  "agent_hook_modify",
  "agent_evaluator_modify",
  "poc_merge_to_protected",
  "unamended_contract_test_edit",
  "tool:lease_force_release",
  "tool:resource_register",
] as const;
export const EXTERNAL_WRITE_EFFECT_CLASSES = [
  "git_push",
  "open_pr",
  "update_pr",
  "merge",
  "deploy",
  "plan_publication",
  "artifact_publish",
  "tracker_update",
  "release",
] as const;

export type PackCheckMode = "authoring" | "activate";
export interface Pack {
  readonly folder: string;
  readonly manifest: PackManifest;
  readonly files: readonly PackFile[];
}
interface Catalogue {
  readonly tools: ReadonlyMap<string, { readonly entry: ToolCatalogueEntry; readonly pending: boolean }>;
  readonly setting: (name: string, value: unknown, group?: "policy" | "work") => boolean;
  readonly settingDefault: (name: string) => unknown;
}
type Report = (rule: string, path: string, what: string, fix: string) => void;

/** Check the decimal spelling too. A fraction can round to a safe integer in binary64. */
export function checkPackNumber(value: number, source: string | undefined, line: number, report: Report) {
  const [mantissa = "", exponent = "0"] = (source ?? "").split(/[eE]/);
  const fraction = mantissa.split(".")[1] ?? "";
  const digits = mantissa.replace(".", "");
  const trailingZeros = digits.length - digits.replace(/0+$/, "").length;
  if (
    !Number.isSafeInteger(value) ||
    (!/^[-+]?0+$/.test(digits) && fraction.length - trailingZeros > Number(exponent))
  ) {
    report(
      "pack-no-floats",
      "/",
      `number at line ${line} is not a safe integer`,
      "Write a whole number in the safe range",
    );
  }
}

const metadata = new Set(["CHARTER.md", "package.json", "README.md", "LICENSE"]);
const turboLog = /^\.turbo\/turbo-[A-Za-z0-9][A-Za-z0-9_-]*\.log$/;
export function checkPackPath(path: string, regular: boolean, declared: ReadonlySet<string>, report: Report) {
  if (!regular || (!path.endsWith(".yaml") && !metadata.has(path) && !turboLog.test(path)))
    report("pack-data-only", "/", "not a regular pack data or metadata file", "Remove the file or link");
  else if (path.endsWith(".yaml") && path !== "pack.yaml" && !declared.has(path))
    report("pack-unlisted-file", "/", "file is absent from the manifest", "List the file in pack.yaml or remove it");
}

function sameMembers(actual: readonly string[], expected: readonly string[]) {
  const names = new Set(actual);
  return names.size === actual.length && names.size === expected.length && expected.every((name) => names.has(name));
}

// The catalogue supplies the supervised defaults. Enum order is not a strictness
// order. Only the documented tighter preset values may differ from those defaults.
type PresetSettings = PolicyPreset["policyValues"] & PolicyPreset["workSettingValues"];
const OBSERVE = {
  "ci.tainted_mode": "deny",
  "research.sensitive_web": "deny",
  "project.attach.interactive_allowed": false,
} satisfies Partial<PresetSettings>;
const RESTRICTED = {
  ...OBSERVE,
  "policy.research.mode": "code_only",
  "project.intake.untrusted_comments": "ignore",
} satisfies Partial<PresetSettings>;

const tighter = new Map(Object.entries(RESTRICTED));

// Only effects with a known baseline. A tool's effects list alone supplies no
// tier, so it cannot authorize an override.
type Tier = PolicyPreset["tierOverrides"][string];
const EFFECT_TIERS = new Map<string, Tier>([
  ["git_push", "T1"],
  ["open_pr", "T1"],
  ["update_pr", "T1"],
  ["merge", "T3"],
  ["deploy", "T3"],
  ["plan_publication", "T1"],
  ["artifact_publish", "T2"],
  ["tracker_update", "T1"],
  ["release", "T3"],
  ["tombstone", "T3"],
]);

function checkPreset(preset: PolicyPreset, supervised: PolicyPreset | undefined, catalogue: Catalogue, report: Report) {
  const { presetId, extraHardDeny, widenRelativeToSupervised: widen } = preset;
  const floor = (path: string, what: string) =>
    report("pack-preset-floors", path, what, "Restore the preset protection");
  const requiredSettings = presetId === "restricted" ? RESTRICTED : presetId === "observe" ? OBSERVE : {};
  const baseline = new Map(
    Object.entries({ ...supervised?.policyValues, ...supervised?.workSettingValues, ...requiredSettings }),
  );
  for (const group of ["policy", "work"] as const) {
    const field = group === "policy" ? "policyValues" : "workSettingValues";
    for (const [name, value] of Object.entries(preset[field])) {
      const path = `/${field}/${name}`;
      if (!catalogue.setting(name, value, group)) {
        report(
          "pack-preset-keys",
          path,
          `invalid project ${group} setting`,
          "Use the group, layer and type in settings/keys.yaml",
        );
        continue;
      }
      if (widen) continue;
      if (value !== tighter.get(name) && (value !== catalogue.settingDefault(name) || value !== baseline.get(name)))
        floor(path, "setting exceeds the preset ceiling");
    }
  }
  // The widening flag applies to settings only. Omitting a raised tier would
  // revert that effect to its original declaration.
  const prior = supervised?.tierOverrides ?? {};
  for (const effect of new Set([...Object.keys(prior), ...Object.keys(preset.tierOverrides)])) {
    const base = EFFECT_TIERS.get(effect);
    const tier = preset.tierOverrides[effect] ?? base;
    if (!base || !tier || tier < base || tier < (prior[effect] ?? base))
      floor(`/tierOverrides/${effect}`, "unknown effect tier or lowered protection");
  }
  if (presetId !== "observe" && presetId !== "restricted") return;
  if (!preset.denyAllExternalWrites) floor("/denyAllExternalWrites", "external writes must be denied");
  const denials = EXTERNAL_WRITE_EFFECT_CLASSES.map((effect) => `effect:${effect}`);
  for (const { entry } of catalogue.tools.values()) {
    if (
      entry.name.startsWith("propose_") &&
      EXTERNAL_WRITE_EFFECT_CLASSES.some((effect) => entry.effects.includes(effect))
    )
      denials.push(`tool:${entry.name}`);
  }
  if (presetId === "restricted") {
    denials.push("decide:hosted", "egress:discretionary");
    if (preset.egressProfile !== "code_host_and_registries_only")
      floor("/egressProfile", "restricted egress is required");
  }
  for (const deny of denials) if (!extraHardDeny.includes(deny)) floor("/extraHardDeny", `missing ${deny}`);
}

/** Run only after every document in the bundle passed its schema and graph rules. */
export function checkPackRules(
  packs: readonly Pack[],
  catalogue: Catalogue,
  mode: PackCheckMode,
  at: (folder: string, file: string) => Report,
): string[] {
  const core = packs.find((p) => p.folder === "pack-core" && p.manifest.kind === "core");
  const roles = new Map<string, RoleDefinition>();
  const presets: PolicyPreset[] = [];
  let defaults: CommonPackDefaults | undefined;
  for (const { value } of core?.files ?? []) {
    if ("roleId" in value) roles.set(value.roleId, value);
    if ("presetId" in value) presets.push(value);
    if ("commonTools" in value) defaults = value;
  }
  const supervised = presets.find((p) => p.presetId === "supervised");
  const types = new Set(
    packs.flatMap((p) => p.files.flatMap(({ value }) => ("definition" in value ? [value.definition.typeId] : []))),
  );
  const { floor, common, pending, checkEffects, checkTools, exceeds, checkEntry } = workTypeChecks(
    defaults,
    roles,
    catalogue,
    mode,
    types,
  );
  for (const { folder, manifest, files } of packs) {
    const header = at(folder, "pack.yaml");
    if (folder !== `pack-${manifest.packId}`)
      header("pack-id-matches-folder", "/packId", `pack ID does not match ${folder}`, "Use the directory suffix");
    if (manifest.kind === "core") {
      if (
        folder !== "pack-core" ||
        !defaults ||
        roles.size !== 5 ||
        manifest.contents.roles?.length !== roles.size ||
        !sameMembers(
          presets.map((p) => p.presetId),
          ["observe", "restricted", "supervised", "standard"],
        )
      )
        header(
          "pack-core-complete",
          "/contents",
          "incomplete or ambiguous core pack",
          "Supply common defaults, five distinct roles and four distinct presets in pack-core",
        );
    } else if (!core || manifest.contents.roles?.length || manifest.contents.policyPresets?.length) {
      header(
        "pack-core-complete",
        "/contents",
        "roles and presets must come from pack-core",
        "Provide a sibling core pack and use its roles and presets",
      );
    }
    for (const { path, value } of files) {
      const report = at(folder, path);
      if ("commonTools" in value) {
        if (presets.some((p) => p.presetId === value.defaultPolicyPreset && p.widenRelativeToSupervised))
          report(
            "pack-preset-floors",
            "/defaultPolicyPreset",
            "the default preset widens supervised",
            "Choose supervised or a stricter preset",
          );
        for (const deny of MANDATORY_HARD_DENY_FLOOR)
          if (!floor.has(deny))
            report("pack-floor-complete", "/hardDenyFloor", `missing ${deny}`, "Restore the mandatory denial");
        checkTools(value.commonTools, "/commonTools", report);
      } else if ("roleId" in value) {
        checkEffects(value.permittedEffectClasses, "", report, value.writeAccess === "none");
        checkTools(value.tools, "/tools", report);
        const bad = exceeds([...common, ...value.tools], value, value.permittedEffectClasses);
        if (bad)
          report(
            "pack-tool-permissions",
            "/tools",
            `${bad} exceeds role permissions`,
            "Remove the tool from role or common defaults",
          );
      } else if ("presetId" in value) checkPreset(value, supervised, catalogue, report);
      else checkEntry(value, report);
    }
  }
  return [...pending].sort();
}

/** Check permissions and references after the entry passed its schema and graph checks. */
export function checkWorkTypePackRules(
  entry: WorkTypePackEntry,
  common: CommonPackDefaults,
  roles: readonly RoleDefinition[],
  tools: readonly ToolCatalogueEntry[],
  types: ReadonlySet<string>,
  report: Report,
) {
  workTypeChecks(
    common,
    new Map(roles.map((role) => [role.roleId, role])),
    {
      tools: new Map(tools.map((entry) => [entry.name, { entry, pending: false }])),
      setting: (name, value) => validateSettingsPatchForWorkType({ [name]: value }),
    },
    "activate",
    types,
  ).checkEntry(entry, report);
}

function workTypeChecks(
  defaults: CommonPackDefaults | undefined,
  roles: ReadonlyMap<string, RoleDefinition>,
  catalogue: Pick<Catalogue, "tools" | "setting">,
  mode: PackCheckMode,
  types: ReadonlySet<string>,
) {
  const floor = new Set(defaults?.hardDenyFloor);
  const checkEffects = (effects: readonly string[], path: string, report: Report, readOnly = false) => {
    if (effects.some((effect) => readOnly || floor.has(`effect:${effect}`)))
      report(
        "pack-tool-permissions",
        `${path}/permittedEffectClasses`,
        readOnly ? "read-only roles cannot permit effects" : "effect denied by the hard-deny floor",
        "Remove the disallowed effects",
      );
  };
  const common = defaults?.commonTools ?? [];
  const pending = new Set<string>();
  const checkTools = (names: readonly string[], path: string, report: Report) => {
    for (const [i, name] of names.entries()) {
      const tool = catalogue.tools.get(name);
      if (tool?.entry.audience !== "run" || floor.has(`tool:${name}`)) {
        report(
          "pack-tools-exist",
          `${path}/${i}`,
          `${name} is unknown, denied or unavailable to runs`,
          "Choose an allowed run tool",
        );
      } else if (tool.pending) {
        pending.add(name);
        if (mode === "activate")
          report("pack-tool-pending", `${path}/${i}`, `${name} is unavailable`, "Publish the tool before activation");
      }
    }
  };
  const exceeds = (names: readonly string[], role: RoleDefinition, effects: readonly string[]) =>
    names.find(
      (name) =>
        (role.writeAccess === "none" && name.startsWith("propose_")) ||
        catalogue.tools
          .get(name)
          ?.entry.effects.some(
            (effect) =>
              floor.has(`effect:${effect}`) ||
              !effects.includes(effect) ||
              !role.permittedEffectClasses.includes(effect),
          ),
    );
  return { floor, common, pending, checkEffects, checkTools, exceeds, checkEntry };

  function checkEntry(entry: WorkTypePackEntry, report: Report) {
    const { definition, stageBindings, mergePolicy } = entry;
    checkEffects(definition.permittedEffectClasses, "/definition", report);
    if (
      !sameMembers(
        stageBindings.map((b) => b.stageId),
        definition.stages.map((s) => s.stageId),
      )
    )
      report(
        "pack-stage-bindings",
        "/stageBindings",
        "bindings do not match the stages",
        "Bind every stage exactly once",
      );
    if (
      (mergePolicy === "forbidden" &&
        definition.permittedEffectClasses.some((effect) => ["merge", "deploy", "release"].includes(effect))) ||
      (mergePolicy !== "forbidden" && !stageBindings.some((b) => b.gates.includes("ship_gate")))
    )
      report(
        "pack-merge-effects",
        "/mergePolicy",
        "shipping effects or gates conflict with the merge policy",
        "Remove forbidden effects or add the ship gate",
      );
    for (const [name, value] of Object.entries(entry.settingsDefaults ?? {})) {
      if (!catalogue.setting(name, value))
        report(
          "pack-settings-layer",
          `/settingsDefaults/${name}`,
          "invalid work-type setting",
          "Use the layer and type in settings/keys.yaml",
        );
    }
    checkTools(entry.workTypeTools, "/workTypeTools", report);
    const roleAt = (name: string, path: string) => {
      const role = roles.get(name);
      if (!role) report("pack-role-exists", path, `unknown role ${name}`, "Use a role declared in pack-core");
      return role;
    };
    const tasks = new Map<string, Set<string>>();
    for (const [i, { from, to }] of definition.edges.entries()) {
      const path = `/definition/edges/${i}/to`;
      if (to.variant === "spawn" && mode === "activate" && !types.has(to.typeId))
        report(
          "pack-spawn-targets",
          `${path}/typeId`,
          `unknown work type ${to.typeId}`,
          "Include its pack in the activation bundle",
        );
      if (to.variant === "task" && roleAt(to.role, `${path}/role`)) {
        const names = tasks.get(from) ?? new Set<string>();
        names.add(to.role);
        tasks.set(from, names);
      }
    }
    for (const [i, stage] of stageBindings.entries()) {
      const path = `/stageBindings/${i}`;
      const effects = stage.permittedEffectClasses;
      checkEffects(effects, path, report);
      if ((effects.includes("merge") || effects.includes("deploy")) && !stage.gates.includes("ship_gate"))
        report(
          "pack-merge-effects",
          `${path}/gates`,
          `stage ${stage.stageId} permits merge or deploy without a ship gate`,
          "Add the ship gate to this stage or remove its merge and deploy permissions",
        );
      checkTools(stage.tools, `${path}/tools`, report);
      const primary = roleAt(stage.primaryRole, `${path}/primaryRole`);
      if (primary) {
        const bad =
          effects.find(
            (effect) =>
              !definition.permittedEffectClasses.includes(effect) || !primary.permittedEffectClasses.includes(effect),
          ) ?? exceeds([...common, ...primary.tools, ...entry.workTypeTools, ...stage.tools], primary, effects);
        if (bad)
          report(
            "pack-tool-permissions",
            path,
            `${bad} exceeds stage or role permissions`,
            "Restrict effects and tools to both ceilings",
          );
      }
      const detours = `${path}/allowedDetourRoles`;
      if (!sameMembers(stage.allowedDetourRoles, [...(tasks.get(stage.stageId) ?? [])]))
        report(
          "pack-detour-roles",
          detours,
          "task edges and detour roles differ",
          "List exactly the roles targeted by this stage",
        );
      for (const name of stage.allowedDetourRoles) {
        const role = roleAt(name, detours);
        if (
          role &&
          (exceeds([...common, ...role.tools], role, role.permittedEffectClasses) ||
            (role.writeAccess !== "none" && effects.length === 0) ||
            role.permittedEffectClasses.some((effect) => role.writeAccess === "none" || !effects.includes(effect)))
        )
          report(
            "pack-detour-roles",
            detours,
            `${name} exceeds detour permissions`,
            "Use a role within the stage ceiling",
          );
      }
    }
  }
}
