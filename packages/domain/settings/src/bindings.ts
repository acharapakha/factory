import * as C from "@acharapakha/factory-contracts";
import { err, ok, type Result, type Transition } from "@acharapakha/factory-contracts/kernel";
import { type Builders, type InvalidTransition, machine } from "./machine.ts";
import * as remM from "./machines/binding_removal.generated.ts";
import * as appM from "./machines/settings_apply.generated.ts";
import * as revM from "./machines/settings_revision.generated.ts";
import { collectUnique, deepSame, isPlainObject, own } from "./plain.ts";

export type ProviderId = C.SettingsMemberValue<"user.model_profiles.{id}">["provider"];
export type BindingRemovalMode = C.SettingsValues["project.bindings.removal_mode"];
export type SettingsRevisionRejection =
  | "FORBIDDEN_AGENT_CONFIG_WRITE"
  | "SETTINGS_VALIDATION_FAILED"
  | "INVARIANT_FLOOR_VIOLATION"
  | "STEP_UP_OR_CITATION_REQUIRED"
  | "stale_revision"
  | "EMPTY_ACTIVE_BINDING";
export type SettingsRevisionState =
  | { readonly tag: "draft_patch" }
  | { readonly tag: "awaiting_step_up"; readonly widenGate: "t3" | "t3_citation" }
  | { readonly tag: "validating_concurrency" }
  | { readonly tag: "committed"; readonly revision: number }
  | { readonly tag: "rejected"; readonly reason: SettingsRevisionRejection };
type Gate = "none" | "t3" | "t3_citation";
type DraftEv = {
  readonly type: "draft_checked";
  readonly actorKind: "owner" | "agent";
  readonly valid: boolean;
  readonly floorValid: boolean;
  readonly widenGate: Gate;
};
type ConcEv = {
  readonly type: "concurrency_checked";
  readonly revisionMatches: boolean;
  readonly activeBindingsNonEmpty: boolean;
  readonly nextRevision: number;
};
export type SettingsRevisionEvent =
  | DraftEv
  | { readonly type: "step_up_result"; readonly stepUpVerified: boolean; readonly grantVerified: boolean }
  | ConcEv;

type ApplyCtx = { readonly key: C.SettingsKey; readonly point: C.SettingsApplyPoint };
export type SettingsApplyState = {
  readonly [T in appM.SettingsApplyTag]: ApplyCtx & { readonly tag: T };
}[appM.SettingsApplyTag];
export type SettingsApplyEvent =
  | { readonly type: "apply_classified"; readonly direction: "tighten" | "loosen" | "unordered" }
  | { readonly type: "apply_point_reached" }
  | { readonly type: "newer_revision_committed" };

export type BindingRemovalContext = {
  readonly role: string;
  readonly removedProviders: readonly ProviderId[];
  readonly affectedRunIds: readonly string[];
  readonly affectedItemIds: readonly string[];
};
export type BindingRemovalState = {
  readonly [T in remM.BindingRemovalTag]: BindingRemovalContext & { readonly tag: T };
}[remM.BindingRemovalTag];
export type BindingRemovalEvent =
  | {
      readonly type: "removal_committed";
      readonly successorChain: readonly string[];
      readonly mode: BindingRemovalMode;
    }
  | { readonly type: "stop_now_requested" }
  | { readonly type: "all_runs_terminal" }
  | { readonly type: "all_fenced_and_asks_redirected" };
export type BindingRemovalEffect = {
  readonly type: "dispatch_stop_fences";
  readonly role: string;
  readonly itemIds: readonly string[];
  readonly reason: "binding_removed";
};

