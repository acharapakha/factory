import * as C from "@acharapakha/factory-contracts";
import { err, ok, type Result } from "@acharapakha/factory-contracts/kernel";
import { validateBindingChains } from "./bindings.ts";
import { clonePlain, collectUnique, deepFreeze, deepSame, isPlainObject } from "./plain.ts";
import { MANDATORY_FLOOR_IDS } from "./resolve.ts";

export type CorePack = {
  readonly common: C.CommonPackDefaults;
  readonly roles: readonly C.RoleDefinition[];
  readonly presets: readonly C.PolicyPreset[];
  readonly tools?: readonly C.ToolCatalogueEntry[];
  readonly knownWorkTypeIds: readonly string[];
};
export type ProjectOverrides = Partial<C.SettingsValues>;
export type OverrideConflict = { readonly path: string; readonly rule: string; readonly what: string };

const brand: unique symbol = Symbol("ValidatedOverrides");
const token: unique symbol = Symbol("inspectValidatedOverrides");

export class ValidatedOverrides {
  readonly #src: C.WorkTypePackEntry;
  readonly #out: C.WorkTypePackEntry;
  constructor(key: typeof brand, src: C.WorkTypePackEntry, out: C.WorkTypePackEntry) {
    if (key !== brand) throw new Error("unvalidated");
    this.#src = deepFreeze(clonePlain(src));
    this.#out = deepFreeze(clonePlain(out));
  }
  [token](entry: C.WorkTypePackEntry): C.WorkTypePackEntry | undefined {
    return deepSame(entry, this.#src) ? this.#out : undefined;
  }
}

const fail = (path: string, rule: string, what: string) => err([{ path, rule, what }] as const);
const isPos = (v: unknown): v is number => typeof v === "number" && Number.isSafeInteger(v) && v >= 1;
const okPreset = (p: unknown): p is C.PolicyPreset => C.validatePolicyPreset(p) && C.checkRules(p).length === 0;
const okTool = (t: unknown): t is C.ToolCatalogueEntry =>
  C.validateToolCatalogueEntry(t) && C.checkRules(t).length === 0;
const sameSet = (a: readonly string[], b: readonly string[]): boolean =>
  new Set(a).size === a.length && new Set(b).size === a.length && b.every((x) => a.includes(x));
const rolesOf = (e: C.WorkTypePackEntry): string[] =>
  [
    ...new Set([
      ...e.stageBindings.flatMap((s) => [s.primaryRole, ...s.allowedDetourRoles]),
      ...e.definition.edges.flatMap((x) => (x.to.variant === "task" ? [x.to.role] : [])),
    ]),
  ].sort();

export function validatePackOverrides(
  entry: C.WorkTypePackEntry,
  core: CorePack,
  ov: ProjectOverrides,
): Result<ValidatedOverrides, readonly OverrideConflict[]> {
  if (!C.validateWorkTypePackEntry(entry)) return fail("/", "schema", "entry");
  const baseV = C.checkRules(entry);
  if (baseV.length > 0) return err(baseV.map((v) => ({ path: v.path || "/", rule: v.rule, what: v.what })));
  if (!isPlainObject(core) || !C.validateCommonPackDefaults(core.common) || C.checkRules(core.common).length > 0)
    return fail("/corePack/common", "pack-core-complete", "common");
  if (MANDATORY_FLOOR_IDS.some((id) => !core.common.hardDenyFloor.includes(id)))
    return fail("/corePack/common/hardDenyFloor", "pack-floor-complete", "floor");
  const roles = collectUnique<string, C.RoleDefinition>(core.roles, C.validateRoleDefinition, (r) => r.roleId);
  const presets = collectUnique(core.presets, okPreset, (p) => p.presetId);
  const tools =
    core.tools === undefined
      ? new Map<string, C.ToolCatalogueEntry>()
      : collectUnique(core.tools, okTool, (t) => t.name);
  if (
    roles?.size !== 5 ||
    !presets ||
    !sameSet([...presets.keys()], ["observe", "restricted", "supervised", "standard"])
  )
    return fail("/corePack", "pack-core-complete", "core");
  if (!tools) return fail("/corePack/tools", "pack-tools-exist", "tools");
  if (!Array.isArray(core.knownWorkTypeIds)) return fail("/corePack/knownWorkTypeIds", "unknown-work-type", "list");
  if (
    !isPlainObject(ov) ||
    Object.values(ov).some((v) => v === null || (isPlainObject(v) && Object.values(v).includes(null)))
  )
    return fail("/", "settings-schema", "null");

  const conflicts: OverrideConflict[] = [];
  const bad = (path: string, rule: string, what: string) => conflicts.push({ path, rule, what });
  const rawCaps = ov["work_type.{id}.loop_caps.{edge}"];
  const rawMax = ov["limits.max_transitions"];
  if (rawCaps !== undefined && !isPlainObject(rawCaps))
    bad("/work_type.{id}.loop_caps.{edge}", "settings-schema", "map");
  if (rawMax !== undefined && !isPos(rawMax)) bad("/limits.max_transitions", "work-graph", "limit");

  const byId = new Map(entry.definition.edges.map((e) => [e.edgeId, e]));
  const caps = new Map<string, number>();
  for (const [k, cap] of Object.entries(isPlainObject(rawCaps) ? rawCaps : {})) {
    const [wt, eid, ex] = k.split(".");
    const p = `/work_type.{id}.loop_caps.{edge}/${k}`;
    const edge = eid !== undefined ? byId.get(eid) : undefined;
    if (!isPos(cap) || !wt || !eid || ex !== undefined) bad(p, "work-edges", k);
    else if (!core.knownWorkTypeIds.includes(wt)) bad(p, "unknown-work-type", wt);
    else if (wt === entry.definition.typeId && (edge?.cap === undefined || edge.onCap === undefined))
      bad(p, "work-edges", eid);
    else if (wt === entry.definition.typeId) caps.set(eid, cap);
  }
  const restPatch = {
    ...ov,
    ...(rawCaps !== undefined ? { "work_type.{id}.loop_caps.{edge}": {} } : {}),
    ...(rawMax !== undefined ? { "limits.max_transitions": 1 } : {}),
  };
  if (!C.validateSettingsPatch(restPatch)) return fail("/", "settings-schema", "patch");
  if (
    !sameSet(
      entry.stageBindings.map((s) => s.stageId),
      entry.definition.stages.map((s) => s.stageId),
    )
  )
    bad("/stageBindings", "pack-stage-bindings", "stages");
  for (const r of rolesOf(entry)) if (!roles.has(r)) bad("/stageBindings", "pack-role-exists", r);

  const floor = new Set<string>(core.common.hardDenyFloor);
  const preset = presets.get(ov["policy.preset"] ?? core.common.defaultPolicyPreset);
  const deny = new Set<string>([
    ...floor,
    ...(preset?.extraHardDeny ?? []),
    ...(entry.settingsDefaults?.["policy.hard_deny"] ?? []),
    ...(ov["policy.hard_deny"] ?? []),
  ]);
  for (const [i, name] of (ov["session.tools"] ?? []).entries()) {
    if (deny.has(`tool:${name}`) && !floor.has(`tool:${name}`)) continue;
    const t = tools.get(name);
    if (t?.audience !== "run" || floor.has(`tool:${name}`)) {
      bad(`/session.tools/${i}`, "pack-tools-exist", name);
      continue;
    }
    for (const [si, st] of entry.stageBindings.entries()) {
      const role = roles.get(st.primaryRole);
      const okEf = (ef: C.ToolCatalogueEntry["effects"][number]) =>
        !floor.has(`effect:${ef}`) &&
        entry.definition.permittedEffectClasses.includes(ef) &&
        Boolean(role?.permittedEffectClasses.includes(ef)) &&
        st.permittedEffectClasses.includes(ef);
      if (role && ((role.writeAccess === "none" && name.startsWith("propose_")) || !t.effects.every(okEf)))
        bad(`/session.tools/${i}/stageBindings/${si}`, "pack-tool-permissions", name);
    }
  }
  if (Object.hasOwn(ov, "project.bindings.{role}")) {
    const bc = validateBindingChains({
      bindings: { ...entry.settingsDefaults?.["project.bindings.{role}"], ...ov["project.bindings.{role}"] },
      profiles: ov["user.model_profiles.{id}"] ?? {},
      requiredRoles: rolesOf(entry),
      roles: core.roles,
    });
    if (!bc.ok) bad("/project.bindings.{role}", bc.error.code, bc.error.code);
  }
  const edges = entry.definition.edges.map((e) => {
    const cap = caps.get(e.edgeId);
    return cap !== undefined ? { ...clonePlain(e), cap } : clonePlain(e);
  });
  const limits = { ...clonePlain(entry.definition.limits), ...(isPos(rawMax) ? { maxTransitions: rawMax } : {}) };
  const out: C.WorkTypePackEntry = {
    ...clonePlain(entry),
    definition: { ...clonePlain(entry.definition), edges, limits },
  };
  if (!C.validateWorkTypePackEntry(out)) bad("/definition", "schema", "composed");
  else for (const v of C.checkRules(out)) bad(v.path || "/definition", v.rule, v.what);
  return conflicts.length > 0 ? err(conflicts) : ok(new ValidatedOverrides(brand, entry, out));
}

export function applyWorkTypeOverrides(
  entry: C.WorkTypePackEntry,
  ov: ValidatedOverrides,
): Result<C.WorkTypePackEntry, readonly C.RuleViolation[]> {
  const out = ov instanceof ValidatedOverrides && C.validateWorkTypePackEntry(entry) ? ov[token](entry) : undefined;
  if (!out) return err([{ rule: "work-refs-resolve", path: "/", what: "invalid" }]);
  const v = C.checkRules(out);
  return v.length > 0 ? err(v) : ok(out);
}
