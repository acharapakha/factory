import * as C from "@acharapakha/factory-contracts";
import { err, ok, type Result } from "@acharapakha/factory-contracts/kernel";
import {
  type BindingError,
  type HostProviderMap,
  type ProviderId,
  type RoleBindingMap,
  validateBindingChains,
} from "./bindings.ts";
import { clonePlain, collectUnique, deepFreeze, deepSame, isPlainObject, own } from "./plain.ts";

type Key = C.SettingsKey;
type WLayer = C.WritableSettingsLayer;
type Rec = Readonly<Record<string, unknown>>;

export type LayerInput<L extends WLayer = WLayer> = {
  readonly revision: number;
  readonly values: C.SettingsPatchFor<L>;
  readonly grants?: Readonly<Record<string, C.Id>>;
};
type Desc = C.SettingsValues["machine.providers.claude"];
export type HostDefaultsInput = {
  readonly providers: HostProviderMap;
  readonly capabilities: readonly string[];
  readonly artifactsRoot: string;
  readonly localDecisionEndpoint: string;
  readonly localDecisionModel: string;
  readonly promotedProviders?: Readonly<Partial<Record<ProviderId, readonly Desc[]>>>;
};
export type PackDefaultsInput = {
  readonly common: C.CommonPackDefaults;
  readonly presets: readonly C.PolicyPreset[];
  readonly roles?: readonly C.RoleDefinition[];
  readonly workTypes?: readonly C.WorkTypePackEntry[];
  readonly activeWorkType?: C.WorkTypePackEntry;
  readonly activeRole?: C.RoleDefinition;
  readonly activeStage?: C.StageBinding;
  readonly decisionThresholds?: Readonly<Record<string, number>>;
  readonly bindings?: RoleBindingMap;
};
export type SessionOverridesInput = { readonly item?: LayerInput<"session">; readonly run?: LayerInput<"session"> };
export type ResolutionInputs = {
  readonly defaultsRevision?: number;
  readonly host: HostDefaultsInput;
  readonly pack: PackDefaultsInput;
  readonly projectBoundary?: readonly C.Id[];
  readonly requiredRoles?: readonly string[];
  readonly layers?: { readonly [L in Exclude<WLayer, "session">]?: LayerInput<L> } & {
    readonly session?: LayerInput<"session"> | SessionOverridesInput;
  };
};
type Origin = "session_item" | "session_run" | "pack_overlay";
export type LayerContribution = {
  readonly layer: C.SettingsLayer;
  readonly origin?: Origin;
  readonly revision: number;
  readonly value: unknown;
  readonly presetOrigin?: C.Id;
  readonly widenRuleId?: string;
  readonly grantRef?: C.Id;
};
export type Resolved = {
  readonly values: C.SettingsValues;
  readonly provenance: C.SettingsProvenance;
  readonly contributions: Readonly<Record<string, readonly LayerContribution[]>>;
};
type KeyErr = "loosened_without_widen" | "conflicting_direct_edit" | "floor_violation" | C.SettingsConflict;
type WidenErr = "duplicate_widen_target" | "widen_baseline_mismatch" | "widen_not_strictly_wider";
export type SettingsError =
  | { readonly code: "invalid_input"; readonly detail: string }
  | { readonly code: "invalid_host_provider"; readonly provider: ProviderId }
  | { readonly code: "invalid_layer"; readonly layer: C.SettingsLayer }
  | { readonly code: "deny_entry_dropped"; readonly key: Key; readonly entries: readonly string[] }
  | { readonly code: KeyErr; readonly key: Key }
  | { readonly code: WidenErr; readonly key: Key; readonly ruleId: string }
  | { readonly code: "loosened_above_project"; readonly key: Key; readonly layer: C.SettingsLayer }
  | { readonly code: "constraint_violated"; readonly key: Key; readonly atLeast: Key }
  | { readonly code: "binding_invalid"; readonly error: BindingError };

type PathFor<K extends Key> = K extends C.TemplateSettingsKey
  ? { readonly key: K; readonly member: keyof C.SettingsValues[K] & string }
  : { readonly key: K };
type ValFor<K extends Key> = K extends C.TemplateSettingsKey
  ? C.SettingsMemberValue<K> | undefined
  : C.SettingsValues[K];
export type KeyPath = { readonly [K in Key]: PathFor<K> }[Key];
export type ChangeDirection = "tighten" | "loosen" | "mixed" | "unordered";
export type KeyChange = {
  readonly [K in Key]: {
    readonly path: PathFor<K>;
    readonly previous: ValFor<K>;
    readonly next: ValFor<K>;
    readonly direction: ChangeDirection;
    readonly applyPoints: readonly C.SettingsApplyPoint[];
  };
}[Key];
export type Explanation = {
  readonly path: KeyPath;
  readonly present: boolean;
  readonly value: unknown;
  readonly provenance?: C.SettingsKeyProvenance;
  readonly contributors: readonly LayerContribution[];
  readonly overridden: readonly LayerContribution[];
  readonly apply:
    | C.SettingsApplyPoint
    | { readonly tighten: readonly C.SettingsApplyPoint[]; readonly loosen?: readonly C.SettingsApplyPoint[] };
  readonly widenGate: C.SettingsKeyMeta["widenGate"];
  readonly fallback?: unknown;
  readonly expiresAt?: C.Instant;
  readonly notes: readonly "auto_ship_unavailable"[];
};