export type ModelProfileMap = C.SettingsValues["user.model_profiles.{id}"];
export type RoleBindingMap = C.SettingsValues["project.bindings.{role}"];
/** The switches of this machine. A provider without a switch is on. */
export type HostProviderMap = Readonly<Record<ProviderId, C.SettingsValues["machine.providers.claude"]>>;
export type LiveRoleRun = { readonly runId: string; readonly itemId: string; readonly provider: ProviderId };
export type RoleUse = { readonly role: string; readonly runs?: readonly LiveRoleRun[] };
/** One state of the bindings: turning a provider off on the host removes it as much as dropping its profile does. */
type Snap = {
  readonly bindings: RoleBindingMap;
  readonly profiles: ModelProfileMap;
  readonly hostProviders: HostProviderMap;
};
export type BindingChange = {
  readonly before: Snap;
  readonly after: Snap;
  readonly mode?: BindingRemovalMode;
  readonly roles?: readonly C.RoleDefinition[];
  /** The bindings a narrower change is held to, the active work type's defaults included; none for a project change. */
  readonly projectBindings?: RoleBindingMap;
};
type ProfCode = "DUPLICATE_PROFILE" | "UNKNOWN_PROFILE" | "MODEL_CLASS_MISMATCH";
export type BindingError =
  | { readonly code: "INVALID_BINDING_INPUT"; readonly detail: string }
  | {
      readonly code: "EMPTY_ACTIVE_BINDING" | "UNKNOWN_ROLE" | "SELF_DISTINCTION" | "DISTINCTION_REPLACED";
      readonly role: string;
    }
  | { readonly code: ProfCode; readonly role: string; readonly profileId: string }
  | { readonly code: "UNSATISFIABLE_DIVERSITY"; readonly roles: readonly string[] }
  | { readonly code: "REMOVED_PROVIDER_REINTRODUCED"; readonly role: string; readonly provider: ProviderId };
export type RoleRemovalPlan = BindingRemovalContext & {
  readonly mode: BindingRemovalMode;
  readonly machine?: BindingRemovalState;
  readonly effects: readonly BindingRemovalEffect[];
};
export type BindingDelta = {
  readonly removals: readonly RoleRemovalPlan[];
  readonly selectionChangedRoles: readonly string[];
};

type Machine<S, E, F = never> = Transition<S, E, F, InvalidTransition>;

const isGate = (g: unknown): g is Gate => g === "none" || g === "t3" || g === "t3_citation";
const isPos = (v: unknown): v is number => typeof v === "number" && Number.isSafeInteger(v) && v >= 1;
const nonEmpty = (v: unknown): v is string => typeof v === "string" && v !== "";
const rej = (reason: SettingsRevisionRejection) => ({ state: { tag: "rejected", reason } as const, effects: [] });
const toVal = () => ({ state: { tag: "validating_concurrency" } as const, effects: [] });
function draftCode(e: DraftEv): SettingsRevisionRejection {
  if (e.actorKind !== "owner") return "FORBIDDEN_AGENT_CONFIG_WRITE";
  return e.valid !== true || !isGate(e.widenGate) ? "SETTINGS_VALIDATION_FAILED" : "INVARIANT_FLOOR_VIOLATION";
}
function concCode(e: ConcEv): SettingsRevisionRejection {
  if (e.revisionMatches !== true) return "stale_revision";
  return e.activeBindingsNonEmpty !== true ? "EMPTY_ACTIVE_BINDING" : "SETTINGS_VALIDATION_FAILED";
}

const revG: Record<revM.SettingsRevisionGuard, (s: SettingsRevisionState, e: SettingsRevisionEvent) => boolean> = {
  agent_or_invalid_or_floor: (_, e) =>
    e.type === "draft_checked" &&
    (e.actorKind !== "owner" || e.valid !== true || e.floorValid !== true || !isGate(e.widenGate)),
  any_key_widen_gated: (_, e) => e.type === "draft_checked" && (e.widenGate === "t3" || e.widenGate === "t3_citation"),
  step_up_and_grant_verified: (s, e) =>
    s.tag === "awaiting_step_up" &&
    e.type === "step_up_result" &&
    e.stepUpVerified === true &&
    (s.widenGate !== "t3_citation" || e.grantVerified === true),
  revision_mismatch_or_empty_binding: (_, e) =>
    e.type === "concurrency_checked" &&
    (e.revisionMatches !== true || e.activeBindingsNonEmpty !== true || !isPos(e.nextRevision)),
};
const revB: Builders<SettingsRevisionState, SettingsRevisionEvent, never, revM.SettingsRevisionTransitionId> = {
  "draft_patch.draft_checked.rejected": (_, e) => rej(draftCode(e)),
  "draft_patch.draft_checked.awaiting_step_up": (_, e) => ({
    state: { tag: "awaiting_step_up", widenGate: e.widenGate === "t3_citation" ? "t3_citation" : "t3" },
    effects: [],
  }),
  "draft_patch.draft_checked.validating_concurrency": toVal,
  "awaiting_step_up.step_up_result.validating_concurrency": toVal,
  "awaiting_step_up.step_up_result.rejected": () => rej("STEP_UP_OR_CITATION_REQUIRED"),
  "validating_concurrency.concurrency_checked.rejected": (_, e) => rej(concCode(e)),
  "validating_concurrency.concurrency_checked.committed": (_, e) => ({
    state: { tag: "committed", revision: e.nextRevision },
    effects: [],
  }),
};
export const settingsRevisionTransition: Machine<SettingsRevisionState, SettingsRevisionEvent> = machine(
  revM.settingsRevisionStep,
  revG,
  revB,
);

