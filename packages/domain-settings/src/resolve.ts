import * as C from "@acharapakha/factory-contracts";
import { err, ok, type Result } from "@acharapakha/factory-kernel";
import {
  type BindingError,
  collectUnique,
  enabledHostProviders,
  type HostProviderMap,
  isPlainObject,
  PROVIDERS,
  type ProviderId,
  type RoleBindingMap,
  validateBindingChains,
} from "./bindings.ts";

type Key = C.SettingsKey;
type WLayer = C.WritableSettingsLayer;
type Rec = Readonly<Record<string, unknown>>;
type OrderedKey = { [K in Key]: (typeof C.settingsKeyMeta)[K]["merge"] extends "min" | "restrict" ? K : never }[Key];
type Cmp = "equal" | "tighter" | "looser" | "mixed" | "conflict";
type ErrKind = "duration_conflict" | "unit_conflict" | "invalid_value";
type OrderRule = (a: unknown, b: unknown) => { readonly cmp: Cmp; readonly met?: unknown; readonly err?: ErrKind };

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
type KeyErr =
  "loosened_without_widen" | "conflicting_direct_edit" | "duration_conflict" | "unit_conflict" | "floor_violation";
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

export function deepFreeze<T>(v: T): T {
  if (typeof v === "object" && v !== null) {
    for (const c of Object.values(v)) deepFreeze(c);
    Object.freeze(v);
  }
  return v;
}
export function clonePlain<T>(v: T): T {
  if (Array.isArray(v)) return v.map((x: unknown) => clonePlain(x)) as T;
  if (!isPlainObject(v)) return v;
  return Object.fromEntries(
    Object.entries(v)
      .filter(([, x]) => x !== undefined)
      .map(([k, x]) => [k, clonePlain(x)]),
  ) as T;
}
export function deepSame(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((x, i) => deepSame(x, b[i]));
  if (!isPlainObject(a) || !isPlainObject(b)) return false;
  const ka = Object.keys(a);
  return ka.length === Object.keys(b).length && ka.every((k) => Object.hasOwn(b, k) && deepSame(a[k], b[k]));
}

const FIXED_MS: Readonly<Record<string, bigint>> = { ms: 1n, s: 1_000n, m: 60_000n, h: 3_600_000n, d: 86_400_000n };
function parseDur(
  raw: unknown,
  maxSafe = false,
): { readonly kind: "fixed" | "months"; readonly n: bigint } | undefined {
  const m = typeof raw === "string" ? /^([0-9]{1,64})(ms|s|m|h|d|mo)$/.exec(raw) : null;
  if (m?.[1] === undefined || m[2] === undefined) return undefined;
  if (m[2] === "mo") return { kind: "months", n: BigInt(m[1]) };
  const f = Object.hasOwn(FIXED_MS, m[2]) ? FIXED_MS[m[2]] : undefined;
  const n = f === undefined ? undefined : BigInt(m[1]) * f;
  if (n === undefined || (maxSafe && (n < 1n || n > BigInt(Number.MAX_SAFE_INTEGER)))) return undefined;
  return { kind: "fixed", n };
}