export const MANDATORY_FLOOR_IDS: readonly C.Id[] = [
  "agent_config_write",
  "agent_policy_modify",
  "agent_hook_modify",
  "agent_evaluator_modify",
  "poc_merge_to_protected",
  "unamended_contract_test_edit",
  "tool:lease_force_release",
  "tool:resource_register",
];

const isStrs = (v: unknown): v is readonly string[] => Array.isArray(v) && v.every((x) => typeof x === "string");
const prop = (o: object, k: string): unknown => (Object.hasOwn(o, k) ? Reflect.get(o, k) : undefined);
const VALIDATORS: { readonly [L in WLayer]: (v: unknown) => boolean } = {
  machine: C.validateSettingsPatchForMachine,
  user: C.validateSettingsPatchForUser,
  project: C.validateSettingsPatchForProject,
  work_type: C.validateSettingsPatchForWorkType,
  role: C.validateSettingsPatchForRole,
  stage: C.validateSettingsPatchForStage,
  session: C.validateSettingsPatchForSession,
};
const ALL_KEYS = Object.keys(C.settingsKeyMeta).filter((k): k is Key => Object.hasOwn(C.settingsKeyMeta, k));
const isTmpl = (k: Key): k is C.TemplateSettingsKey => k.includes("{");
const isRev = (v: unknown): v is number => typeof v === "number" && Number.isSafeInteger(v) && v >= 0;
const pathId = (k: Key, m?: string): string => (m === undefined ? k : `${k}\0${m}`);
const aboveProj = (l: C.SettingsLayer): boolean => C.SETTINGS_LAYERS.indexOf(l) > C.SETTINGS_LAYERS.indexOf("project");
const byLayer = (a: LayerContribution, b: LayerContribution): number =>
  C.SETTINGS_LAYERS.indexOf(a.layer) - C.SETTINGS_LAYERS.indexOf(b.layer);
const sortSet = (xs: readonly string[]): string[] => [...new Set(xs)].sort();
const okWt = (w: unknown): w is C.WorkTypePackEntry => C.validateWorkTypePackEntry(w) && C.checkRules(w).length === 0;
const okPre = (p: unknown): p is C.PolicyPreset => C.validatePolicyPreset(p) && C.checkRules(p).length === 0;

function normPath(n: unknown, steps: readonly C.SettingsPathStep[]): unknown {
  const [s, ...r] = steps;
  if (s === undefined) return isStrs(n) ? sortSet(n) : n;
  if (typeof s === "string")
    return isPlainObject(n) && Object.hasOwn(n, s) ? { ...n, [s]: normPath(prop(n, s), r) } : n;
  if ("map" in s)
    return isPlainObject(n) ? Object.fromEntries(Object.entries(n).map(([k, v]) => [k, normPath(v, r)])) : n;
  if ("items" in s) return Array.isArray(n) ? n.map((v: unknown) => normPath(v, r)) : n;
  return isPlainObject(n) && prop(n, s.when) === s.equals ? normPath(n, r) : n;
}
function normSets(v: Record<string, unknown>): void {
  for (const [k, ...s] of C.settingsSetPaths) if (Object.hasOwn(v, k)) v[k] = normPath(v[k], s);
}
const isStored = (l: WLayer, v: unknown): v is Rec =>
  isPlainObject(v) &&
  VALIDATORS[l](v) &&
  Object.values(v).every((x) => x !== null && !(isPlainObject(x) && Object.values(x).includes(null)));

export function applyLayerPatch<L extends WLayer>(
  layer: L,
  prior: Partial<C.SettingsValues>,
  patch: C.SettingsPatchFor<L>,
): Result<Partial<C.SettingsValues>, readonly SettingsError[]> {
  if (
    !Object.hasOwn(VALIDATORS, layer) ||
    !isStored(layer, prior) ||
    !isPlainObject(patch) ||
    !VALIDATORS[layer](patch)
  ) {
    return err([{ code: "invalid_layer", layer }]);
  }
  const next: Record<string, unknown> = clonePlain(prior);
  const errors: SettingsError[] = [];
  for (const [rk, rv] of Object.entries(patch)) {
    const k = rk as Key;
    if (C.settingsKeyMeta[k].merge === "union_deny") {
      const inc = isStrs(rv) ? rv : [];
      const drop = (isStrs(next[k]) ? next[k] : []).filter((x) => !inc.includes(x));
      if (drop.length > 0) errors.push({ code: "deny_entry_dropped", key: k, entries: drop });
      else next[k] = sortSet(inc);
    } else if (isTmpl(k) && isPlainObject(rv)) {
      const m: Record<string, unknown> = isPlainObject(next[k]) ? { ...next[k] } : {};
      for (const [id, mv] of Object.entries(rv))
        if (mv === null) delete m[id];
        else m[id] = clonePlain(mv);
      if (Object.keys(m).length === 0) delete next[k];
      else next[k] = m;
    } else if (rv === null) delete next[k];
    else next[k] = clonePlain(rv);
  }
  if (errors.length > 0) return err(errors);
  normSets(next);
  return isStored(layer, next)
    ? ok(deepFreeze(next as Partial<C.SettingsValues>))
    : err([{ code: "invalid_layer", layer }]);
}

