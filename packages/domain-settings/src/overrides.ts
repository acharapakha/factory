import type {
  CommonPackDefaults,
  PolicyPreset,
  RoleDefinition,
  RuleViolation,
  SettingsValues,
  ToolCatalogueEntry,
  WorkTypePackEntry,
} from "@acharapakha/factory-contracts";
import {
  checkRules,
  validateCommonPackDefaults,
  validatePolicyPreset,
  validateRoleDefinition,
  validateSettingsPatch,
  validateToolCatalogueEntry,
  validateWorkTypePackEntry,
} from "@acharapakha/factory-contracts";
import { err, ok, type Result } from "@acharapakha/factory-kernel";
import { isPlainObject, validateBindingChains } from "./bindings.ts";
import { clonePlain, deepFreeze, MANDATORY_FLOOR_IDS } from "./resolve.ts";

export interface CorePack {
  readonly common: CommonPackDefaults;
  readonly roles: readonly RoleDefinition[];
  readonly presets: readonly PolicyPreset[];
  readonly tools?: readonly ToolCatalogueEntry[];
  readonly knownWorkTypeIds?: readonly string[];
}

export type ProjectOverrides = Partial<SettingsValues>;

export interface OverrideConflict {
  readonly path: string;
  readonly rule: string;
  readonly what: string;
}

const brand: unique symbol = Symbol("ValidatedOverrides");
const inspectToken: unique symbol = Symbol("inspectValidatedOverrides");

function deepSame(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((v, i) => deepSame(v, b[i]));
  if (isPlainObject(a) && isPlainObject(b)) {
    const ka = Object.keys(a);
    const kb = Object.keys(b);
    return ka.length === kb.length && ka.every((k) => Object.hasOwn(b, k) && deepSame(a[k], b[k]));
  }
  return false;
}

export class ValidatedOverrides {
  readonly #source: WorkTypePackEntry;
  readonly #composed: WorkTypePackEntry;

  constructor(key: typeof brand, source: WorkTypePackEntry, composed: WorkTypePackEntry) {
    if (key !== brand) throw new Error("only validatePackOverrides constructs ValidatedOverrides");
    this.#source = deepFreeze(clonePlain(source));
    this.#composed = deepFreeze(clonePlain(composed));
  }