function total(cmp: (a: unknown, b: unknown) => Cmp, errKind: ErrKind = "invalid_value"): OrderRule {
  return (a, b) => {
    const c = cmp(a, b);
    return c === "conflict" ? { cmp: c, err: errKind } : { cmp: c, met: c === "tighter" || c === "equal" ? b : a };
  };
}
function durOrder(maxSafe = false): OrderRule {
  return total((x, y) => {
    const a = parseDur(x, maxSafe);
    const b = parseDur(y, maxSafe);
    return !a || !b || a.kind !== b.kind ? "conflict" : b.n < a.n ? "tighter" : b.n > a.n ? "looser" : "equal";
  }, "duration_conflict");
}
function numOrder(hi: boolean): OrderRule {
  return total((a, b) => {
    if (typeof a !== "number" || typeof b !== "number" || !Number.isFinite(a) || !Number.isFinite(b)) return "conflict";
    return a === b ? "equal" : (hi ? b > a : b < a) ? "tighter" : "looser";
  });
}
function ranked(order: readonly unknown[]): OrderRule {
  return total((a, b) => {
    const ia = order.indexOf(a);
    const ib = order.indexOf(b);
    return ia < 0 || ib < 0 ? "conflict" : ib < ia ? "tighter" : ib > ia ? "looser" : "equal";
  });
}
const isStrs = (v: unknown): v is readonly string[] => Array.isArray(v) && v.every((x) => typeof x === "string");
function setOrder(keep = false): OrderRule {
  return (a, b) => {
    if (!isStrs(a) || !isStrs(b)) return { cmp: "conflict", err: "invalid_value" };
    const rem = a.some((x) => !b.includes(x));
    const add = b.some((x) => !a.includes(x));
    const out = [...new Set(b.filter((x) => a.includes(x)))];
    const cmp = !rem && !add ? "equal" : rem && !add ? "tighter" : !rem && add ? "looser" : "mixed";
    return { cmp, met: keep ? out : out.sort() };
  };
}
function objOrder(fields: Readonly<Record<string, OrderRule>>): OrderRule {
  return (a, b) => {
    if (!isPlainObject(a) || !isPlainObject(b)) return { cmp: "conflict", err: "invalid_value" };
    const out: Record<string, unknown> = {};
    const ps: Cmp[] = [];
    for (const [k, fn] of Object.entries(fields)) {
      const r = fn(a[k], b[k]);
      if (r.err !== undefined) return { cmp: "conflict", err: r.err };
      ps.push(r.cmp);
      out[k] = r.met;
    }
    const t = ps.includes("tighter");
    const l = ps.includes("looser");
    const cmp = ps.includes("mixed") || (t && l) ? "mixed" : t ? "tighter" : l ? "looser" : "equal";
    return { cmp, met: out };
  };
}
function cmpDec(a: string, b: string): -1 | 0 | 1 | undefined {
  const ma = /^([0-9]{1,64})(?:\.([0-9]{1,64}))?$/.exec(a);
  const mb = /^([0-9]{1,64})(?:\.([0-9]{1,64}))?$/.exec(b);
  if (ma?.[1] === undefined || mb?.[1] === undefined) return undefined;
  const w = Math.max((ma[2] ?? "").length, (mb[2] ?? "").length);
  const va = BigInt(ma[1] + (ma[2] ?? "").padEnd(w, "0"));
  const vb = BigInt(mb[1] + (mb[2] ?? "").padEnd(w, "0"));
  return va < vb ? -1 : va > vb ? 1 : 0;
}
type SpendCap = C.SettingsValues["spend.hard_cap"];
const minNum = numOrder(false);
const maxNum = numOrder(true);
const minDur = durOrder(false);
const falseStrict = ranked([false, true]);
const trueStrict = ranked([true, false]);
const setInt = setOrder(false);
function isSpend(c: unknown): c is SpendCap {
  if (!isPlainObject(c)) return false;
  if (c.variant === "off") return true;
  if (c.variant === "tokens") return typeof c.limit === "number" && Number.isSafeInteger(c.limit) && c.limit >= 1;
  if (c.variant !== "money" || !isPlainObject(c.limit)) return false;
  return (
    typeof c.limit.currency === "string" &&
    c.limit.currency !== "" &&
    typeof c.limit.amount === "string" &&
    cmpDec(c.limit.amount, "0") !== undefined
  );
}
const spendOrder = total((a, b) => {
  if (!isSpend(a) || !isSpend(b)) return "conflict";
  if (a.variant === "off") return b.variant === "off" ? "equal" : "tighter";
  if (b.variant === "off") return "looser";
  if (a.variant === "tokens" && b.variant === "tokens") return minNum(a.limit, b.limit).cmp;
  if (a.variant !== "money" || b.variant !== "money" || a.limit.currency !== b.limit.currency) return "conflict";
  const c = cmpDec(a.limit.amount, b.limit.amount);
  return c === undefined ? "conflict" : c > 0 ? "tighter" : c < 0 ? "looser" : "equal";
}, "unit_conflict");

