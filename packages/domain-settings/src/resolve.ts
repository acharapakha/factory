import type {
  CommonPackDefaults,
  Id,
  Instant,
  PolicyPreset,
  PolicyWidenDelta,
  RoleDefinition,
  SettingsApplyPoint,
  SettingsKey,
  SettingsKeyMeta,
  SettingsKeyProvenance,
  SettingsLayer,
  SettingsMemberValue,
  SettingsPatchFor,
  SettingsPathStep,
  SettingsProvenance,
  SettingsValues,
  StageBinding,
  TemplateSettingsKey,
  WidenablePolicyKey,
  WorkTypePackEntry,
  WritableSettingsLayer,
} from "@acharapakha/factory-contracts";
import {
  checkRules,
  SETTINGS_LAYERS,
  settingsApplyPoint,
  settingsConstraints,
  settingsDefaults,
  settingsKeyMeta,
  settingsMemberDefaults,
  settingsSetPaths,
  validateCommonPackDefaults,
  validateId,
  validatePolicyPreset,
  validateRoleDefinition,
  validateSettingsPatchForMachine,
  validateSettingsPatchForProject,
  validateSettingsPatchForRole,
  validateSettingsPatchForSession,
  validateSettingsPatchForStage,
  validateSettingsPatchForUser,
  validateSettingsPatchForWorkType,
  validateSettingsProvenance,
  validateSettingsValues,
  validateStageBinding,
  validateWorkTypePackEntry,
} from "@acharapakha/factory-contracts";
import { err, ok, type Result } from "@acharapakha/factory-kernel";
import {
  type BindingError,
  enabledHostProviders,
  type HostProviderMap,
  isPlainObject,
  type RoleBindingMap,
  validateBindingChains,
} from "./bindings.ts";
import {
  compareOrderedValue,
  isOrderedKey,
  meetOrderedValue,
  type OrderedSettingsKey,
  parseDuration,
} from "./compare.ts";
import type { ProviderId } from "./revision.ts";

export type FixedSettingsKey = Exclude<SettingsKey, TemplateSettingsKey>;

export interface LayerInput<L extends WritableSettingsLayer = WritableSettingsLayer> {
  readonly revision: number;
  readonly values: SettingsPatchFor<L>;
  readonly grants?: Readonly<Record<string, Id>>;
}

export interface HostDefaultsInput {
  readonly providers: HostProviderMap;
  readonly capabilities: readonly string[];
  readonly artifactsRoot: string;
  readonly localDecisionEndpoint: string;
  readonly localDecisionModel: string;
  readonly promotedProviders?: Readonly<
    Partial<Record<ProviderId, readonly { readonly adapter: string; readonly image: string }[]>>
  >;
}

export interface PackDefaultsInput {
  readonly common: CommonPackDefaults;
  readonly presets: readonly PolicyPreset[];
  readonly roles?: readonly RoleDefinition[];
  readonly workTypes?: readonly WorkTypePackEntry[];
  readonly activeWorkType?: WorkTypePackEntry;
  readonly activeRole?: RoleDefinition;
  readonly activeStage?: StageBinding;
  readonly decisionThresholds?: Readonly<Record<string, number>>;
  readonly bindings?: RoleBindingMap;
}

export interface SessionOverridesInput {
  readonly item?: LayerInput<"session">;
  readonly run?: LayerInput<"session">;
}

export interface ResolutionInputs {
  readonly defaultsRevision?: number;
  readonly host: HostDefaultsInput;
  readonly pack: PackDefaultsInput;
  readonly projectBoundary?: readonly Id[];
  readonly requiredRoles?: readonly string[];
  readonly layers?: {
    readonly machine?: LayerInput<"machine">;
    readonly user?: LayerInput<"user">;
    readonly project?: LayerInput<"project">;
    readonly work_type?: LayerInput<"work_type">;
    readonly role?: LayerInput<"role">;
    readonly stage?: LayerInput<"stage">;
    readonly session?: LayerInput<"session"> | SessionOverridesInput;
  };
}

export interface LayerContribution {
  readonly layer: SettingsLayer;
  readonly origin?: "session_item" | "session_run" | "pack_overlay";
  readonly revision: number;
  readonly value: unknown;
  readonly presetOrigin?: Id;
  readonly widenRuleId?: string;
  readonly grantRef?: Id;
}

export interface Resolved {
  readonly values: SettingsValues;
  readonly provenance: SettingsProvenance;
  readonly contributions: Readonly<Record<string, readonly LayerContribution[]>>;
}

export type SettingsError =
  | { readonly code: "invalid_input"; readonly detail: string }
  | { readonly code: "invalid_host_provider"; readonly provider: ProviderId }
  | { readonly code: "invalid_layer"; readonly layer: SettingsLayer }
  | { readonly code: "deny_entry_dropped"; readonly key: SettingsKey; readonly entries: readonly string[] }
  | { readonly code: "loosened_without_widen"; readonly key: SettingsKey }
  | { readonly code: "duplicate_widen_target"; readonly key: SettingsKey; readonly ruleId: string }
  | { readonly code: "widen_baseline_mismatch"; readonly key: SettingsKey; readonly ruleId: string }
  | { readonly code: "widen_not_strictly_wider"; readonly key: SettingsKey; readonly ruleId: string }
  | { readonly code: "conflicting_direct_edit"; readonly key: SettingsKey }
  | { readonly code: "loosened_above_project"; readonly key: SettingsKey; readonly layer: SettingsLayer }
  | { readonly code: "duration_conflict"; readonly key: SettingsKey }
  | { readonly code: "unit_conflict"; readonly key: SettingsKey }
  | { readonly code: "floor_violation"; readonly key: SettingsKey }
  | { readonly code: "constraint_violated"; readonly key: SettingsKey; readonly atLeast: SettingsKey }
  | { readonly code: "binding_invalid"; readonly error: BindingError };

export type KeyPath =
  | { readonly [K in FixedSettingsKey]: { readonly key: K } }[FixedSettingsKey]
  | {
      readonly [K in TemplateSettingsKey]: {
        readonly key: K;
        readonly member: keyof SettingsValues[K] & string;
      };
    }[TemplateSettingsKey];

export type ChangeDirection = "tighten" | "loosen" | "mixed" | "unordered";

export type KeyChange =
  | {
      readonly [K in FixedSettingsKey]: {
        readonly path: { readonly key: K };
        readonly previous: SettingsValues[K];
        readonly next: SettingsValues[K];
        readonly direction: ChangeDirection;
        readonly applyPoints: readonly SettingsApplyPoint[];
      };
    }[FixedSettingsKey]
  | {
      readonly [K in TemplateSettingsKey]: {
        readonly path: { readonly key: K; readonly member: keyof SettingsValues[K] & string };
        readonly previous: SettingsMemberValue<K> | undefined;
        readonly next: SettingsMemberValue<K> | undefined;
        readonly direction: ChangeDirection;
        readonly applyPoints: readonly SettingsApplyPoint[];
      };
    }[TemplateSettingsKey];

export type ExplainNote = "auto_ship_unavailable";