function appTo<T extends appM.SettingsApplyTag>(tag: T) {
  return ({ key, point }: ApplyCtx) => ({
    state: { tag, key, point } as Extract<SettingsApplyState, { readonly tag: T }>,
    effects: [] as const,
  });
}
const appG: Record<appM.SettingsApplyGuard, (s: SettingsApplyState, e: SettingsApplyEvent) => boolean> = {
  immediate_or_tighten: (s, e) =>
    e.type === "apply_classified" && (s.point === "immediate" || e.direction === "tighten"),
};
const appB: Builders<SettingsApplyState, SettingsApplyEvent, never, appM.SettingsApplyTransitionId> = {
  "pending.apply_classified.applied_live": appTo("applied_live"),
  "pending.apply_classified.queued": appTo("queued"),
  "queued.apply_point_reached.activated": appTo("activated"),
  "queued.newer_revision_committed.superseded": appTo("superseded"),
};
export const settingsApplyTransition: Machine<SettingsApplyState, SettingsApplyEvent> = machine(
  appM.settingsApplyStep,
  appG,
  appB,
);

function remTo<T extends Exclude<remM.BindingRemovalTag, "active">>(tag: T) {
  return (s: BindingRemovalContext) => {
    const itemIds = [...new Set(s.affectedItemIds)];
    const st = {
      role: s.role,
      removedProviders: [...s.removedProviders],
      affectedRunIds: [...s.affectedRunIds],
      affectedItemIds: itemIds,
      tag,
    };
    const fence: BindingRemovalEffect = {
      type: "dispatch_stop_fences",
      role: s.role,
      itemIds,
      reason: "binding_removed",
    };
    return {
      state: st as Extract<BindingRemovalState, { readonly tag: T }>,
      effects: tag === "stopping" ? [fence] : [],
    };
  };
}
function okRem(s: BindingRemovalState, e: BindingRemovalEvent, m: BindingRemovalMode): boolean {
  if (e.type !== "removal_committed" || e.mode !== m || s.affectedRunIds.length === 0) return false;
  return Array.isArray(e.successorChain) && e.successorChain.length > 0 && e.successorChain.every(nonEmpty);
}
const remG: Record<remM.BindingRemovalGuard, (s: BindingRemovalState, e: BindingRemovalEvent) => boolean> = {
  chain_nonempty_and_drain: (s, e) => okRem(s, e, "drain"),
  chain_nonempty_and_stop_now: (s, e) => okRem(s, e, "stop_now"),
};
const remB: Builders<BindingRemovalState, BindingRemovalEvent, BindingRemovalEffect, remM.BindingRemovalTransitionId> =
  {
    "active.removal_committed.draining": remTo("draining"),
    "active.removal_committed.stopping": remTo("stopping"),
    "draining.all_runs_terminal.updated": remTo("updated"),
    "stopping.all_fenced_and_asks_redirected.updated": remTo("updated"),
    "draining.stop_now_requested.stopping": remTo("stopping"),
  };
export const bindingRemovalTransition: Machine<BindingRemovalState, BindingRemovalEvent, BindingRemovalEffect> =
  machine(remM.bindingRemovalStep, remG, remB);

const noNull = (m: unknown): m is Readonly<Record<string, unknown>> =>
  isPlainObject(m) && !Object.values(m).includes(null);
const isProfs = (m: unknown): m is ModelProfileMap =>
  noNull(m) && C.validateSettingsPatchForUser({ "user.model_profiles.{id}": m });
const isBinds = (m: unknown): m is RoleBindingMap =>
  noNull(m) && C.validateSettingsPatchForProject({ "project.bindings.{role}": m });

function disabledHostProviders(host: unknown): ReadonlySet<ProviderId> | undefined {
  if (!isPlainObject(host)) return undefined;
  const out = new Set<ProviderId>();
  for (const [p, e] of Object.entries(host)) {
    if (!isPlainObject(e) || !nonEmpty(e.adapter) || !nonEmpty(e.image)) return undefined;
    if ((e.adapter === "disabled") !== (e.image === "disabled")) return undefined;
    if (e.adapter === "disabled") out.add(p);
  }
  return out;
}