type CLayer = {
  readonly layer: WLayer;
  readonly origin?: Origin;
  readonly revision: number;
  readonly values: Rec;
  readonly grants: Readonly<Record<string, C.Id>>;
};
const mkProv = (k: Key, w: LayerContribution): C.SettingsKeyProvenance =>
  clonePlain({
    layer: w.layer,
    revision: w.revision,
    mergeRule: C.settingsKeyMeta[k].merge,
    widenGate: C.settingsKeyMeta[k].widenGate,
    presetOrigin: w.presetOrigin,
    grantRef: w.grantRef,
  }) as C.SettingsKeyProvenance;
function grantOf(g: Readonly<Record<string, C.Id>>, k: Key, m?: string, rid?: string): C.Id | undefined {
  const mHit = m !== undefined ? (prop(g, `${k}:${m}`) ?? prop(g, `${k}.${m}`)) : undefined;
  const hit = mHit ?? (rid !== undefined ? prop(g, `policy.widen.${rid}`) : undefined) ?? prop(g, k);
  return typeof hit === "string" ? hit : undefined;
}
type Draft = { readonly [K in keyof LayerContribution]: LayerContribution[K] | undefined };
const contribution = (c: Draft): LayerContribution => clonePlain(c) as LayerContribution;

/** An adapter and its image are disabled together or not at all; an enabled pair is one the release promoted. */
function okProvider(cur: unknown, promoted: unknown): boolean {
  if (!isPlainObject(cur) || (cur.adapter === "disabled") !== (cur.image === "disabled")) return false;
  if (promoted === undefined) return true;
  if (!Array.isArray(promoted)) return false;
  if (promoted.some((d) => !isPlainObject(d) || d.adapter === "disabled" || d.image === "disabled")) return false;
  return cur.adapter === "disabled" || promoted.some((d) => deepSame(d, cur));
}
/** What a preset sets for a key; nothing for a key it does not cover. */
function presetValue(p: C.PolicyPreset, k: Key): unknown {
  if (k === "policy.hard_deny") return p.extraHardDeny.length > 0 ? sortSet(p.extraHardDeny) : undefined;
  return prop(p.policyValues, k) ?? prop(p.workSettingValues, k);
}
const notLooser = (k: C.OrderedSettingsKey, from: unknown, to: unknown): boolean =>
  ["equal", "tighter"].includes(C.compareSettings(k, from, to).relation);

/** What the file of a work type sets for a stage. It names the triggers differently and gives a percentage. */
function stageDefaults(stage: C.StageBinding | undefined): C.SettingsPatchFor<"stage"> | undefined {
  const lines = stage?.checkInTriggers;
  return (
    lines && {
      "check_in.triggers": {
        every_turns: lines.everyTurns,
        every_minutes: lines.everyMinutes,
        same_failure_repeats: lines.sameFailureRepeats,
        spend_fraction: lines.spendPercent / 100,
      },
    }
  );
}