export interface Explanation {
  readonly path: KeyPath;
  readonly present: boolean;
  readonly value: unknown;
  readonly provenance?: SettingsKeyProvenance;
  readonly contributors: readonly LayerContribution[];
  readonly overridden: readonly LayerContribution[];
  readonly apply:
    | SettingsApplyPoint
    | { readonly tighten: readonly SettingsApplyPoint[]; readonly loosen?: readonly SettingsApplyPoint[] };
  readonly widenGate: SettingsKeyMeta["widenGate"];
  readonly fallback?: unknown;
  readonly expiresAt?: Instant;
  readonly notes: readonly ExplainNote[];
}

export const MANDATORY_FLOOR_IDS: readonly Id[] = [
  "agent_config_write",
  "agent_policy_modify",
  "agent_hook_modify",
  "agent_evaluator_modify",
  "poc_merge_to_protected",
  "unamended_contract_test_edit",
  "tool:lease_force_release",
  "tool:resource_register",
];

const TEMPLATE_KEYS: ReadonlySet<string> = new Set<TemplateSettingsKey>([
  "project.work_types.{id}.pack_version",
  "pack.work_type.{id}.migrate_in_flight",
  "promotion.strategy.{kind}",
  "work_type.{id}.loop_caps.{edge}",
  "user.model_profiles.{id}",
  "project.bindings.{role}",
  "decide.chains.{kind}",
  "decide.thresholds.{kind}",
  "policy.widen.{ruleId}",
]);

const WIDENABLE_KEYS: readonly WidenablePolicyKey[] = [
  "policy.preset",
  "policy.approval.t2_quorum_allowed",
  "approvals.approver",
  "project.ship_gate.policy",
  "project.boundary",
  "project.trust.sources",
  "taint.pinned_dependencies",
  "ci.tainted_mode",
  "project.ci.runners",
  "research.sensitive_web",
  "research.release.max_bytes",
  "research.trusted_origins",
  "policy.research.mode",
  "project.knowledge.shared_scopes",
];

const LAYER_VALIDATORS: { readonly [L in WritableSettingsLayer]: (value: unknown) => boolean } = {
  machine: validateSettingsPatchForMachine,
  user: validateSettingsPatchForUser,
  project: validateSettingsPatchForProject,
  work_type: validateSettingsPatchForWorkType,
  role: validateSettingsPatchForRole,
  stage: validateSettingsPatchForStage,
  session: validateSettingsPatchForSession,
};

const ALL_KEYS = Object.keys(settingsKeyMeta).filter((k): k is SettingsKey => Object.hasOwn(settingsKeyMeta, k));
const isTemplateKey = (k: SettingsKey): k is TemplateSettingsKey => TEMPLATE_KEYS.has(k);
const isWidenableKey = (k: SettingsKey): k is WidenablePolicyKey => WIDENABLE_KEYS.some((w) => w === k);
const readProp = (o: object, k: string): unknown => (Object.hasOwn(o, k) ? Reflect.get(o, k) : undefined);
const isNonNegInt = (v: unknown): v is number => typeof v === "number" && Number.isSafeInteger(v) && v >= 0;

export function deepFreeze<T>(value: T): T {
  if (typeof value === "object" && value !== null) {
    for (const child of Object.values(value)) deepFreeze(child);
    Object.freeze(value);
  }
  return value;
}

export function clonePlain<T>(value: T): T {
  if (Array.isArray(value)) return value.map((v: unknown) => clonePlain(v)) as T;
  if (isPlainObject(value)) {
    return Object.fromEntries(
      Object.entries(value)
        .filter(([, v]) => v !== undefined)
        .map(([k, v]) => [k, clonePlain(v)]),
    ) as T;
  }
  return value;
}

function normalizeAtPath(node: unknown, steps: readonly SettingsPathStep[]): unknown {
  const [step, ...rest] = steps;
  if (step === undefined) {
    return Array.isArray(node) && node.every((x) => typeof x === "string") ? [...new Set(node)].sort() : node;
  }
  if (typeof step === "string") {
    if (!isPlainObject(node) || !Object.hasOwn(node, step)) return node;
    return { ...node, [step]: normalizeAtPath(readProp(node, step), rest) };
  }
  if ("map" in step) {
    if (!isPlainObject(node)) return node;
    return Object.fromEntries(Object.entries(node).map(([k, v]) => [k, normalizeAtPath(v, rest)]));
  }
  if ("items" in step) {
    return Array.isArray(node) ? node.map((v: unknown) => normalizeAtPath(v, rest)) : node;
  }
  if (!isPlainObject(node) || readProp(node, step.when) !== step.equals) return node;
  return normalizeAtPath(node, rest);
}

function normalizeDeclaredSets(values: Record<string, unknown>): void {
  for (const [key, ...steps] of settingsSetPaths) {
    if (Object.hasOwn(values, key)) values[key] = normalizeAtPath(values[key], steps);
  }
}

function isStoredLayerValues(
  layer: WritableSettingsLayer,
  values: unknown,
): values is Readonly<Record<string, unknown>> {
  if (!isPlainObject(values) || !LAYER_VALIDATORS[layer](values)) return false;
  return Object.values(values).every((v) => v !== null && !(isPlainObject(v) && Object.values(v).includes(null)));
}

/** Applies one layer's patch (including scalar and single-member unsets) and validates the stored post-image. */
export function applyLayerPatch<L extends WritableSettingsLayer>(
  layer: L,
  prior: Partial<SettingsValues>,
  patch: SettingsPatchFor<L>,
): Result<Partial<SettingsValues>, readonly SettingsError[]> {
  if (!Object.hasOwn(LAYER_VALIDATORS, layer)) return err([{ code: "invalid_layer", layer }]);
  if (!isStoredLayerValues(layer, prior) || !isPlainObject(patch) || !LAYER_VALIDATORS[layer](patch)) {
    return err([{ code: "invalid_layer", layer }]);
  }
  const next: Record<string, unknown> = clonePlain(prior);
  const errors: SettingsError[] = [];

  for (const [rawKey, rawVal] of Object.entries(patch)) {
    if (!Object.hasOwn(settingsKeyMeta, rawKey)) {
      errors.push({ code: "invalid_layer", layer });
      continue;
    }
    const key = rawKey as SettingsKey;
    const meta = settingsKeyMeta[key];
    if (meta.merge === "union_deny") {
      if (!Array.isArray(rawVal)) {
        errors.push({ code: "floor_violation", key });
        continue;
      }
      const held = Array.isArray(next[key]) ? (next[key] as readonly string[]) : [];
      const incoming = rawVal.filter((x): x is string => typeof x === "string");
      const dropped = held.filter((x) => !incoming.includes(x));
      if (dropped.length > 0) {
        errors.push({ code: "deny_entry_dropped", key, entries: dropped });
        continue;
      }
      next[key] = [...new Set(incoming)].sort();
      continue;
    }
    if (isTemplateKey(key)) {
      if (!isPlainObject(rawVal)) {
        errors.push({ code: "invalid_layer", layer });
        continue;
      }
      const map: Record<string, unknown> = isPlainObject(next[key]) ? { ...next[key] } : {};
      for (const [member, memberVal] of Object.entries(rawVal)) {
        if (memberVal === null) delete map[member];
        else map[member] = clonePlain(memberVal);
      }
      if (Object.keys(map).length === 0) delete next[key];
      else next[key] = map;
      continue;
    }
    if (rawVal === null) delete next[key];
    else next[key] = clonePlain(rawVal);
  }

  if (errors.length > 0) return err(errors);
  normalizeDeclaredSets(next);
  if (!isStoredLayerValues(layer, next)) return err([{ code: "invalid_layer", layer }]);
  return ok(deepFreeze(next as Partial<SettingsValues>));
}