  [inspectToken](entry: WorkTypePackEntry): WorkTypePackEntry | undefined {
    return deepSame(entry, this.#source) ? this.#composed : undefined;
  }
}

function sameSet(a: readonly string[], b: readonly string[]): boolean {
  const sa = new Set(a);
  return sa.size === a.length && sa.size === b.length && b.every((x) => sa.has(x));
}

function requiredRolesOf(entry: WorkTypePackEntry): string[] {
  const out = new Set<string>();
  for (const stage of entry.stageBindings) {
    out.add(stage.primaryRole);
    for (const r of stage.allowedDetourRoles) out.add(r);
  }
  for (const edge of entry.definition.edges) {
    if (edge.to.variant === "task") out.add(edge.to.role);
  }
  return [...out].sort();
}

/** Validates project settings overrides against a work-type entry and core pack without dropping unknown caps. */
export function validatePackOverrides(
  entry: WorkTypePackEntry,
  corePack: CorePack,
  overrides: ProjectOverrides,
): Result<ValidatedOverrides, readonly OverrideConflict[]> {
  if (!validateWorkTypePackEntry(entry)) {
    return err([{ path: "/", rule: "schema", what: "invalid WorkTypePackEntry" }]);
  }
  const baseViolations = checkRules(entry);
  if (baseViolations.length > 0) {
    return err(baseViolations.map((v) => ({ path: v.path || "/", rule: v.rule, what: v.what })));
  }
  if (
    !isPlainObject(corePack) ||
    !validateCommonPackDefaults(corePack.common) ||
    checkRules(corePack.common).length > 0
  ) {
    return err([{ path: "/corePack/common", rule: "pack-core-complete", what: "invalid core pack defaults" }]);
  }
  if (MANDATORY_FLOOR_IDS.some((id) => !corePack.common.hardDenyFloor.includes(id))) {
    return err([
      { path: "/corePack/common/hardDenyFloor", rule: "pack-floor-complete", what: "missing mandatory floor denial" },
    ]);
  }
  const roles = new Map<string, RoleDefinition>();
  if (!Array.isArray(corePack.roles) || !corePack.roles.every(validateRoleDefinition)) {
    return err([{ path: "/corePack/roles", rule: "pack-core-complete", what: "invalid core pack roles" }]);
  }
  for (const r of corePack.roles) roles.set(r.roleId, r);
  const presets = new Map<PolicyPreset["presetId"], PolicyPreset>();
  if (
    !Array.isArray(corePack.presets) ||
    !corePack.presets.every((p) => validatePolicyPreset(p) && checkRules(p).length === 0)
  ) {
    return err([{ path: "/corePack/presets", rule: "pack-core-complete", what: "invalid core pack presets" }]);
  }
  for (const p of corePack.presets) presets.set(p.presetId, p);
  if (roles.size !== 5 || !sameSet([...presets.keys()], ["observe", "restricted", "supervised", "standard"])) {
    return err([{ path: "/corePack", rule: "pack-core-complete", what: "incomplete core pack roles or presets" }]);
  }

  const tools = new Map<string, ToolCatalogueEntry>();
  if (corePack.tools !== undefined) {
    if (
      !Array.isArray(corePack.tools) ||
      !corePack.tools.every(
        (t) =>
          validateToolCatalogueEntry(t) &&
          checkRules(t).length === 0 &&
          !tools.has(t.name) &&
          Boolean(tools.set(t.name, t)),
      )
    ) {
      return err([{ path: "/corePack/tools", rule: "pack-tools-exist", what: "invalid tool catalogue" }]);
    }
  }

  if (
    !isPlainObject(overrides) ||
    Object.values(overrides).some((v) => v === null || (isPlainObject(v) && Object.values(v).includes(null)))
  ) {
    return err([
      { path: "/", rule: "settings-schema", what: "stored project overrides must be plain non-null values" },
    ]);
  }

  const conflicts: OverrideConflict[] = [];
  const rawCaps = overrides["work_type.{id}.loop_caps.{edge}"];
  if (rawCaps !== undefined) {
    if (!isPlainObject(rawCaps)) {
      conflicts.push({
        path: "/work_type.{id}.loop_caps.{edge}",
        rule: "settings-schema",
        what: "loop caps must be a map",
      });
    } else {
      for (const [compound, cap] of Object.entries(rawCaps)) {
        if (typeof cap !== "number" || !Number.isSafeInteger(cap) || cap < 1) {
          conflicts.push({
            path: `/work_type.{id}.loop_caps.{edge}/${compound}`,
            rule: "work-edges",
            what: "loop cap must be a positive safe integer",
          });
        }
      }
    }
  }
  const rawMax = overrides["limits.max_transitions"];
  if (rawMax !== undefined && (typeof rawMax !== "number" || !Number.isSafeInteger(rawMax) || rawMax < 1)) {
    conflicts.push({
      path: "/limits.max_transitions",
      rule: "work-graph",
      what: "max_transitions must be a positive safe integer",
    });
  }
  if (conflicts.length === 0 && !validateSettingsPatch(overrides)) {
    return err([{ path: "/", rule: "settings-schema", what: "project overrides failed settings schema validation" }]);
  }

  const typeId = entry.definition.typeId;
  const edgeMap = new Map(entry.definition.edges.map((e) => [e.edgeId, e]));
  const capUpdates = new Map<string, number>();

  if (rawCaps !== undefined && isPlainObject(rawCaps)) {
    for (const [compound, cap] of Object.entries(rawCaps)) {
      const parts = compound.split(".");
      const [wtId, edgeId, extra] = parts;
      if (wtId === undefined || edgeId === undefined || extra !== undefined || wtId === "" || edgeId === "") {
        conflicts.push({
          path: `/work_type.{id}.loop_caps.{edge}/${compound}`,
          rule: "work-edges",
          what: "malformed loop cap key",
        });
        continue;
      }
      if (corePack.knownWorkTypeIds !== undefined && !corePack.knownWorkTypeIds.includes(wtId)) {
        conflicts.push({
          path: `/work_type.{id}.loop_caps.{edge}/${compound}`,
          rule: "unknown-work-type",
          what: `unknown work type ${wtId}`,
        });
        continue;
      }
      if (wtId !== typeId) continue;
      const target = edgeMap.get(edgeId);
      if (target === undefined || target.cap === undefined || target.onCap === undefined) {
        conflicts.push({
          path: `/work_type.{id}.loop_caps.{edge}/${compound}`,
          rule: "work-edges",
          what: `${edgeId} is not an existing capped edge`,
        });
        continue;
      }
      if (typeof cap === "number" && Number.isSafeInteger(cap) && cap >= 1) capUpdates.set(edgeId, cap);
    }
  }

  if (
    !sameSet(
      entry.stageBindings.map((s) => s.stageId),
      entry.definition.stages.map((s) => s.stageId),
    )
  ) {
    conflicts.push({
      path: "/stageBindings",
      rule: "pack-stage-bindings",
      what: "stageBindings do not match definition stages",
    });
  }
  for (const r of requiredRolesOf(entry)) {
    if (!roles.has(r)) conflicts.push({ path: "/stageBindings", rule: "pack-role-exists", what: `unknown role ${r}` });
  }

  const floor = new Set<string>(corePack.common.hardDenyFloor);
  const presetId = overrides["policy.preset"] ?? corePack.common.defaultPolicyPreset;
  const preset = presets.get(presetId);
  const effectiveDeny = new Set<string>([
    ...floor,
    ...(preset?.extraHardDeny ?? []),
    ...(entry.settingsDefaults?.["policy.hard_deny"] ?? []),
    ...(overrides["policy.hard_deny"] ?? []),
  ]);

  if (overrides["session.tools"] !== undefined) {
    for (const [idx, toolName] of overrides["session.tools"].entries()) {
      if (effectiveDeny.has(`tool:${toolName}`) && !floor.has(`tool:${toolName}`)) continue;
      const tool = tools.get(toolName);
      if (tool === undefined || tool.audience !== "run" || floor.has(`tool:${toolName}`)) {
        conflicts.push({
          path: `/session.tools/${idx}`,
          rule: "pack-tools-exist",
          what: `${toolName} is unknown, denied or unavailable to runs`,
        });
        continue;
      }
      for (const [sIdx, stage] of entry.stageBindings.entries()) {
        const primary = roles.get(stage.primaryRole);
        if (primary === undefined) continue;
        const writeViolation = primary.writeAccess === "none" && toolName.startsWith("propose_");
        const effectViolation = tool.effects.some(
          (ef) =>
            floor.has(`effect:${ef}`) ||
            !entry.definition.permittedEffectClasses.includes(ef) ||
            !primary.permittedEffectClasses.includes(ef) ||
            !stage.permittedEffectClasses.includes(ef),
        );
        if (writeViolation || effectViolation) {
          conflicts.push({
            path: `/session.tools/${idx}/stageBindings/${sIdx}`,
            rule: "pack-tool-permissions",
            what: `${toolName} exceeds stage ${stage.stageId} or role ${primary.roleId} permissions`,
          });
        }
      }
    }
  }

  if (Object.hasOwn(overrides, "project.bindings.{role}")) {
    const bindingCheck = validateBindingChains({
      bindings: overrides["project.bindings.{role}"] ?? {},
      profiles: overrides["user.model_profiles.{id}"] ?? {},
      requiredRoles: requiredRolesOf(entry),
      roles: corePack.roles,
    });
    if (!bindingCheck.ok) {
      conflicts.push({
        path: "/project.bindings.{role}",
        rule: bindingCheck.error.code,
        what: `invalid role bindings (${bindingCheck.error.code})`,
      });
    }
  }

  const composed: WorkTypePackEntry = {
    ...clonePlain(entry),
    definition: {
      ...clonePlain(entry.definition),
      edges: entry.definition.edges.map((e) => {
        const updatedCap = capUpdates.get(e.edgeId);
        return updatedCap !== undefined ? { ...clonePlain(e), cap: updatedCap } : clonePlain(e);
      }),
      limits: {
        ...clonePlain(entry.definition.limits),
        ...(rawMax !== undefined ? { maxTransitions: rawMax } : {}),
      },
    },
  };

  if (!validateWorkTypePackEntry(composed)) {
    conflicts.push({ path: "/definition", rule: "schema", what: "composed entry failed schema validation" });
  } else {
    for (const v of checkRules(composed)) {
      conflicts.push({ path: v.path || "/definition", rule: v.rule, what: v.what });
    }
  }

  if (conflicts.length > 0) return err(conflicts);
  return ok(new ValidatedOverrides(brand, entry, composed));
}

/** Applies previously validated project overrides to the matching work-type pack entry. */
export function applyWorkTypeOverrides(
  entry: WorkTypePackEntry,
  overrides: ValidatedOverrides,
): Result<WorkTypePackEntry, readonly RuleViolation[]> {
  if (!(overrides instanceof ValidatedOverrides) || !validateWorkTypePackEntry(entry)) {
    return err([{ rule: "work-refs-resolve", path: "/", what: "invalid entry or unvalidated overrides token" }]);
  }
  const composed = overrides[inspectToken](entry);
  if (composed === undefined) {
    return err([
      { rule: "work-refs-resolve", path: "/", what: "overrides were validated against a different work-type entry" },
    ]);
  }
  const violations = checkRules(composed);
  if (violations.length > 0) return err(violations);
  return ok(composed);
}