export function resolve(inputs: ResolutionInputs): Result<Resolved, readonly SettingsError[]> {
  if (!isPlainObject(inputs) || !isPlainObject(inputs.host) || !isPlainObject(inputs.pack))
    return err([{ code: "invalid_input", detail: "inputs" }]);
  const errors: SettingsError[] = [];
  const need = (okC: boolean, detail: string) => {
    if (!okC) errors.push({ code: "invalid_input", detail });
  };
  const { host, pack } = inputs;
  const defRev = inputs.defaultsRevision ?? 0;
  const boundary = inputs.projectBoundary ?? [];
  const requiredRoles = inputs.requiredRoles ?? [];
  const hostValues = {
    "machine.providers.claude": host.providers?.claude,
    "machine.providers.codex": host.providers?.codex,
    "machine.providers.agy": host.providers?.agy,
    "machine.capabilities": isStrs(host.capabilities) ? sortSet(host.capabilities) : host.capabilities,
    "artifacts.root": host.artifactsRoot,
    "decide.local.endpoint": host.localDecisionEndpoint,
    "decide.local.model": host.localDecisionModel,
  };
  const presets = collectUnique(pack.presets, okPre, (p) => p.presetId);
  const workTypes = collectUnique(pack.workTypes ?? [], okWt, (w) => w.definition.typeId);
  const okProject = (k: Key, v: unknown): boolean => v === undefined || C.validateSettingsPatchForProject({ [k]: v });
  need(isRev(defRev), "defaultsRevision");
  need(C.validateSettingsPatchForMachine(hostValues), "host_defaults");
  need(host.promotedProviders === undefined || isPlainObject(host.promotedProviders), "host");
  need(C.validateCommonPackDefaults(pack.common) && C.checkRules(pack.common).length === 0, "pack_common");
  need(presets !== undefined, "pack_presets");
  need(
    pack.roles === undefined || (Array.isArray(pack.roles) && pack.roles.every(C.validateRoleDefinition)),
    "pack_roles",
  );
  need(workTypes !== undefined, "pack_work_types");
  need(pack.activeWorkType === undefined || okWt(pack.activeWorkType), "active_work_type");
  need(pack.activeRole === undefined || C.validateRoleDefinition(pack.activeRole), "active_role");
  need(pack.activeStage === undefined || C.validateStageBinding(pack.activeStage), "active_stage");
  need(okProject("decide.thresholds.{kind}", pack.decisionThresholds), "decisionThresholds");
  need(okProject("project.bindings.{role}", pack.bindings), "pack_bindings");
  need(isStrs(boundary) && okProject("project.boundary", sortSet(boundary)), "projectBoundary");
  need(isStrs(requiredRoles) && !requiredRoles.includes(""), "requiredRoles");

  const layers: CLayer[] = [];
  const add = (layer: WLayer, inp: unknown, origin?: Origin) => {
    if (inp === undefined) return;
    if (
      !isPlainObject(inp) ||
      Object.keys(inp).some((k) => k !== "revision" && k !== "values" && k !== "grants") ||
      !isRev(inp.revision) ||
      !isStored(layer, inp.values) ||
      !(inp.grants === undefined || (isPlainObject(inp.grants) && Object.values(inp.grants).every(C.validateId)))
    ) {
      errors.push({ code: "invalid_layer", layer });
      return;
    }
    const values: Record<string, unknown> = clonePlain(inp.values);
    normSets(values);
    layers.push(clonePlain({ layer, origin, revision: inp.revision, values, grants: inp.grants ?? {} }) as CLayer);
  };
  const raw: unknown = inputs.layers ?? {};
  if (!isPlainObject(raw) || Object.keys(raw).some((l) => !Object.hasOwn(VALIDATORS, l))) need(false, "layers");
  else {
    for (const l of C.SETTINGS_LAYERS) {
      if (l === "defaults") continue;
      const packValues =
        l === "work_type"
          ? pack.activeWorkType?.settingsDefaults
          : l === "stage"
            ? stageDefaults(pack.activeStage)
            : undefined;
      if (packValues && Object.keys(packValues).length > 0)
        add(l, { revision: defRev, values: packValues }, "pack_overlay");
      const inp = raw[l];
      if (l === "session" && isPlainObject(inp) && Object.keys(inp).every((k) => k === "item" || k === "run")) {
        add(l, inp.item, "session_item");
        add(l, inp.run, "session_run");
      } else add(l, inp);
    }
  }

  const defPre = presets?.get(pack.common?.defaultPolicyPreset);
  const supPre = presets?.get("supervised");
  need(Boolean(defPre && supPre && !defPre.widenRelativeToSupervised), "default_preset");
  if (errors.length > 0 || !workTypes || !presets || !defPre || !supPre) return err(errors);
  if (MANDATORY_FLOOR_IDS.some((id) => !pack.common.hardDenyFloor.includes(id)))
    return err([{ code: "floor_violation", key: "policy.hard_deny" }]);

  const caps: Record<string, number> = {};
  const vers: Record<string, string> = {};
  const migs: Record<string, "never" | "eligible_boundary"> = {};
  for (const [id, wt] of workTypes) {
    vers[id] = C.settingsMemberDefaults["project.work_types.{id}.pack_version"];
    migs[id] = C.settingsMemberDefaults["pack.work_type.{id}.migrate_in_flight"];
    for (const e of wt.definition.edges) if (e.cap !== undefined) caps[`${id}.${e.edgeId}`] = e.cap;
  }
  const layer1: Rec = clonePlain({
    ...C.settingsDefaults,
    ...Object.fromEntries(ALL_KEYS.filter(isTmpl).map((k) => [k, {}])),
    ...hostValues,
    "project.skills.source": pack.common.defaultSkillsSource,
    "project.trust.sources": sortSet(pack.common.defaultTrustSources),
    "policy.hard_deny": sortSet([...MANDATORY_FLOOR_IDS, ...pack.common.hardDenyFloor, ...defPre.extraHardDeny]),
    "project.boundary": sortSet(boundary),
    "session.skills": sortSet(pack.common.commonSkills),
    "session.tools": sortSet(pack.common.commonTools),
    "project.work_types.{id}.pack_version": vers,
    "pack.work_type.{id}.migrate_in_flight": migs,
    "work_type.{id}.loop_caps.{edge}": caps,
    "project.bindings.{role}": pack.bindings ?? {},
    "decide.thresholds.{kind}": pack.decisionThresholds ?? {},
    "policy.preset": defPre.presetId,
    ...defPre.policyValues,
    ...defPre.workSettingValues,
  });

  const pLayer = layers.find((l) => l.layer === "project");
  const pVals: Partial<C.SettingsValues> = pLayer?.values ?? {};
  const deltas = new Map<string, { readonly ruleId: string; readonly delta: C.PolicyWidenDelta }>();
  for (const [ruleId, delta] of Object.entries(pVals["policy.widen.{ruleId}"] ?? {})) {
    if (deltas.has(delta.targetKey)) errors.push({ code: "duplicate_widen_target", key: delta.targetKey, ruleId });
    else deltas.set(delta.targetKey, { ruleId, delta });
  }

  // Each layer that names a preset sets that preset's values too, so the strictest of every choice holds per key.
  const chosen = new Map<CLayer, C.PolicyPreset>();
  const widenedTo = deltas.get("policy.preset")?.delta.toValue;
  for (const l of layers) {
    const id = (l === pLayer ? widenedTo : undefined) ?? l.values["policy.preset"];
    const preset = presets.get(id as C.PolicyPreset["presetId"]);
    if (preset) chosen.set(l, preset);
    else if (id !== undefined) return err([...errors, { code: "invalid_input", detail: "selected_preset" }]);
  }
  const pPre = pLayer && chosen.get(pLayer);
  // A widened preset replaces the pack's default; what it loosens past supervised still needs its own delta.
  const basePre = widenedTo === undefined || !pPre ? defPre : pPre;
  const floorPre = basePre.widenRelativeToSupervised ? supPre : basePre;

  for (const key of ALL_KEYS) {
    if (!C.isWidenableSettingsKey(key)) continue;
    const set = pPre && presetValue(pPre, key);
    const start = presetValue(floorPre, key) ?? layer1[key];
    const met = C.compareSettings(key, start, (widenedTo === undefined ? set : undefined) ?? start);
    if (met.conflict !== undefined) {
      errors.push({ code: met.conflict, key });
      continue;
    }
    const base = met.meet;
    const de = deltas.get(key);
    const direct = pVals[key];
    if (de) {
      const { ruleId, delta } = de;
      if (C.compareSettings(key, base, delta.fromBaseline).relation !== "equal")
        errors.push({ code: "widen_baseline_mismatch", key, ruleId });
      else if (!["looser", "incomparable"].includes(C.compareSettings(key, base, delta.toValue).relation))
        errors.push({ code: "widen_not_strictly_wider", key, ruleId });
      if (direct !== undefined && C.compareSettings(key, direct, delta.toValue).relation !== "equal")
        errors.push({ code: "conflicting_direct_edit", key });
    } else {
      const next = direct ?? (widenedTo === undefined ? undefined : set);
      if (next !== undefined && !notLooser(key, base, next)) errors.push({ code: "loosened_without_widen", key });
    }
  }
  if (errors.length > 0) return err(errors);

  const packSets = (k: Key): readonly LayerContribution[] => {
    const [wt, role, stage] = [pack.activeWorkType, pack.activeRole, pack.activeStage];
    const sets =
      k === "session.skills"
        ? ([
            ["work_type", wt?.workTypeSkills],
            ["role", role?.skills],
            ["stage", stage?.skills],
          ] as const)
        : ([
            ["work_type", wt?.workTypeTools],
            ["role", role?.tools],
            ["stage", stage?.tools],
          ] as const);
    return sets.flatMap(([layer, xs]) =>
      xs?.length ? [contribution({ layer, revision: defRev, value: sortSet(xs), origin: "pack_overlay" })] : [],
    );
  };
  /** Every layer's say on a key or map member, lowest layer first. */
  const said = (k: Key, m?: string): readonly LayerContribution[] =>
    layers.flatMap((l) => {
      const { layer, origin, revision } = l;
      const preset = m === undefined ? chosen.get(l) : undefined;
      const fromPreset = preset && presetValue(preset, k);
      const map = prop(l.values, k);
      const value = m === undefined ? map : isPlainObject(map) ? own(map, m) : undefined;
      const de = l === pLayer && m === undefined ? deltas.get(k) : undefined;
      const rid = de?.ruleId ?? (k === "policy.widen.{ruleId}" ? m : undefined);
      const grantRef = grantOf(l.grants, k, m, rid);
      return [
        ...(fromPreset === undefined
          ? []
          : [contribution({ layer, revision, value: fromPreset, presetOrigin: preset?.presetId })]),
        ...(value === undefined || de ? [] : [contribution({ layer, origin, revision, value, grantRef })]),
        ...(de ? [contribution({ layer, revision, value: de.delta.toValue, grantRef, widenRuleId: de.ruleId })] : []),
      ];
    });
  type Settled = {
    readonly value: unknown;
    readonly winner: LayerContribution;
    readonly all: readonly LayerContribution[];
  };
  const settle = (key: Key, m?: string): Settled | undefined => {
    const { merge } = C.settingsKeyMeta[key];
    const shipped = m === undefined ? layer1[key] : own(layer1[key] as Rec, m);
    const inPreset = m === undefined && presetValue(defPre, key) !== undefined;
    const seed = contribution({
      layer: "defaults",
      revision: defRev,
      value: shipped,
      presetOrigin: inPreset ? defPre.presetId : undefined,
    });
    const layered = said(key, m);
    const all = [
      ...(shipped === undefined ? [] : [seed]),
      ...(merge === "set_union_minus_deny" ? [...packSets(key), ...layered].sort(byLayer) : layered),
    ];
    const last = all.at(-1);
    if (!last) return undefined;
    if (merge === "union_deny" || merge === "set_union_minus_deny") {
      const kind = key === "session.skills" ? "skill" : "tool";
      const list = sortSet(all.flatMap((c) => (isStrs(c.value) ? c.value : [])));
      const value = merge === "union_deny" ? list : list.filter((x) => !denied.has(`${kind}:${x}`));
      return { value, winner: last, all };
    }
    if (!C.isOrderedSettingsKey(key)) return { value: clonePlain(last.value), winner: last, all };

    const widened = m === undefined && deltas.has(key);
    // A delta replaces what the project held before; a policy or preset default bounds every layer until widened, and
    // any other default only fills in for layers that say nothing.
    const low = layered.filter(
      (c) => !aboveProj(c.layer) && !(widened && c.layer === "project" && c.widenRuleId === undefined),
    );
    const bounds =
      m === undefined && (inPreset || C.isWidenableSettingsKey(key))
        ? !widened && !(inPreset && widenedTo !== undefined)
        : low.length === 0;
    const base = bounds && shipped !== undefined ? [seed, ...low] : low;
    const ops = [...base, ...layered.filter((c) => aboveProj(c.layer))];
    let cur = ops[0]?.value;
    for (const [i, op] of ops.entries()) {
      const c = C.compareSettings(key, cur, op.value);
      if (c.conflict !== undefined) {
        errors.push({ code: c.conflict, key });
        return undefined;
      }
      if (i >= base.length && !notLooser(key, cur, op.value)) {
        errors.push({ code: "loosened_above_project", key, layer: op.layer });
        return undefined;
      }
      cur = c.meet;
    }
    const winner = ops.findLast((c) => C.compareSettings(key, c.value, cur).relation === "equal") ?? last;
    return { value: clonePlain(cur), winner, all };
  };

  const denied: ReadonlySet<unknown> = new Set(settle("policy.hard_deny")?.value as readonly string[]);
  const values: Record<string, unknown> = {};
  const provenance: Record<string, unknown> = {};
  const contributions: Record<string, readonly LayerContribution[]> = {};
  for (const key of ALL_KEYS) {
    const maps = isTmpl(key) ? [layer1[key], ...layers.map((l) => l.values[key])].filter(isPlainObject) : undefined;
    const into: Record<string, unknown> = maps ? {} : values;
    const from: Record<string, unknown> = maps ? {} : provenance;
    for (const m of maps ? sortSet(maps.flatMap((x) => Object.keys(x))) : [undefined]) {
      const r = settle(key, m);
      if (!r) continue;
      into[m ?? key] = r.value;
      from[m ?? key] = mkProv(key, r.winner);
      contributions[pathId(key, m)] = r.all;
    }
    if (maps) Object.assign(values, { [key]: into });
    if (maps) Object.assign(provenance, { [key]: from });
  }
  if (errors.length > 0) return err(errors);
  normSets(values);

  const hostProviders = {
    claude: values["machine.providers.claude"],
    codex: values["machine.providers.codex"],
    agy: values["machine.providers.agy"],
  } as HostProviderMap;
  for (const [provider, chosen] of Object.entries(hostProviders))
    if (!okProvider(chosen, host.promotedProviders?.[provider]))
      errors.push({ code: "invalid_host_provider", provider });
  if (errors.length > 0) return err(errors);

  const key = "project.bindings.{role}";
  const chains = {
    profiles: values["user.model_profiles.{id}"] as C.SettingsValues["user.model_profiles.{id}"],
    roles: pack.roles,
    hostProviders,
  };
  // Above the project each layer narrows what the layers below it left; only the pack's own defaults bind a new role.
  let bindings = layer1[key] as RoleBindingMap;
  for (const l of layers) {
    const said = (l.values[key] ?? {}) as RoleBindingMap;
    const below = bindings;
    bindings = { ...below, ...said };
    if (!aboveProj(l.layer)) continue;
    for (const [role, b] of Object.entries(said)) {
      const from = own(below, role)?.distinct_provider_from;
      if (from !== undefined) bindings = { ...bindings, [role]: { distinct_provider_from: from, ...b } };
    }
    const projectBindings = l.origin === "pack_overlay" ? { ...said, ...below } : below;
    const step = validateBindingChains({ ...chains, bindings, requiredRoles: [], projectBindings });
    if (!step.ok) return err([{ code: "binding_invalid", error: step.error }]);
  }
  values[key] = bindings;
  const bc = validateBindingChains({ ...chains, bindings, requiredRoles });
  if (!bc.ok) return err([{ code: "binding_invalid", error: bc.error }]);
  for (const c of C.settingsConstraints as readonly { readonly key: Key; readonly atLeast: Key }[])
    if (!["equal", "looser"].includes(C.compareDurations(values[c.atLeast], values[c.key]).relation))
      errors.push({ code: "constraint_violated", key: c.key, atLeast: c.atLeast });
  if (errors.length > 0) return err(errors);
  if (!C.validateSettingsValues(values) || !C.validateSettingsProvenance(provenance))
    return err([{ code: "invalid_input", detail: "resolved_contract_validation" }]);
  return ok(deepFreeze({ values, provenance, contributions }));
}