interface CheckedLayer {
  readonly layer: WritableSettingsLayer;
  readonly origin?: "session_item" | "session_run" | "pack_overlay";
  readonly revision: number;
  readonly values: Readonly<Record<string, unknown>>;
  readonly grants: Readonly<Record<string, Id>>;
}

function checkGrants(grants: unknown): grants is Readonly<Record<string, Id>> {
  return grants === undefined || (isPlainObject(grants) && Object.values(grants).every(validateId));
}

function extractLayers(inputs: ResolutionInputs, defaultsRev: number, errors: SettingsError[]): CheckedLayer[] {
  const out: CheckedLayer[] = [];
  const rawLayers = inputs.layers ?? {};
  if (!isPlainObject(rawLayers)) {
    errors.push({ code: "invalid_input", detail: "layers" });
    return out;
  }
  const add = (layer: WritableSettingsLayer, input: unknown, origin?: "session_item" | "session_run"): void => {
    if (input === undefined) return;
    if (!isPlainObject(input) || !isNonNegInt(input.revision) || !checkGrants(input.grants)) {
      errors.push({ code: "invalid_layer", layer });
      return;
    }
    if (!isStoredLayerValues(layer, input.values)) {
      errors.push({ code: "invalid_layer", layer });
      return;
    }
    const copy: Record<string, unknown> = clonePlain(input.values);
    normalizeDeclaredSets(copy);
    out.push({
      layer,
      ...(origin !== undefined ? { origin } : {}),
      revision: input.revision,
      values: copy,
      grants: input.grants ?? {},
    });
  };

  add("machine", rawLayers.machine);
  add("user", rawLayers.user);
  add("project", rawLayers.project);

  const packWtDefaults = inputs.pack.activeWorkType?.settingsDefaults;
  if (packWtDefaults !== undefined && Object.keys(packWtDefaults).length > 0) {
    if (!isStoredLayerValues("work_type", packWtDefaults)) {
      errors.push({ code: "invalid_layer", layer: "work_type" });
    } else {
      const copy: Record<string, unknown> = clonePlain(packWtDefaults);
      normalizeDeclaredSets(copy);
      out.push({ layer: "work_type", origin: "pack_overlay", revision: defaultsRev, values: copy, grants: {} });
    }
  }
  add("work_type", rawLayers.work_type);
  add("role", rawLayers.role);
  add("stage", rawLayers.stage);

  const sess = rawLayers.session;
  if (sess !== undefined) {
    if (!isPlainObject(sess)) {
      errors.push({ code: "invalid_layer", layer: "session" });
    } else if ("values" in sess || "revision" in sess) {
      add("session", sess);
    } else {
      const extraKeys = Object.keys(sess).some((k) => k !== "item" && k !== "run");
      if (extraKeys) errors.push({ code: "invalid_layer", layer: "session" });
      else {
        add("session", sess.item, "session_item");
        add("session", sess.run, "session_run");
      }
    }
  }
  return out;
}

function makeProvenance(key: SettingsKey, winner: LayerContribution): SettingsKeyProvenance {
  const meta = settingsKeyMeta[key];
  return {
    layer: winner.layer,
    revision: winner.revision,
    mergeRule: meta.merge,
    widenGate: meta.widenGate,
    ...(winner.presetOrigin !== undefined ? { presetOrigin: winner.presetOrigin } : {}),
    ...(winner.grantRef !== undefined ? { grantRef: winner.grantRef } : {}),
  };
}

const pathIdOf = (key: SettingsKey, member?: string): string => (member === undefined ? key : `${key}\0${member}`);

function grantFor(
  grants: Readonly<Record<string, Id>>,
  key: SettingsKey,
  member?: string,
  ruleId?: string,
): Id | undefined {
  if (member !== undefined) {
    const byMember = readProp(grants, `${key}:${member}`) ?? readProp(grants, `${key}.${member}`);
    if (typeof byMember === "string") return byMember;
  }
  if (ruleId !== undefined) {
    const byRule = readProp(grants, `policy.widen.${ruleId}`);
    if (typeof byRule === "string") return byRule;
  }
  const byKey = readProp(grants, key);
  return typeof byKey === "string" ? byKey : undefined;
}