const profilesOf = (chain: readonly string[], profs: ModelProfileMap): readonly ModelProfileMap[string][] =>
  chain.flatMap((id) => own(profs, id) ?? []);
function diversityOk(
  active: ReadonlyMap<string, readonly ProviderId[]>,
  edges: readonly (readonly [string, string])[],
): boolean {
  const rel = edges.filter(([a, b]) => active.has(a) && active.has(b));
  const roles = [...new Set(rel.flat())].sort();
  const pick = new Map<string, ProviderId>();
  const dfs = (i: number): boolean => {
    const r = roles[i];
    if (r === undefined) return true;
    for (const p of active.get(r) ?? []) {
      if (rel.some(([a, b]) => (a === r && pick.get(b) === p) || (b === r && pick.get(a) === p))) continue;
      pick.set(r, p);
      if (dfs(i + 1)) return true;
      pick.delete(r);
    }
    return false;
  };
  return rel.length === 0 || dfs(0);
}

type ChainIn = {
  readonly bindings: RoleBindingMap;
  readonly profiles: ModelProfileMap;
  readonly requiredRoles: readonly string[];
  readonly roles?: readonly C.RoleDefinition[] | undefined;
  /** What the layers below bind: `bindings` keeps their providers and distinctions, and binds no role they leave out. */
  readonly projectBindings?: RoleBindingMap | undefined;
  readonly hostProviders?: HostProviderMap | undefined;
};

export function validateBindingChains(inp: ChainIn): Result<void, BindingError> {
  const { bindings, profiles, requiredRoles, roles, projectBindings, hostProviders } = inp;
  if (!isBinds(bindings) || !isProfs(profiles)) return err({ code: "INVALID_BINDING_INPUT", detail: "maps" });
  if (projectBindings !== undefined && !isBinds(projectBindings))
    return err({ code: "INVALID_BINDING_INPUT", detail: "project" });
  const defs =
    roles === undefined
      ? new Map<string, C.RoleDefinition>()
      : collectUnique<string, C.RoleDefinition>(roles, C.validateRoleDefinition, (d) => d.roleId);
  const disabled = hostProviders === undefined ? undefined : disabledHostProviders(hostProviders);
  if (!defs || (hostProviders !== undefined && !disabled))
    return err({ code: "INVALID_BINDING_INPUT", detail: "defs_or_host" });
  for (const r of requiredRoles) {
    if (defs.size > 0 && !defs.has(r)) return err({ code: "UNKNOWN_ROLE", role: r });
    if ((own(bindings, r)?.chain.length ?? 0) === 0) return err({ code: "EMPTY_ACTIVE_BINDING", role: r });
  }
  const active = new Map<string, readonly ProviderId[]>();
  const edges: (readonly [string, string])[] = [];
  for (const role of Object.keys(bindings).sort()) {
    const entry = own(bindings, role);
    if (!entry) continue;
    const def = defs.get(role);
    if (defs.size > 0 && !def) return err({ code: "UNKNOWN_ROLE", role });
    const project = projectBindings && own(projectBindings, role);
    const other = entry.distinct_provider_from ?? project?.distinct_provider_from;
    if (project?.distinct_provider_from !== undefined && other !== project.distinct_provider_from)
      return err({ code: "DISTINCTION_REPLACED", role });
    if (other !== undefined) {
      if (other === role) return err({ code: "SELF_DISTINCTION", role });
      if (defs.size > 0 && !defs.has(other)) return err({ code: "UNKNOWN_ROLE", role: other });
      edges.push([role, other]);
    }
    const seen = new Set<string>();
    const provs = new Set<ProviderId>();
    const allowed = projectBindings && new Set(profilesOf(project?.chain ?? [], profiles).map((p) => p.provider));
    for (const profileId of entry.chain) {
      if (seen.has(profileId)) return err({ code: "DUPLICATE_PROFILE", role, profileId });
      seen.add(profileId);
      const p = own(profiles, profileId);
      if (!p) return err({ code: "UNKNOWN_PROFILE", role, profileId });
      if (def && p.modelClass !== def.modelClass) return err({ code: "MODEL_CLASS_MISMATCH", role, profileId });
      if (allowed && !allowed.has(p.provider))
        return err({ code: "REMOVED_PROVIDER_REINTRODUCED", role, provider: p.provider });
      if (!disabled?.has(p.provider)) provs.add(p.provider);
    }
    if (entry.chain.length > 0 && provs.size === 0 && requiredRoles.includes(role))
      return err({ code: "EMPTY_ACTIVE_BINDING", role });
    if (provs.size > 0) active.set(role, [...provs]);
  }
  for (const [id, d] of defs) {
    for (const o of d.distinctProviderFrom ?? []) {
      if (o === id) return err({ code: "SELF_DISTINCTION", role: id });
      edges.push([id, o]);
    }
  }
  if (diversityOk(active, edges)) return ok(undefined);
  return err({
    code: "UNSATISFIABLE_DIVERSITY",
    roles: [...new Set(edges.flat())].filter((r) => active.has(r)).sort(),
  });
}