type Snapshot = Pick<Resolved, "values" | "provenance">;

/** Setup may have deferred a new installation. Only its denials apply to this change. */
export function resolveQuestionChange(
  snapshot: Snapshot,
  { project, user }: { project: LayerInput<"project">; user: LayerInput<"user"> },
  { common, presets }: PackDefaultsInput,
  removals: readonly string[],
): Result<Snapshot, "invalid_input" | "pack_denied" | "user_denied"> {
  const deny = "policy.hard_deny";
  const { values } = snapshot;
  const names = (kind: "skill" | "tool") =>
    removals.filter((entry) => entry.startsWith(`${kind}:`)).map((entry) => entry.slice(kind.length + 1));
  const [skills, tools] = [names("skill"), names("tool")];
  if (
    !removals.every((entry) => project.values[deny]?.includes(entry) && values[deny].includes(entry)) ||
    skills.some((name) => values["session.skills"].includes(name)) ||
    tools.some((name) => values["session.tools"].includes(name))
  )
    return err("invalid_input");
  const denies = (entries: readonly string[] = []) => removals.some((entry) => entries.includes(entry));
  if (denies(user.values[deny])) return err("user_denied");

  // A union records its last contributor, not the source of each entry. Require a direct project
  // contribution and check the installed floor and every applicable preset for a second denial.
  const source = snapshot.provenance[deny];
  const installed = collectUnique(presets, okPre, (p) => p.presetId);
  if (
    !installed ||
    !C.validateCommonPackDefaults(common) ||
    C.checkRules(common).length ||
    MANDATORY_FLOOR_IDS.some((id) => !common.hardDenyFloor.includes(id) || !values[deny].includes(id))
  )
    return err("invalid_input");
  if (source.layer !== "project" || source.presetOrigin !== undefined || denies(common.hardDenyFloor))
    return err("pack_denied");
  const widened = Object.values(values["policy.widen.{ruleId}"]).find((delta) => delta.targetKey === "policy.preset");
  const selected = [
    common.defaultPolicyPreset,
    user.values["policy.preset"],
    widened?.toValue ?? project.values["policy.preset"],
  ];
  for (const id of selected) {
    if (!id) continue;
    const preset = installed.get(id);
    if (!preset) return err("invalid_input");
    if (denies(preset.extraHardDeny)) return err("pack_denied");
  }

  // Even unchanged keys and individual map members now come from the next project revision.
  const provenance = clonePlain(snapshot.provenance);
  for (const key of ALL_KEYS) {
    const entries = isTmpl(key) ? Object.values(provenance[key]) : [provenance[key]];
    for (const entry of entries) {
      if (entry.layer !== "project") continue;
      if (entry.revision !== project.revision) return err("invalid_input");
      entry.revision++;
    }
  }
  const released = (key: "session.skills" | "session.tools", freed: readonly string[]) =>
    sortSet([
      ...values[key],
      ...freed.filter((name) => project.values[key]?.includes(name) || user.values[key]?.includes(name)),
    ]);
  return ok({
    values: {
      ...values,
      [deny]: values[deny].filter((entry) => !removals.includes(entry)),
      "session.skills": released("session.skills", skills),
      "session.tools": released("session.tools", tools),
    },
    provenance,
  });
}