const canaryRule = objOrder({
  work_types: setOrder(true),
  share: minNum,
  soak_runs: maxNum,
  reversible_only: trueStrict,
});
const promoteRule = objOrder({
  exposed_items: maxNum,
  max_failures: minNum,
  required_capabilities_exercised: trueStrict,
});
const EXPLICIT_ORDERS: Partial<Record<OrderedKey, OrderRule>> = {
  "user.release.canary_scope": canaryRule,
  "user.release.promote_after": promoteRule,
  "user.release.rollback_on": objOrder({ same_signature_occurrences: minNum }),
  "project.intake.untrusted_comments": ranked(["ignore", "quote_as_data"]),
  "channel.delivery": ranked(["turn_boundary"]),
  "user.attach.default_mode": ranked(["read_only", "interactive"]),
  "user.communication.steer_confirm": ranked(["always", "if_ambiguous"]),
  "spend.hard_cap": spendOrder,
  "policy.preset": ranked(["observe", "restricted", "supervised", "standard"]),
  "policy.approval.action_ttl": objOrder({ t2: minDur, t3: minDur }),
  "approvals.approver": ranked(["owner", "delegated_role"]),
  "approvals.structured_facts_model": ranked(["off", "local"]),
  "project.ship_gate.policy": ranked(["always_ask", "two_way_auto"]),
  "taint.pinned_dependencies": ranked(["untrusted", "trusted"]),
  "ci.tainted_mode": ranked(["deny", "after_approval", "restricted_runner"]),
  "research.sensitive_web": ranked(["deny", "release", "trusted_origins", "deterministic_release"]),
  "policy.research.mode": ranked(["code_only", "code_first", "web_only"]),
  "secrets.on_detect": ranked(["quarantine"]),
  "reconcile.interval": durOrder(true),
  "decide.thresholds.{kind}": maxNum,
  "decide.ship_gate.quorum_voters": maxNum,
};

const TOP_SETS = new Set<string>(C.settingsSetPaths.flatMap((p) => (p.length === 1 ? [p[0]] : [])));
const prop = (o: object, k: string): unknown => (Object.hasOwn(o, k) ? Reflect.get(o, k) : undefined);
const isOrdered = (k: Key): k is OrderedKey =>
  C.settingsKeyMeta[k].merge === "min" || C.settingsKeyMeta[k].merge === "restrict";
function ruleFor(k: OrderedKey): OrderRule {
  if (Object.hasOwn(EXPLICIT_ORDERS, k) && EXPLICIT_ORDERS[k]) return EXPLICIT_ORDERS[k] as OrderRule;
  if (TOP_SETS.has(k)) return setInt;
  const s = prop(C.settingsDefaults, k);
  return typeof s === "boolean" ? falseStrict : typeof s === "number" ? minNum : minDur;
}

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
const isWiden = (k: Key, s: unknown): k is C.WidenablePolicyKey =>
  C.validatePolicyWidenDelta({ widen: true, targetKey: k, fromBaseline: s, toValue: s, reason: "x", citationRef: "c" });
const isRev = (v: unknown): v is number => typeof v === "number" && Number.isSafeInteger(v) && v >= 0;
const pathId = (k: Key, m?: string): string => (m === undefined ? k : `${k}\0${m}`);
const aboveProj = (l: C.SettingsLayer): boolean => C.SETTINGS_LAYERS.indexOf(l) > C.SETTINGS_LAYERS.indexOf("project");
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
const mkC = (
  layer: C.SettingsLayer,
  revision: number,
  value: unknown,
  presetOrigin?: C.Id,
  grantRef?: C.Id,
  origin?: Origin,
  widenRuleId?: string,
): LayerContribution =>
  clonePlain({ layer, revision, value, origin, presetOrigin, widenRuleId, grantRef }) as LayerContribution;
const layerC = (l: CLayer, v: unknown, k: Key, m?: string, rid?: string): LayerContribution =>
  mkC(l.layer, l.revision, v, undefined, grantOf(l.grants, k, m, rid), l.origin);

function validPromoted(cur: unknown, list: unknown): boolean {
  if (!Array.isArray(list) || list.some((d) => !isPlainObject(d) || d.adapter === "disabled" || d.image === "disabled"))
    return false;
  return (
    !isPlainObject(cur) ||
    cur.adapter === "disabled" ||
    list.some((d) => isPlainObject(d) && d.adapter === cur.adapter && d.image === cur.image)
  );
}