const isProvider = (p: unknown) => typeof p === "string" && /^[a-z][a-z0-9_-]{0,63}$/.test(p);
const okRun = (r: unknown): r is LiveRoleRun =>
  isPlainObject(r) && nonEmpty(r.runId) && nonEmpty(r.itemId) && isProvider(r.provider);
const okUse = (u: unknown): u is RoleUse =>
  isPlainObject(u) && nonEmpty(u.role) && (u.runs === undefined || (Array.isArray(u.runs) && u.runs.every(okRun)));

export function validateBindingChange(
  change: BindingChange,
  uses: readonly RoleUse[],
): Result<BindingDelta, BindingError> {
  const b = isPlainObject(change) ? change.before : undefined;
  const a = isPlainObject(change) ? change.after : undefined;
  const mode = isPlainObject(change) ? (change.mode ?? C.settingsDefaults["project.bindings.removal_mode"]) : undefined;
  const offB = disabledHostProviders(b?.hostProviders);
  const offA = disabledHostProviders(a?.hostProviders);
  if (!isPlainObject(b) || !isPlainObject(a) || !isBinds(b.bindings) || !isProfs(b.profiles) || !offB || !offA) {
    return err({ code: "INVALID_BINDING_INPUT", detail: "change" });
  }
  if (!Array.isArray(uses) || !uses.every(okUse) || (mode !== "drain" && mode !== "stop_now")) {
    return err({ code: "INVALID_BINDING_INPUT", detail: "uses_or_mode" });
  }
  const reqRoles = [...new Set(uses.map((u) => u.role))].sort();
  const chk = validateBindingChains({ ...change, ...a, requiredRoles: reqRoles });
  if (!chk.ok) return chk;
  const runs = new Map<string, LiveRoleRun[]>();
  for (const u of uses) runs.set(u.role, [...(runs.get(u.role) ?? []), ...(u.runs ?? [])]);
  const removals: RoleRemovalPlan[] = [];
  const selectionChangedRoles: string[] = [];
  for (const role of [...new Set([...Object.keys(b.bindings), ...Object.keys(a.bindings)])].sort()) {
    const prev = own(b.bindings, role);
    const next = own(a.bindings, role);
    const prevUse = profilesOf(prev?.chain ?? [], b.profiles).filter((p) => !offB.has(p.provider));
    const nextUse = profilesOf(next?.chain ?? [], a.profiles).filter((p) => !offA.has(p.provider));
    const removedProviders = [...new Set(prevUse.map((p) => p.provider))]
      .filter((p) => !nextUse.some((n) => n.provider === p))
      .sort();
    if (removedProviders.length === 0) {
      if (!deepSame(prevUse, nextUse) || prev?.distinct_provider_from !== next?.distinct_provider_from)
        selectionChangedRoles.push(role);
      continue;
    }
    const hit = (runs.get(role) ?? []).filter((r) => removedProviders.includes(r.provider));
    const ctx = {
      role,
      removedProviders,
      affectedRunIds: [...new Set(hit.map((r) => r.runId))],
      affectedItemIds: [...new Set(hit.map((r) => r.itemId))],
    };
    if (ctx.affectedRunIds.length === 0) {
      removals.push({ ...ctx, mode, effects: [] });
      continue;
    }
    const step = bindingRemovalTransition(
      { ...ctx, tag: "active" },
      { type: "removal_committed", successorChain: next?.chain ?? [], mode },
    );
    if (!step.ok) return err({ code: "EMPTY_ACTIVE_BINDING", role });
    removals.push({ ...ctx, mode, machine: step.value.state, effects: step.value.effects });
  }
  return ok({ removals, selectionChangedRoles });
}