function normVal<T>(k: Key, v: T): T {
  if (v === undefined) return v;
  const b: Record<string, unknown> = { [k]: clonePlain(v) };
  normSets(b);
  return b[k] as T;
}
function classify(
  k: Key,
  prev: unknown,
  next: unknown,
  after: C.SettingsValues,
): { readonly direction: ChangeDirection; readonly applyPoints: readonly C.SettingsApplyPoint[] } {
  const meta: C.SettingsKeyMeta = C.settingsKeyMeta[k];
  if (meta.merge === "union_deny") {
    const p = isStrs(prev) ? prev : [];
    const n = isStrs(next) ? next : [];
    const d = p.some((x) => !n.includes(x));
    const a = n.some((x) => !p.includes(x));
    const tighten = "tighten" in meta.apply ? meta.apply.tighten : [meta.apply.at];
    const loosen = "loosen" in meta.apply ? (meta.apply.loosen ?? tighten) : tighten;
    return {
      direction: d && a ? "mixed" : d ? "loosen" : "tighten",
      applyPoints: d && a ? [...new Set([...tighten, ...loosen])] : [...(d ? loosen : tighten)],
    };
  }
  if (C.isOrderedSettingsKey(k) && "tighten" in meta.apply) {
    const t = meta.apply.tighten;
    const l = meta.apply.loosen ?? t;
    const c =
      prev === undefined ? "tighter" : next === undefined ? "looser" : C.compareSettings(k, prev, next).relation;
    if (c === "tighter") return { direction: "tighten", applyPoints: [...t] };
    if (c === "looser") return { direction: "loosen", applyPoints: [...l] };
    return c === "mixed" || c === "incomparable"
      ? { direction: "mixed", applyPoints: [...new Set([...t, ...l])] }
      : { direction: "unordered", applyPoints: [...l] };
  }
  return {
    direction: "unordered",
    applyPoints: [C.settingsApplyPoint(k, after) ?? ("at" in meta.apply ? meta.apply.at : "next_session")],
  };
}