export function resolve(inputs: ResolutionInputs): Result<Resolved, readonly SettingsError[]> {
  if (!isPlainObject(inputs) || !isPlainObject(inputs.host) || !isPlainObject(inputs.pack))
    return err([{ code: "invalid_input", detail: "inputs" }]);
  const defRev = inputs.defaultsRevision ?? 0;
  if (!isRev(defRev)) return err([{ code: "invalid_input", detail: "defaultsRevision" }]);
  const errors: SettingsError[] = [];
  const { host, pack } = inputs;
  const badIn = (okC: boolean, detail: string) => {
    if (!okC) errors.push({ code: "invalid_input", detail });
  };

  const enabled = enabledHostProviders(host.providers);
  if (
    !isPlainObject(host.providers) ||
    (host.promotedProviders !== undefined && !isPlainObject(host.promotedProviders))
  )
    badIn(false, "host");
  else {
    for (const p of PROVIDERS) {
      const e = host.providers[p];
      const badPair =
        !enabled &&
        (!isPlainObject(e) ||
          typeof e.adapter !== "string" ||
          typeof e.image !== "string" ||
          (e.adapter === "disabled") !== (e.image === "disabled"));
      const list = host.promotedProviders?.[p];
      if (badPair || (list !== undefined && !validPromoted(e, list)))
        errors.push({ code: "invalid_host_provider", provider: p });
    }
    if (!enabled && errors.length === 0) badIn(false, "host_providers");
  }

  const hostPatch = {
    "machine.providers.claude": host.providers?.claude,
    "machine.providers.codex": host.providers?.codex,
    "machine.providers.agy": host.providers?.agy,
    "machine.capabilities": isStrs(host.capabilities) ? sortSet(host.capabilities) : host.capabilities,
    "artifacts.root": host.artifactsRoot,
    "decide.local.endpoint": host.localDecisionEndpoint,
    "decide.local.model": host.localDecisionModel,
  };
  badIn(C.validateSettingsPatchForMachine(hostPatch), "host_defaults");
  if (!C.validateCommonPackDefaults(pack.common) || C.checkRules(pack.common).length > 0) badIn(false, "pack_common");
  else if (MANDATORY_FLOOR_IDS.some((id) => !pack.common.hardDenyFloor.includes(id)))
    errors.push({ code: "floor_violation", key: "policy.hard_deny" });

  const presets = collectUnique(pack.presets, okPre, (p) => p.presetId);
  const boundary = sortSet(inputs.projectBoundary ?? []);
  const allOk = <T>(xs: readonly T[] | undefined, fn: (x: T) => boolean): boolean =>
    xs === undefined || (Array.isArray(xs) && xs.every(fn));
  badIn(Boolean(presets && presets.size > 0), "pack_presets");
  badIn(allOk(pack.roles, C.validateRoleDefinition), "pack_roles");
  badIn(allOk(pack.workTypes, okWt), "pack_work_types");
  badIn(pack.activeWorkType === undefined || okWt(pack.activeWorkType), "active_work_type");
  badIn(pack.activeRole === undefined || C.validateRoleDefinition(pack.activeRole), "active_role");
  badIn(pack.activeStage === undefined || C.validateStageBinding(pack.activeStage), "active_stage");
  badIn(
    pack.decisionThresholds === undefined ||
      C.validateSettingsPatchForProject({ "decide.thresholds.{kind}": pack.decisionThresholds }),
    "decisionThresholds",
  );
  badIn(
    pack.bindings === undefined || C.validateSettingsPatchForProject({ "project.bindings.{role}": pack.bindings }),
    "pack_bindings",
  );
  badIn(C.validateSettingsPatchForProject({ "project.boundary": boundary }), "projectBoundary");
  badIn(
    allOk(inputs.requiredRoles, (r) => typeof r === "string" && r !== ""),
    "requiredRoles",
  );

  const layers: CLayer[] = [];
  const raw = inputs.layers ?? {};
  if (!isPlainObject(raw)) badIn(false, "layers");
  else {
    const add = (layer: WLayer, inp: unknown, origin?: Origin) => {
      if (inp === undefined) return;
      const okG =
        isPlainObject(inp) &&
        (inp.grants === undefined || (isPlainObject(inp.grants) && Object.values(inp.grants).every(C.validateId)));
      if (!isPlainObject(inp) || !isRev(inp.revision) || !okG || !isStored(layer, inp.values)) {
        errors.push({ code: "invalid_layer", layer });
        return;
      }
      const values: Record<string, unknown> = clonePlain(inp.values);
      normSets(values);
      layers.push(clonePlain({ layer, origin, revision: inp.revision, values, grants: inp.grants ?? {} }) as CLayer);
    };
    const wtDef = pack.activeWorkType?.settingsDefaults;
    for (const l of C.SETTINGS_LAYERS) {
      if (l === "defaults") continue;
      if (l === "work_type" && wtDef && Object.keys(wtDef).length > 0)
        add("work_type", { revision: defRev, values: wtDef }, "pack_overlay");
      if (l !== "session") add(l, raw[l]);
      else if (raw.session !== undefined) {
        const s = raw.session;
        if (!isPlainObject(s)) errors.push({ code: "invalid_layer", layer: "session" });
        else if ("values" in s || "revision" in s) add("session", s);
        else if (Object.keys(s).some((k) => k !== "item" && k !== "run"))
          errors.push({ code: "invalid_layer", layer: "session" });
        else {
          add("session", s.item, "session_item");
          add("session", s.run, "session_run");
        }
      }
    }
  }

  const defPre = presets?.get(pack.common?.defaultPolicyPreset);
  const supPre = presets?.get("supervised");
  badIn(Boolean(defPre && supPre && !defPre.widenRelativeToSupervised), "default_preset");
  if (errors.length > 0 || !presets || !defPre || !supPre) return err(errors);

  const caps: Record<string, number> = {};
  const vers: Record<string, string> = {};
  const migs: Record<string, "never" | "eligible_boundary"> = {};
  const binds: Record<string, { chain: string[]; distinct_provider_from?: string }> = clonePlain(pack.bindings ?? {});
  for (const wt of pack.workTypes ?? []) {
    const id = wt.definition.typeId;
    vers[id] = C.settingsMemberDefaults["project.work_types.{id}.pack_version"];
    migs[id] = C.settingsMemberDefaults["pack.work_type.{id}.migrate_in_flight"];
    for (const e of wt.definition.edges) if (e.cap !== undefined) caps[`${id}.${e.edgeId}`] = e.cap;
    for (const [r, b] of Object.entries(wt.settingsDefaults?.["project.bindings.{role}"] ?? {}))
      if (b && !Object.hasOwn(binds, r)) binds[r] = clonePlain(b);
  }

  const layer1: Record<string, unknown> = { ...clonePlain(C.settingsDefaults), ...clonePlain(hostPatch) };
  for (const k of ALL_KEYS) if (isTmpl(k)) layer1[k] = {};
  Object.assign(layer1, {
    "project.skills.source": pack.common.defaultSkillsSource,
    "project.trust.sources": sortSet(pack.common.defaultTrustSources),
    "policy.hard_deny": sortSet([...MANDATORY_FLOOR_IDS, ...pack.common.hardDenyFloor, ...defPre.extraHardDeny]),
    "project.boundary": boundary,
    "session.skills": sortSet(pack.common.commonSkills),
    "session.tools": sortSet(pack.common.commonTools),
    "project.work_types.{id}.pack_version": vers,
    "pack.work_type.{id}.migrate_in_flight": migs,
    "work_type.{id}.loop_caps.{edge}": caps,
    "project.bindings.{role}": binds,
    "decide.thresholds.{kind}": clonePlain(pack.decisionThresholds ?? {}),
    "policy.preset": defPre.presetId,
    ...clonePlain(defPre.policyValues),
    ...clonePlain(defPre.workSettingValues),
  });

  const pLayer = layers.find((l) => l.layer === "project");
  const pVals = pLayer?.values ?? {};
  const pRev = pLayer?.revision ?? defRev;
  const pGrants = pLayer?.grants ?? {};
  const widenMap = (isPlainObject(pVals["policy.widen.{ruleId}"]) ? pVals["policy.widen.{ruleId}"] : {}) as Readonly<
    Record<string, C.PolicyWidenDelta>
  >;
  const deltas = new Map<C.WidenablePolicyKey, { readonly ruleId: string; readonly delta: C.PolicyWidenDelta }>();
  for (const [ruleId, delta] of Object.entries(widenMap)) {
    if (deltas.has(delta.targetKey)) errors.push({ code: "duplicate_widen_target", key: delta.targetKey, ruleId });
    else deltas.set(delta.targetKey, { ruleId, delta });
  }

  const preDelta = deltas.get("policy.preset");
  const selId = (
    preDelta?.delta.targetKey === "policy.preset" ? preDelta.delta.toValue : (pVals["policy.preset"] ?? defPre.presetId)
  ) as C.PolicyPreset["presetId"];
  const sel = presets.get(selId);
  if (!sel) return err([...errors, { code: "invalid_input", detail: "selected_preset" }]);
  const pickedPre = preDelta !== undefined || Object.hasOwn(pVals, "policy.preset");

  const bases: Record<string, unknown> = { ...layer1 };
  for (const [k, val] of Object.entries(sel.policyValues)) {
    bases[k] = sel.widenRelativeToSupervised ? supPre.policyValues[k as keyof C.PolicyPreset["policyValues"]] : val;
  }
  for (const key of ALL_KEYS) {
    if (!isWiden(key, layer1[key]) || !isOrdered(key)) continue;
    const de = deltas.get(key);
    const dir = Object.hasOwn(pVals, key);
    const rule = ruleFor(key);
    if (de) {
      if (rule(bases[key], de.delta.fromBaseline).cmp !== "equal")
        errors.push({ code: "widen_baseline_mismatch", key, ruleId: de.ruleId });
      else if (rule(de.delta.fromBaseline, de.delta.toValue).cmp !== "looser")
        errors.push({ code: "widen_not_strictly_wider", key, ruleId: de.ruleId });
      if (dir && rule(pVals[key], de.delta.toValue).cmp !== "equal")
        errors.push({ code: "conflicting_direct_edit", key });
    } else {
      const cand = dir ? pVals[key] : Object.hasOwn(sel.policyValues, key) ? prop(sel.policyValues, key) : undefined;
      if (cand !== undefined && ["looser", "mixed", "conflict"].includes(rule(bases[key], cand).cmp))
        errors.push({ code: "loosened_without_widen", key });
    }
  }
  if (errors.length > 0) return err(errors);

  const values: Record<string, unknown> = {};
  const provenance: Record<string, unknown> = {};
  const contributions: Record<string, readonly LayerContribution[]> = {};
  const rec = (k: Key, val: unknown, w: LayerContribution, cs: readonly LayerContribution[]) => {
    values[k] = val;
    provenance[k] = mkProv(k, w);
    contributions[pathId(k)] = cs;
  };
  const resSet = (k: Key, mid: readonly LayerContribution[], pre?: C.Id, keep?: (x: string) => boolean) => {
    const seed = mkC("defaults", defRev, layer1[k], pre);
    const cs = [
      seed,
      ...mid,
      ...layers.filter((l) => Object.hasOwn(l.values, k)).map((l) => layerC(l, l.values[k], k)),
    ];
    cs.sort((a, b) => C.SETTINGS_LAYERS.indexOf(a.layer) - C.SETTINGS_LAYERS.indexOf(b.layer));
    const list = sortSet(cs.flatMap((c) => (isStrs(c.value) ? c.value : [])));
    rec(k, keep ? list.filter(keep) : list, cs.at(-1) ?? seed, cs);
  };

  const pDeny =
    pickedPre && sel.extraHardDeny.length > 0 ? [mkC("project", pRev, sortSet(sel.extraHardDeny), sel.presetId)] : [];
  resSet("policy.hard_deny", pDeny, defPre.extraHardDeny.length > 0 ? defPre.presetId : undefined);
  resSet("policy.protected_paths", []);
  const denySet = new Set<string>(values["policy.hard_deny"] as readonly string[]);
  const mids = (wt?: readonly string[], r?: readonly string[], st?: readonly string[]) =>
    (
      [
        ["work_type", wt],
        ["role", r],
        ["stage", st],
      ] as const
    ).flatMap(([l, xs]) => (xs?.length ? [mkC(l, defRev, sortSet(xs), undefined, undefined, "pack_overlay")] : []));
  resSet(
    "session.skills",
    mids(pack.activeWorkType?.workTypeSkills, pack.activeRole?.skills, pack.activeStage?.skills),
    undefined,
    (n) => !denySet.has(`skill:${n}`),
  );
  resSet(
    "session.tools",
    mids(pack.activeWorkType?.workTypeTools, pack.activeRole?.tools, pack.activeStage?.tools),
    undefined,
    (n) => !denySet.has(`tool:${n}`),
  );

  const redOrd = (
    key: OrderedKey,
    defC: LayerContribution | undefined,
    low: readonly LayerContribution[],
    hi: readonly LayerContribution[],
  ) => {
    const base = low.length > 0 ? low : defC ? [defC] : [];
    const first = base[0];
    if (!first) return undefined;
    const rule = ruleFor(key);
    const ops = [...base, ...hi];
    let cur: unknown = first.value;
    for (const [i, op] of ops.entries()) {
      const s = rule(cur, op.value);
      if (i >= base.length && (s.cmp === "looser" || s.cmp === "mixed")) {
        errors.push({ code: "loosened_above_project", key, layer: op.layer });
        return undefined;
      }
      if (s.err !== undefined) {
        errors.push({ code: s.err === "duration_conflict" ? "duration_conflict" : "unit_conflict", key });
        return undefined;
      }
      cur = s.met;
    }
    return {
      val: clonePlain(cur),
      winner: [...ops].reverse().find((c) => rule(c.value, cur).cmp === "equal") ?? ops.at(-1) ?? first,
    };
  };

  for (const key of ALL_KEYS) {
    if (
      key === "policy.hard_deny" ||
      key === "policy.protected_paths" ||
      key === "session.skills" ||
      key === "session.tools"
    )
      continue;
    if (isTmpl(key)) {
      const bMap = isPlainObject(layer1[key]) ? layer1[key] : {};
      const resM: Record<string, unknown> = {};
      const provM: Record<string, C.SettingsKeyProvenance> = {};
      const mems = sortSet([
        ...Object.keys(bMap),
        ...layers.flatMap((l) => (isPlainObject(l.values[key]) ? Object.keys(l.values[key]) : [])),
      ]);
      for (const m of mems) {
        const defC = Object.hasOwn(bMap, m) ? mkC("defaults", defRev, bMap[m]) : undefined;
        const rid = key === "policy.widen.{ruleId}" ? m : undefined;
        const ownC = layers
          .filter((l) => isPlainObject(l.values[key]) && Object.hasOwn(l.values[key], m))
          .map((l) => layerC(l, (l.values[key] as Rec)[m], key, m, rid));
        const all = [...(defC ? [defC] : []), ...ownC];
        const last = all.at(-1);
        if (!last) continue;
        const r = isOrdered(key)
          ? redOrd(
              key,
              defC,
              ownC.filter((c) => !aboveProj(c.layer)),
              ownC.filter((c) => aboveProj(c.layer)),
            )
          : { val: clonePlain(last.value), winner: last };
        if (r) {
          resM[m] = r.val;
          provM[m] = mkProv(key, r.winner);
          contributions[pathId(key, m)] = all;
        }
      }
      values[key] = resM;
      provenance[key] = provM;
    } else if (C.settingsKeyMeta[key].merge === "override") {
      const seed = mkC("defaults", defRev, layer1[key]);
      const cs = [
        seed,
        ...layers.filter((l) => Object.hasOwn(l.values, key)).map((l) => layerC(l, l.values[key], key)),
      ];
      const w = cs.at(-1) ?? seed;
      rec(key, clonePlain(w.value), w, cs);
    } else if (isOrdered(key)) {
      const inPol = Object.hasOwn(sel.policyValues, key);
      const inWk = Object.hasOwn(sel.workSettingValues, key);
      const rule = ruleFor(key);
      const defC = mkC("defaults", defRev, layer1[key], inPol || inWk ? defPre.presetId : undefined);
      const low = layers
        .filter((l) => l.layer !== "project" && !aboveProj(l.layer) && Object.hasOwn(l.values, key))
        .map((l) => layerC(l, l.values[key], key));
      const hi = layers
        .filter((l) => aboveProj(l.layer) && Object.hasOwn(l.values, key))
        .map((l) => layerC(l, l.values[key], key));
      const projC: LayerContribution[] = [];
      const de = isWiden(key, layer1[key]) ? deltas.get(key) : undefined;
      if (de) {
        const bl = pickedPre && inPol ? "project" : "defaults";
        const bPre = inPol ? (sel.widenRelativeToSupervised ? supPre.presetId : sel.presetId) : undefined;
        projC.push(mkC(bl, bl === "project" ? pRev : defRev, bases[key], bPre));
        projC.push(
          mkC(
            "project",
            pRev,
            de.delta.toValue,
            key === "policy.preset" ? sel.presetId : undefined,
            grantOf(pGrants, key, undefined, de.ruleId),
            undefined,
            de.ruleId,
          ),
        );
      } else if (inPol || inWk) {
        const pv = inPol ? prop(sel.policyValues, key) : prop(sel.workSettingValues, key);
        if (pickedPre) projC.push(mkC("project", pRev, pv, sel.presetId));
        if (Object.hasOwn(pVals, key)) {
          const s = rule(pv, pVals[key]);
          const v = s.err === undefined ? s.met : pVals[key];
          projC.push(
            mkC("project", pRev, v, rule(v, pv).cmp === "equal" ? sel.presetId : undefined, grantOf(pGrants, key)),
          );
        }
      } else if (Object.hasOwn(pVals, key))
        projC.push(mkC("project", pRev, pVals[key], undefined, grantOf(pGrants, key)));
      const actP = projC.at(-1);
      const lowOps = [...low, ...(actP ? [actP] : isWiden(key, layer1[key]) && low.length > 0 ? [defC] : [])];
      const r = redOrd(key, defC, lowOps, hi);
      if (r)
        rec(
          key,
          r.val,
          r.winner,
          lowOps.length === 0 ? [defC, ...hi] : [...(projC.length > 1 ? [] : [defC]), ...low, ...projC, ...hi],
        );
    }
  }
  if (errors.length > 0) return err(errors);
  normSets(values);

  const pMap = isPlainObject(pVals["project.bindings.{role}"])
    ? (pVals["project.bindings.{role}"] as RoleBindingMap)
    : {};
  const narrower = layers.some((l) => aboveProj(l.layer) && Object.hasOwn(l.values, "project.bindings.{role}"));
  const projBinds = narrower ? { ...(layer1["project.bindings.{role}"] as RoleBindingMap), ...pMap } : undefined;
  const bc = validateBindingChains({
    bindings: values["project.bindings.{role}"] as RoleBindingMap,
    profiles: values["user.model_profiles.{id}"] as C.SettingsValues["user.model_profiles.{id}"],
    requiredRoles: inputs.requiredRoles ?? [],
    roles: pack.roles,
    projectBindings: projBinds,
    hostProviders: host.providers,
  });
  if (!bc.ok) return err([{ code: "binding_invalid", error: bc.error }]);
  for (const c of C.settingsConstraints as readonly { readonly key: Key; readonly atLeast: Key }[]) {
    const a = parseDur(values[c.key]);
    const b = parseDur(values[c.atLeast]);
    if (!a || !b || a.kind !== b.kind || a.n < b.n)
      errors.push({ code: "constraint_violated", key: c.key, atLeast: c.atLeast });
  }
  if (errors.length > 0) return err(errors);
  if (!C.validateSettingsValues(values) || !C.validateSettingsProvenance(provenance))
    return err([{ code: "invalid_input", detail: "resolved_contract_validation" }]);
  return ok(deepFreeze({ values, provenance, contributions }));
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
    return {
      direction: d && a ? "mixed" : d ? "loosen" : "tighten",
      applyPoints: [...("tighten" in meta.apply ? meta.apply.tighten : [meta.apply.at])],
    };
  }
  if (isOrdered(k) && "tighten" in meta.apply) {
    const t = meta.apply.tighten;
    const l = meta.apply.loosen ?? t;
    const c = prev === undefined ? "tighter" : next === undefined ? "looser" : ruleFor(k)(prev, next).cmp;
    if (c === "tighter") return { direction: "tighten", applyPoints: [...t] };
    if (c === "looser") return { direction: "loosen", applyPoints: [...l] };
    return c === "mixed" || c === "conflict"
      ? { direction: "mixed", applyPoints: [...new Set([...t, ...l])] }
      : { direction: "unordered", applyPoints: [...l] };
  }
  return {
    direction: "unordered",
    applyPoints: [C.settingsApplyPoint(k, after) ?? ("at" in meta.apply ? meta.apply.at : "next_session")],
  };
}

export function diff(before: Resolved, after: Resolved): readonly KeyChange[] {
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
        : isOrdered(key)
          ? cs.filter((c) => ruleFor(key)(c.value, value).cmp !== "equal")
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