/** Resolves all eight layers, presets, widening deltas, chains and floors into an immutable snapshot view. */
export function resolve(inputs: ResolutionInputs): Result<Resolved, readonly SettingsError[]> {
  if (!isPlainObject(inputs) || !isPlainObject(inputs.host) || !isPlainObject(inputs.pack)) {
    return err([{ code: "invalid_input", detail: "inputs" }]);
  }
  const defaultsRev = inputs.defaultsRevision ?? 0;
  if (!isNonNegInt(defaultsRev)) return err([{ code: "invalid_input", detail: "defaultsRevision" }]);

  const errors: SettingsError[] = [];
  const { host, pack } = inputs;

  if (enabledHostProviders(host.providers) === undefined) {
    for (const p of ["claude", "codex", "agy"] as const) {
      const entry = isPlainObject(host.providers) ? host.providers[p] : undefined;
      const bad =
        !isPlainObject(entry) ||
        typeof entry.adapter !== "string" ||
        typeof entry.image !== "string" ||
        (entry.adapter === "disabled") !== (entry.image === "disabled");
      if (bad) errors.push({ code: "invalid_host_provider", provider: p });
    }
    if (errors.length === 0) errors.push({ code: "invalid_input", detail: "host_providers" });
  } else if (host.promotedProviders !== undefined) {
    if (!isPlainObject(host.promotedProviders)) {
      errors.push({ code: "invalid_input", detail: "promotedProviders" });
    } else {
      for (const p of ["claude", "codex", "agy"] as const) {
        const allowed = host.promotedProviders[p];
        if (allowed === undefined) continue;
        if (
          !Array.isArray(allowed) ||
          allowed.some((d) => !isPlainObject(d) || d.adapter === "disabled" || d.image === "disabled")
        ) {
          errors.push({ code: "invalid_host_provider", provider: p });
          continue;
        }
        const cur = host.providers[p];
        if (cur.adapter !== "disabled" && !allowed.some((d) => d.adapter === cur.adapter && d.image === cur.image)) {
          errors.push({ code: "invalid_host_provider", provider: p });
        }
      }
    }
  }

  const hostPatch = {
    "machine.providers.claude": host.providers?.claude,
    "machine.providers.codex": host.providers?.codex,
    "machine.providers.agy": host.providers?.agy,
    "machine.capabilities": Array.isArray(host.capabilities)
      ? [...new Set(host.capabilities)].sort()
      : host.capabilities,
    "artifacts.root": host.artifactsRoot,
    "decide.local.endpoint": host.localDecisionEndpoint,
    "decide.local.model": host.localDecisionModel,
  };
  if (!validateSettingsPatchForMachine(hostPatch)) errors.push({ code: "invalid_input", detail: "host_defaults" });

  if (!validateCommonPackDefaults(pack.common) || checkRules(pack.common).length > 0) {
    errors.push({ code: "invalid_input", detail: "pack_common" });
  } else if (MANDATORY_FLOOR_IDS.some((id) => !pack.common.hardDenyFloor.includes(id))) {
    errors.push({ code: "floor_violation", key: "policy.hard_deny" });
  }

  const presetsById = new Map<PolicyPreset["presetId"], PolicyPreset>();
  if (!Array.isArray(pack.presets) || pack.presets.length === 0) {
    errors.push({ code: "invalid_input", detail: "pack_presets" });
  } else {
    for (const preset of pack.presets) {
      if (!validatePolicyPreset(preset) || checkRules(preset).length > 0 || presetsById.has(preset.presetId)) {
        errors.push({ code: "invalid_input", detail: "pack_presets" });
        break;
      }
      presetsById.set(preset.presetId, preset);
    }
  }
  if (pack.roles !== undefined && (!Array.isArray(pack.roles) || !pack.roles.every(validateRoleDefinition))) {
    errors.push({ code: "invalid_input", detail: "pack_roles" });
  }
  if (
    pack.workTypes !== undefined &&
    (!Array.isArray(pack.workTypes) ||
      !pack.workTypes.every((wt) => validateWorkTypePackEntry(wt) && checkRules(wt).length === 0))
  ) {
    errors.push({ code: "invalid_input", detail: "pack_work_types" });
  }
  if (
    pack.activeWorkType !== undefined &&
    (!validateWorkTypePackEntry(pack.activeWorkType) || checkRules(pack.activeWorkType).length > 0)
  ) {
    errors.push({ code: "invalid_input", detail: "active_work_type" });
  }
  if (pack.activeRole !== undefined && !validateRoleDefinition(pack.activeRole)) {
    errors.push({ code: "invalid_input", detail: "active_role" });
  }
  if (pack.activeStage !== undefined && !validateStageBinding(pack.activeStage)) {
    errors.push({ code: "invalid_input", detail: "active_stage" });
  }
  const initialBoundary = [...new Set(inputs.projectBoundary ?? [])].sort();
  if (!validateSettingsPatchForProject({ "project.boundary": initialBoundary })) {
    errors.push({ code: "invalid_input", detail: "projectBoundary" });
  }
  if (
    inputs.requiredRoles !== undefined &&
    (!Array.isArray(inputs.requiredRoles) || !inputs.requiredRoles.every((r) => typeof r === "string" && r !== ""))
  ) {
    errors.push({ code: "invalid_input", detail: "requiredRoles" });
  }

  const layers = extractLayers(inputs, defaultsRev, errors);
  const defaultPreset = presetsById.get(pack.common?.defaultPolicyPreset);
  const supervisedPreset = presetsById.get("supervised");
  if (defaultPreset === undefined || supervisedPreset === undefined || defaultPreset.widenRelativeToSupervised) {
    errors.push({ code: "invalid_input", detail: "default_preset" });
  }
  if (errors.length > 0 || defaultPreset === undefined || supervisedPreset === undefined) return err(errors);

  // Build layer-1 defaults from generated catalogue defaults + host + pack + project sources.
  const loopCaps: Record<string, number> = {};
  const packVersions: Record<string, string> = {};
  const migrateInFlight: Record<string, "never" | "eligible_boundary"> = {};
  const packBindings: Record<string, { chain: string[]; distinct_provider_from?: string }> = clonePlain(
    pack.bindings ?? {},
  );
  for (const wt of pack.workTypes ?? []) {
    const typeId = wt.definition.typeId;
    packVersions[typeId] = settingsMemberDefaults["project.work_types.{id}.pack_version"];
    migrateInFlight[typeId] = settingsMemberDefaults["pack.work_type.{id}.migrate_in_flight"];
    for (const edge of wt.definition.edges) {
      if (edge.cap !== undefined) loopCaps[`${typeId}.${edge.edgeId}`] = edge.cap;
    }
    const wtBindings = wt.settingsDefaults?.["project.bindings.{role}"];
    if (wtBindings !== undefined) {
      for (const role of Object.keys(wtBindings)) {
        const binding = wtBindings[role];
        if (binding !== undefined && !Object.hasOwn(packBindings, role)) packBindings[role] = clonePlain(binding);
      }
    }
  }

  const layer1: Record<string, unknown> = {
    ...clonePlain(settingsDefaults),
    ...clonePlain(hostPatch),
    "project.skills.source": pack.common.defaultSkillsSource,
    "project.trust.sources": [...new Set(pack.common.defaultTrustSources)].sort(),
    "policy.hard_deny": [...new Set([...MANDATORY_FLOOR_IDS, ...pack.common.hardDenyFloor])].sort(),
    "project.boundary": initialBoundary,
    "session.skills": [...new Set(pack.common.commonSkills)].sort(),
    "session.tools": [...new Set(pack.common.commonTools)].sort(),
    "project.work_types.{id}.pack_version": packVersions,
    "pack.work_type.{id}.migrate_in_flight": migrateInFlight,
    "promotion.strategy.{kind}": {},
    "work_type.{id}.loop_caps.{edge}": loopCaps,
    "user.model_profiles.{id}": {},
    "project.bindings.{role}": packBindings,
    "decide.chains.{kind}": {},
    "decide.thresholds.{kind}": clonePlain(pack.decisionThresholds ?? {}),
    "policy.widen.{ruleId}": {},
    "policy.preset": defaultPreset.presetId,
    ...clonePlain(defaultPreset.policyValues),
    ...clonePlain(defaultPreset.workSettingValues),
  };

  // Evaluate project preset selection and policy.widen.{ruleId} deltas.
  const projectLayer = layers.find((l) => l.layer === "project");
  const projectValues = projectLayer?.values ?? {};
  const projectRev = projectLayer?.revision ?? defaultsRev;
  const projectGrants = projectLayer?.grants ?? {};
  const widenMap = (
    isPlainObject(projectValues["policy.widen.{ruleId}"]) ? projectValues["policy.widen.{ruleId}"] : {}
  ) as Readonly<Record<string, PolicyWidenDelta>>;

  const deltasByTarget = new Map<WidenablePolicyKey, { readonly ruleId: string; readonly delta: PolicyWidenDelta }>();
  for (const [ruleId, delta] of Object.entries(widenMap)) {
    if (deltasByTarget.has(delta.targetKey)) {
      errors.push({ code: "duplicate_widen_target", key: delta.targetKey, ruleId });
    } else {
      deltasByTarget.set(delta.targetKey, { ruleId, delta });
    }
  }

  let selectedPresetId: PolicyPreset["presetId"] = defaultPreset.presetId;
  const presetDeltaEntry = deltasByTarget.get("policy.preset");
  if (presetDeltaEntry !== undefined) {
    const { ruleId, delta } = presetDeltaEntry;
    if (delta.targetKey === "policy.preset") {
      if (delta.fromBaseline !== defaultPreset.presetId) {
        errors.push({ code: "widen_baseline_mismatch", key: "policy.preset", ruleId });
      } else if (compareOrderedValue("policy.preset", delta.fromBaseline, delta.toValue) !== "looser") {
        errors.push({ code: "widen_not_strictly_wider", key: "policy.preset", ruleId });
      }
      if (Object.hasOwn(projectValues, "policy.preset") && projectValues["policy.preset"] !== delta.toValue) {
        errors.push({ code: "conflicting_direct_edit", key: "policy.preset" });
      }
      selectedPresetId = delta.toValue;
    }
  } else if (Object.hasOwn(projectValues, "policy.preset")) {
    const directPreset = projectValues["policy.preset"] as PolicyPreset["presetId"];
    if (compareOrderedValue("policy.preset", defaultPreset.presetId, directPreset) === "looser") {
      errors.push({ code: "loosened_without_widen", key: "policy.preset" });
    }
    selectedPresetId = directPreset;
  }

  const selectedPreset = presetsById.get(selectedPresetId);
  if (selectedPreset === undefined) {
    errors.push({ code: "invalid_input", detail: "selected_preset" });
    return err(errors);
  }
  const projectSelectedPreset = presetDeltaEntry !== undefined || Object.hasOwn(projectValues, "policy.preset");

  // Compute widen baselines for every WidenablePolicyKey (separate policyValues vs supervised floor when widening).
  const baselines: Record<string, unknown> = {
    "policy.preset": defaultPreset.presetId,
    "project.boundary": initialBoundary,
    "project.trust.sources": layer1["project.trust.sources"],
    "project.ci.runners": settingsDefaults["project.ci.runners"],
    "research.release.max_bytes": settingsDefaults["research.release.max_bytes"],
    "research.trusted_origins": settingsDefaults["research.trusted_origins"],
    "project.knowledge.shared_scopes": settingsDefaults["project.knowledge.shared_scopes"],
  };
  for (const [k, val] of Object.entries(selectedPreset.policyValues)) {
    const key = k as keyof PolicyPreset["policyValues"];
    const baseVal = selectedPreset.widenRelativeToSupervised ? supervisedPreset.policyValues[key] : val;
    baselines[key] = baseVal;
  }

  for (const key of WIDENABLE_KEYS) {
    if (key === "policy.preset") continue;
    const base = baselines[key];
    const deltaEntry = deltasByTarget.get(key);
    const hasDirect = Object.hasOwn(projectValues, key);
    const directVal = projectValues[key];
    if (deltaEntry !== undefined) {
      const { ruleId, delta } = deltaEntry;
      if (compareOrderedValue(key, base, delta.fromBaseline) !== "equal") {
        errors.push({ code: "widen_baseline_mismatch", key, ruleId });
      }
      if (compareOrderedValue(key, delta.fromBaseline, delta.toValue) !== "looser") {
        errors.push({ code: "widen_not_strictly_wider", key, ruleId });
      }
      if (hasDirect && compareOrderedValue(key, directVal, delta.toValue) !== "equal") {
        errors.push({ code: "conflicting_direct_edit", key });
      }
    } else {
      const candidate = hasDirect
        ? directVal
        : Object.hasOwn(selectedPreset.policyValues, key)
          ? readProp(selectedPreset.policyValues, key)
          : undefined;
      if (candidate !== undefined) {
        const cmp = compareOrderedValue(key, base, candidate);
        if (cmp === "looser" || cmp === "mixed" || cmp === "conflict") {
          errors.push({ code: "loosened_without_widen", key });
        }
      }
    }
  }
  if (errors.length > 0) return err(errors);

  const values: Record<string, unknown> = {};
  const provenance: Record<string, unknown> = {};
  const contributions: Record<string, readonly LayerContribution[]> = {};

  const belowProjectRank = SETTINGS_LAYERS.indexOf("project");
  const isAboveProject = (layer: SettingsLayer): boolean => SETTINGS_LAYERS.indexOf(layer) > belowProjectRank;

  // 1. Resolve union_deny keys first (`policy.hard_deny`, `policy.protected_paths`).
  for (const key of ["policy.hard_deny", "policy.protected_paths"] as const) {
    const contribs: LayerContribution[] = [
      {
        layer: "defaults",
        revision: defaultsRev,
        value: clonePlain(layer1[key]),
        ...(key === "policy.hard_deny" && defaultPreset.extraHardDeny.length > 0
          ? { presetOrigin: defaultPreset.presetId }
          : {}),
      },
    ];
    const acc = new Set<string>(layer1[key] as readonly string[]);
    if (key === "policy.hard_deny" && defaultPreset.extraHardDeny.length > 0) {
      for (const id of defaultPreset.extraHardDeny) acc.add(id);
    }
    for (const l of layers) {
      if (
        l.layer === "project" &&
        key === "policy.hard_deny" &&
        projectSelectedPreset &&
        selectedPreset.extraHardDeny.length > 0
      ) {
        for (const id of selectedPreset.extraHardDeny) acc.add(id);
        contribs.push({
          layer: "project",
          revision: projectRev,
          value: [...selectedPreset.extraHardDeny].sort(),
          presetOrigin: selectedPreset.presetId,
        });
      }
      if (!Object.hasOwn(l.values, key)) continue;
      const list = l.values[key] as readonly string[];
      for (const item of list) acc.add(item);
      const g = grantFor(l.grants, key);
      contribs.push({
        layer: l.layer,
        ...(l.origin !== undefined ? { origin: l.origin } : {}),
        revision: l.revision,
        value: clonePlain(list),
        ...(g !== undefined ? { grantRef: g } : {}),
      });
    }
    const merged = [...acc].sort();
    const winner = contribs.at(-1) ?? contribs[0];
    if (winner === undefined) return err([{ code: "floor_violation", key }]);
    values[key] = merged;
    provenance[key] = makeProvenance(key, winner);
    contributions[pathIdOf(key)] = contribs;
  }

  const hardDenySet = new Set<string>(values["policy.hard_deny"] as readonly string[]);

  // 2. Resolve set_union_minus_deny keys (`session.skills`, `session.tools`).
  for (const [key, prefix, wtItems, roleItems, stageItems] of [
    ["session.skills", "skill", pack.activeWorkType?.workTypeSkills, pack.activeRole?.skills, pack.activeStage?.skills],
    ["session.tools", "tool", pack.activeWorkType?.workTypeTools, pack.activeRole?.tools, pack.activeStage?.tools],
  ] as const) {
    const contribs: LayerContribution[] = [
      { layer: "defaults", revision: defaultsRev, value: clonePlain(layer1[key]) },
    ];
    const acc = new Set<string>(layer1[key] as readonly string[]);
    const addOverlay = (layer: WritableSettingsLayer, items: readonly string[] | undefined): void => {
      if (items === undefined || items.length === 0) return;
      for (const x of items) acc.add(x);
      contribs.push({ layer, origin: "pack_overlay", revision: defaultsRev, value: [...new Set(items)].sort() });
    };
    for (const l of layers) {
      if (l.layer === "work_type" && l.origin !== "pack_overlay") {
        // pack overlay runs before owner work_type
      }
      if (!Object.hasOwn(l.values, key)) continue;
      const list = l.values[key] as readonly string[];
      for (const x of list) acc.add(x);
      const g = grantFor(l.grants, key);
      contribs.push({
        layer: l.layer,
        ...(l.origin !== undefined ? { origin: l.origin } : {}),
        revision: l.revision,
        value: clonePlain(list),
        ...(g !== undefined ? { grantRef: g } : {}),
      });
    }
    addOverlay("work_type", wtItems);
    addOverlay("role", roleItems);
    addOverlay("stage", stageItems);
    contribs.sort((a, b) => SETTINGS_LAYERS.indexOf(a.layer) - SETTINGS_LAYERS.indexOf(b.layer));
    const filtered = [...acc].filter((name) => !hardDenySet.has(`${prefix}:${name}`)).sort();
    const winner = contribs.at(-1) ?? contribs[0];
    if (winner === undefined) return err([{ code: "invalid_input", detail: key }]);
    values[key] = filtered;
    provenance[key] = makeProvenance(key, winner);
    contributions[pathIdOf(key)] = contribs;
  }

  // Helper to build project term for preset and widenable ordered keys.
  const projectOrderedContributions = (key: OrderedSettingsKey): LayerContribution[] => {
    const out: LayerContribution[] = [];
    const inPresetPolicy = Object.hasOwn(selectedPreset.policyValues, key);
    const inPresetWork = Object.hasOwn(selectedPreset.workSettingValues, key);
    const deltaEntry = isWidenableKey(key) ? deltasByTarget.get(key) : undefined;
    const hasDirect = Object.hasOwn(projectValues, key);

    if (deltaEntry !== undefined) {
      const baseVal = baselines[key];
      out.push({
        layer: projectSelectedPreset && inPresetPolicy ? "project" : "defaults",
        revision: projectSelectedPreset && inPresetPolicy ? projectRev : defaultsRev,
        value: clonePlain(baseVal),
        ...(inPresetPolicy
          ? {
              presetOrigin: selectedPreset.widenRelativeToSupervised
                ? supervisedPreset.presetId
                : selectedPreset.presetId,
            }
          : {}),
      });
      const g = grantFor(projectGrants, key, undefined, deltaEntry.ruleId);
      out.push({
        layer: "project",
        revision: projectRev,
        value: clonePlain(deltaEntry.delta.toValue),
        widenRuleId: deltaEntry.ruleId,
        ...(key === "policy.preset" ? { presetOrigin: selectedPreset.presetId } : {}),
        ...(g !== undefined ? { grantRef: g } : {}),
      });
      return out;
    }

    if (inPresetPolicy || inPresetWork) {
      const presetVal = inPresetPolicy
        ? readProp(selectedPreset.policyValues, key)
        : readProp(selectedPreset.workSettingValues, key);
      if (projectSelectedPreset) {
        out.push({
          layer: "project",
          revision: projectRev,
          value: clonePlain(presetVal),
          presetOrigin: selectedPreset.presetId,
        });
      }
      if (hasDirect) {
        const g = grantFor(projectGrants, key);
        const met = meetOrderedValue(key, presetVal, projectValues[key]);
        const val = met.ok ? met.value : projectValues[key];
        out.push({
          layer: "project",
          revision: projectRev,
          value: clonePlain(val),
          ...(compareOrderedValue(key, val, presetVal) === "equal" ? { presetOrigin: selectedPreset.presetId } : {}),
          ...(g !== undefined ? { grantRef: g } : {}),
        });
      }
      return out;
    }

    if (hasDirect) {
      const g = grantFor(projectGrants, key);
      out.push({
        layer: "project",
        revision: projectRev,
        value: clonePlain(projectValues[key]),
        ...(g !== undefined ? { grantRef: g } : {}),
      });
    }
    return out;
  };

  // 3. Resolve all remaining keys in settingsKeyMeta.
  for (const key of ALL_KEYS) {
    if (
      key === "policy.hard_deny" ||
      key === "policy.protected_paths" ||
      key === "session.skills" ||
      key === "session.tools"
    ) {
      continue;
    }
    const meta = settingsKeyMeta[key];

    if (isTemplateKey(key)) {
      const baseMap = isPlainObject(layer1[key]) ? layer1[key] : {};
      const members = new Set<string>(Object.keys(baseMap));
      for (const l of layers) {
        const m = l.values[key];
        if (isPlainObject(m)) for (const k of Object.keys(m)) members.add(k);
      }
      const resolvedMap: Record<string, unknown> = {};
      const provMap: Record<string, SettingsKeyProvenance> = {};

      for (const member of [...members].sort()) {
        const contribs: LayerContribution[] = [];
        if (Object.hasOwn(baseMap, member)) {
          contribs.push({ layer: "defaults", revision: defaultsRev, value: clonePlain(baseMap[member]) });
        }
        const ownerContribs: LayerContribution[] = [];
        for (const l of layers) {
          const mapVal = l.values[key];
          if (!isPlainObject(mapVal) || !Object.hasOwn(mapVal, member)) continue;
          const g = grantFor(l.grants, key, member, key === "policy.widen.{ruleId}" ? member : undefined);
          ownerContribs.push({
            layer: l.layer,
            ...(l.origin !== undefined ? { origin: l.origin } : {}),
            revision: l.revision,
            value: clonePlain(mapVal[member]),
            ...(g !== undefined ? { grantRef: g } : {}),
          });
        }
        const allContribs = [...contribs, ...ownerContribs];
        if (allContribs.length === 0) continue;

        if (isOrderedKey(key)) {
          const operands = ownerContribs.length > 0 ? ownerContribs : contribs;
          const first = operands[0];
          if (first === undefined) continue;
          const selfCheck = meetOrderedValue(key, first.value, first.value);
          if (!selfCheck.ok) {
            errors.push({
              code: selfCheck.kind === "duration_conflict" ? "duration_conflict" : "unit_conflict",
              key,
            });
            continue;
          }
          let cur = selfCheck.value;
          for (let i = 1; i < operands.length; i++) {
            const nextOp = operands[i];
            if (nextOp === undefined) continue;
            if (isAboveProject(nextOp.layer)) {
              const cmp = compareOrderedValue(key, cur, nextOp.value);
              if (cmp === "looser" || cmp === "mixed") {
                errors.push({ code: "loosened_above_project", key, layer: nextOp.layer });
                break;
              }
            }
            const met = meetOrderedValue(key, cur, nextOp.value);
            if (!met.ok) {
              errors.push({
                code: met.kind === "duration_conflict" ? "duration_conflict" : "unit_conflict",
                key,
              });
              break;
            }
            cur = met.value;
          }
          const matching = [...operands].reverse().find((c) => compareOrderedValue(key, c.value, cur) === "equal");
          const winner = matching ?? operands.at(-1) ?? first;
          resolvedMap[member] = clonePlain(cur);
          provMap[member] = makeProvenance(key, winner);
          contributions[pathIdOf(key, member)] = allContribs;
        } else {
          const winner = allContribs.at(-1) ?? allContribs[0];
          if (winner === undefined) continue;
          resolvedMap[member] = clonePlain(winner.value);
          provMap[member] = makeProvenance(key, winner);
          contributions[pathIdOf(key, member)] = allContribs;
        }
      }
      values[key] = resolvedMap;
      provenance[key] = provMap;
      continue;
    }

    if (meta.merge === "override") {
      const contribs: LayerContribution[] = [
        { layer: "defaults", revision: defaultsRev, value: clonePlain(layer1[key]) },
      ];
      for (const l of layers) {
        if (!Object.hasOwn(l.values, key)) continue;
        const g = grantFor(l.grants, key);
        contribs.push({
          layer: l.layer,
          ...(l.origin !== undefined ? { origin: l.origin } : {}),
          revision: l.revision,
          value: clonePlain(l.values[key]),
          ...(g !== undefined ? { grantRef: g } : {}),
        });
      }
      const winner = contribs.at(-1) ?? contribs[0];
      if (winner === undefined) continue;
      values[key] = clonePlain(winner.value);
      provenance[key] = makeProvenance(key, winner);
      contributions[pathIdOf(key)] = contribs;
      continue;
    }

    // Ordered fixed key (`min` or `restrict`).
    if (!isOrderedKey(key)) continue;
    const defaultPresetOrigin =
      Object.hasOwn(defaultPreset.policyValues, key) || Object.hasOwn(defaultPreset.workSettingValues, key)
        ? defaultPreset.presetId
        : undefined;
    const defaultContrib: LayerContribution = {
      layer: "defaults",
      revision: defaultsRev,
      value: clonePlain(layer1[key]),
      ...(defaultPresetOrigin !== undefined ? { presetOrigin: defaultPresetOrigin } : {}),
    };

    const lowerOwner: LayerContribution[] = [];
    const aboveOwner: LayerContribution[] = [];
    for (const l of layers) {
      if (l.layer === "project") continue;
      if (!Object.hasOwn(l.values, key)) continue;
      const g = grantFor(l.grants, key);
      const item: LayerContribution = {
        layer: l.layer,
        ...(l.origin !== undefined ? { origin: l.origin } : {}),
        revision: l.revision,
        value: clonePlain(l.values[key]),
        ...(g !== undefined ? { grantRef: g } : {}),
      };
      if (isAboveProject(l.layer)) aboveOwner.push(item);
      else lowerOwner.push(item);
    }

    const projContribs = projectOrderedContributions(key);
    const activeProjectTerm = projContribs.at(-1);
    const lowerOperands: LayerContribution[] = [...lowerOwner];
    if (activeProjectTerm !== undefined) {
      lowerOperands.push(activeProjectTerm);
    } else if (isWidenableKey(key) && lowerOwner.length > 0) {
      // Only project may widen a widenable policy key above its baseline; user can only tighten.
      lowerOperands.push(defaultContrib);
    }

    let cur = defaultContrib.value;
    const usedOperands: LayerContribution[] = [];
    if (lowerOperands.length === 0) {
      usedOperands.push(defaultContrib);
    } else {
      const first = lowerOperands[0];
      if (first !== undefined) {
        const selfCheck = meetOrderedValue(key, first.value, first.value);
        if (!selfCheck.ok) {
          errors.push({
            code: selfCheck.kind === "duration_conflict" ? "duration_conflict" : "unit_conflict",
            key,
          });
          continue;
        }
        cur = selfCheck.value;
        usedOperands.push(first);
      }
      for (let i = 1; i < lowerOperands.length; i++) {
        const op = lowerOperands[i];
        if (op === undefined) continue;
        const met = meetOrderedValue(key, cur, op.value);
        if (!met.ok) {
          errors.push({ code: met.kind === "duration_conflict" ? "duration_conflict" : "unit_conflict", key });
          break;
        }
        cur = met.value;
        usedOperands.push(op);
      }
    }

    for (const op of aboveOwner) {
      const cmp = compareOrderedValue(key, cur, op.value);
      if (cmp === "looser" || cmp === "mixed") {
        errors.push({ code: "loosened_above_project", key, layer: op.layer });
        break;
      }
      const met = meetOrderedValue(key, cur, op.value);
      if (!met.ok) {
        errors.push({ code: met.kind === "duration_conflict" ? "duration_conflict" : "unit_conflict", key });
        break;
      }
      cur = met.value;
      usedOperands.push(op);
    }

    const allRecorded: LayerContribution[] =
      lowerOperands.length === 0
        ? [defaultContrib, ...aboveOwner]
        : [...(projContribs.length > 1 ? [] : [defaultContrib]), ...lowerOwner, ...projContribs, ...aboveOwner];
    const matching = [...usedOperands].reverse().find((c) => compareOrderedValue(key, c.value, cur) === "equal");
    const winner = matching ?? usedOperands.at(-1) ?? defaultContrib;
    values[key] = clonePlain(cur);
    provenance[key] = makeProvenance(key, winner);
    contributions[pathIdOf(key)] = allRecorded;
  }

  if (errors.length > 0) return err(errors);
  normalizeDeclaredSets(values);

  // 4. Validate role binding chains, including scope narrowing above project.
  const resolvedProfiles = values["user.model_profiles.{id}"] as SettingsValues["user.model_profiles.{id}"];
  const resolvedBindings = values["project.bindings.{role}"] as RoleBindingMap;
  const projectEffectiveBindings: RoleBindingMap = {
    ...(layer1["project.bindings.{role}"] as RoleBindingMap),
    ...(isPlainObject(projectValues["project.bindings.{role}"])
      ? (projectValues["project.bindings.{role}"] as RoleBindingMap)
      : {}),
  };
  const hasNarrowerBindingOverride = layers.some(
    (l) => isAboveProject(l.layer) && Object.hasOwn(l.values, "project.bindings.{role}"),
  );

  const bindingCheck = validateBindingChains({
    bindings: resolvedBindings,
    profiles: resolvedProfiles,
    requiredRoles: inputs.requiredRoles ?? [],
    ...(pack.roles !== undefined ? { roles: pack.roles } : {}),
    ...(hasNarrowerBindingOverride ? { projectBindings: projectEffectiveBindings } : {}),
    hostProviders: host.providers,
  });
  if (!bindingCheck.ok) return err([{ code: "binding_invalid", error: bindingCheck.error }]);

  // 5. Published cross-key constraints and ADR-0025 floors.
  for (const constraint of settingsConstraints as readonly {
    readonly key: SettingsKey;
    readonly atLeast: SettingsKey;
  }[]) {
    const a = parseDuration(values[constraint.key]);
    const b = parseDuration(values[constraint.atLeast]);
    if (a === undefined || b === undefined || a.kind !== b.kind || a.amount < b.amount) {
      errors.push({ code: "constraint_violated", key: constraint.key, atLeast: constraint.atLeast });
    }
  }
  const finalHardDeny = values["policy.hard_deny"] as readonly string[];
  if (
    MANDATORY_FLOOR_IDS.some((id) => !finalHardDeny.includes(id)) ||
    pack.common.hardDenyFloor.some((id) => !finalHardDeny.includes(id))
  ) {
    errors.push({ code: "floor_violation", key: "policy.hard_deny" });
  }
  const finalProtected = values["policy.protected_paths"] as readonly string[];
  if (settingsDefaults["policy.protected_paths"].some((p) => !finalProtected.includes(p))) {
    errors.push({ code: "floor_violation", key: "policy.protected_paths" });
  }
  if (values["secrets.on_detect"] !== "quarantine") {
    errors.push({ code: "floor_violation", key: "secrets.on_detect" });
  }
  if (errors.length > 0) return err(errors);

  if (!validateSettingsValues(values) || !validateSettingsProvenance(provenance)) {
    return err([{ code: "invalid_input", detail: "resolved_contract_validation" }]);
  }

  return ok(
    deepFreeze({
      values,
      provenance,
      contributions,
    }),
  );
}