export function diff(before: Pick<Resolved, "values">, after: Pick<Resolved, "values">): readonly KeyChange[] {
  const out: KeyChange[] = [];
  const push = (path: unknown, pv: unknown, nv: unknown, k: Key) => {
    if (!deepSame(pv, nv))
      out.push({
        path,
        previous: clonePlain(pv),
        next: clonePlain(nv),
        ...classify(k, pv, nv, after.values),
      } as KeyChange);
  };
  for (const k of ALL_KEYS) {
    if (isTmpl(k)) {
      const pm = normVal(k, before.values[k]) as Rec;
      const nm = normVal(k, after.values[k]) as Rec;
      for (const m of sortSet([...Object.keys(pm), ...Object.keys(nm)]))
        push(
          { key: k, member: m },
          Object.hasOwn(pm, m) ? pm[m] : undefined,
          Object.hasOwn(nm, m) ? nm[m] : undefined,
          k,
        );
    } else push({ key: k }, normVal(k, before.values[k]), normVal(k, after.values[k]), k);
  }
  return deepFreeze(out);
}

export function explain(resolved: Resolved, path: KeyPath): Explanation {
  if (!isPlainObject(path) || typeof path.key !== "string" || !Object.hasOwn(C.settingsKeyMeta, path.key)) {
    throw new TypeError("unknown settings key");
  }
  const { key } = path;
  const meta: C.SettingsKeyMeta = C.settingsKeyMeta[key];
  const apply: Explanation["apply"] =
    "at" in meta.apply ? (C.settingsApplyPoint(key, resolved.values) ?? meta.apply.at) : clonePlain(meta.apply);
  const m = "member" in path ? path.member : undefined;
  const cs = resolved.contributions[pathId(key, m)] ?? [];
  const mv = isTmpl(key) ? (resolved.values[key] as Rec) : undefined;
  const present = mv === undefined || (m !== undefined && Object.hasOwn(mv, m));
  const value = !present ? undefined : mv !== undefined && m !== undefined ? mv[m] : resolved.values[key];
  const provenance = !present
    ? undefined
    : mv !== undefined && m !== undefined
      ? (resolved.provenance[key] as Readonly<Record<string, C.SettingsKeyProvenance>>)[m]
      : (resolved.provenance[key] as C.SettingsKeyProvenance);
  const overridden =
    !present || cs.length <= 1
      ? []
      : meta.merge === "override"
        ? cs.slice(0, -1)
        : C.isOrderedSettingsKey(key)
          ? cs.filter((c) => C.compareSettings(key, c.value, value).relation !== "equal")
          : [];
  const expiresAt = Object.values(resolved.values["policy.widen.{ruleId}"]).find((d) => d.targetKey === key)?.expiresAt;
  const fallback =
    !present && Object.hasOwn(C.settingsMemberDefaults, key) ? prop(C.settingsMemberDefaults, key) : undefined;
  const notes: Explanation["notes"] =
    key === "project.ship_gate.policy" && value === "two_way_auto" ? ["auto_ship_unavailable"] : [];
  return deepFreeze(
    clonePlain({
      path,
      present,
      value,
      provenance,
      contributors: cs,
      overridden,
      apply,
      widenGate: meta.widenGate,
      fallback,
      expiresAt,
      notes,
    }) as Explanation,
  );
}