function deepSame(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (Array.isArray(a) && Array.isArray(b)) {
    return a.length === b.length && a.every((item, i) => deepSame(item, b[i]));
  }
  if (isPlainObject(a) && isPlainObject(b)) {
    const ka = Object.keys(a);
    const kb = Object.keys(b);
    return ka.length === kb.length && ka.every((k) => Object.hasOwn(b, k) && deepSame(a[k], b[k]));
  }
  return false;
}

function normalizedClone<T>(key: SettingsKey, value: T): T {
  if (value === undefined) return value;
  const box: Record<string, unknown> = { [key]: clonePlain(value) };
  normalizeDeclaredSets(box);
  return box[key] as T;
}

function classifyChange(
  key: SettingsKey,
  previous: unknown,
  next: unknown,
  afterValues: SettingsValues,
): { readonly direction: ChangeDirection; readonly applyPoints: readonly SettingsApplyPoint[] } {
  const meta: SettingsKeyMeta = settingsKeyMeta[key];
  if (meta.merge === "union_deny") {
    const prevList = Array.isArray(previous) ? (previous as readonly string[]) : [];
    const nextList = Array.isArray(next) ? (next as readonly string[]) : [];
    const dropped = prevList.some((x) => !nextList.includes(x));
    const added = nextList.some((x) => !prevList.includes(x));
    const direction: ChangeDirection = dropped && added ? "mixed" : dropped ? "loosen" : "tighten";
    const points = "tighten" in meta.apply ? meta.apply.tighten : [meta.apply.at];
    return { direction, applyPoints: [...points] };
  }
  if (isOrderedKey(key) && "tighten" in meta.apply) {
    const tightenPts = meta.apply.tighten;
    const loosenPts = meta.apply.loosen ?? tightenPts;
    if (previous === undefined) return { direction: "tighten", applyPoints: [...tightenPts] };
    if (next === undefined) return { direction: "loosen", applyPoints: [...loosenPts] };
    const cmp = compareOrderedValue(key, previous, next);
    if (cmp === "tighter") return { direction: "tighten", applyPoints: [...tightenPts] };
    if (cmp === "looser") return { direction: "loosen", applyPoints: [...loosenPts] };
    if (cmp === "mixed" || cmp === "conflict") {
      return { direction: "mixed", applyPoints: [...new Set([...tightenPts, ...loosenPts])] };
    }
    return { direction: "unordered", applyPoints: [...loosenPts] };
  }
  const pt = settingsApplyPoint(key, afterValues) ?? ("at" in meta.apply ? meta.apply.at : "next_session");
  return { direction: "unordered", applyPoints: [pt] };
}

/** Computes typed per-key and per-member changes between two resolved snapshots with direction and apply points. */
export function diff(before: Resolved, after: Resolved): readonly KeyChange[] {
  const changes: KeyChange[] = [];

  for (const key of ALL_KEYS) {
    if (isTemplateKey(key)) {
      const prevMap = normalizedClone(key, before.values[key]) as Readonly<Record<string, unknown>>;
      const nextMap = normalizedClone(key, after.values[key]) as Readonly<Record<string, unknown>>;
      const members = [...new Set([...Object.keys(prevMap), ...Object.keys(nextMap)])].sort();
      for (const member of members) {
        const prevVal = Object.hasOwn(prevMap, member) ? prevMap[member] : undefined;
        const nextVal = Object.hasOwn(nextMap, member) ? nextMap[member] : undefined;
        if (deepSame(prevVal, nextVal)) continue;
        const { direction, applyPoints } = classifyChange(key, prevVal, nextVal, after.values);
        changes.push({
          path: { key, member } as Extract<KeyPath, { key: typeof key }>,
          previous: clonePlain(prevVal) as SettingsMemberValue<typeof key> | undefined,
          next: clonePlain(nextVal) as SettingsMemberValue<typeof key> | undefined,
          direction,
          applyPoints,
        } as KeyChange);
      }
      continue;
    }

    const prevVal = normalizedClone(key, before.values[key]);
    const nextVal = normalizedClone(key, after.values[key]);
    if (deepSame(prevVal, nextVal)) continue;
    const { direction, applyPoints } = classifyChange(key, prevVal, nextVal, after.values);
    changes.push({
      path: { key },
      previous: clonePlain(prevVal),
      next: clonePlain(nextVal),
      direction,
      applyPoints,
    } as KeyChange);
  }
  return deepFreeze(changes);
}

/** Explains a resolved key or template member's value, decisive provenance, contributors, overrides and notes. */
export function explain(resolved: Resolved, path: KeyPath): Explanation {
  const { key } = path;
  const meta: SettingsKeyMeta = settingsKeyMeta[key];
  const apply: Explanation["apply"] =
    "at" in meta.apply
      ? (settingsApplyPoint(key, resolved.values) ?? meta.apply.at)
      : {
          tighten: [...meta.apply.tighten],
          ...(meta.apply.loosen !== undefined ? { loosen: [...meta.apply.loosen] } : {}),
        };

  const member = "member" in path ? path.member : undefined;
  const contribs = resolved.contributions[pathIdOf(key, member)] ?? [];

  let present = true;
  let value: unknown;
  let prov: SettingsKeyProvenance | undefined;

  if (isTemplateKey(key)) {
    const mapVal = resolved.values[key] as Readonly<Record<string, unknown>>;
    const provMap = resolved.provenance[key] as Readonly<Record<string, SettingsKeyProvenance>>;
    if (member === undefined || !Object.hasOwn(mapVal, member)) {
      present = false;
    } else {
      value = mapVal[member];
      prov = provMap[member];
    }
  } else {
    value = resolved.values[key];
    prov = resolved.provenance[key];
  }

  let overridden: LayerContribution[] = [];
  if (present && contribs.length > 1) {
    if (meta.merge === "override") {
      overridden = contribs.slice(0, -1);
    } else if (isOrderedKey(key)) {
      overridden = contribs.filter((c) => compareOrderedValue(key, c.value, value) !== "equal");
    }
  }

  const widenDelta = Object.values(resolved.values["policy.widen.{ruleId}"]).find((d) => d.targetKey === key);
  const expiresAt = widenDelta?.expiresAt;
  const fallback =
    !present && Object.hasOwn(settingsMemberDefaults, key) ? readProp(settingsMemberDefaults, key) : undefined;
  const notes: ExplainNote[] =
    key === "project.ship_gate.policy" && value === "two_way_auto" ? ["auto_ship_unavailable"] : [];

  return deepFreeze({
    path,
    present,
    value,
    ...(prov !== undefined ? { provenance: prov } : {}),
    contributors: [...contribs],
    overridden,
    apply,
    widenGate: meta.widenGate,
    ...(fallback !== undefined ? { fallback } : {}),
    ...(expiresAt !== undefined ? { expiresAt } : {}),
    notes,
  });
}
