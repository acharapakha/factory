import type { RoleDefinition, SettingsValues } from "@acharapakha/factory-contracts";
import { settingsDefaults, validateRoleDefinition } from "@acharapakha/factory-contracts";
import { err, ok, type Result } from "@acharapakha/factory-kernel";
import {
  type BindingRemovalEffect,
  type BindingRemovalMode,
  type BindingRemovalState,
  bindingRemovalTransition,
  type ProviderId,
} from "./revision.ts";

export type ModelProfileMap = SettingsValues["user.model_profiles.{id}"];
export type RoleBindingMap = SettingsValues["project.bindings.{role}"];

export interface HostProviderMap {
  readonly claude: SettingsValues["machine.providers.claude"];
  readonly codex: SettingsValues["machine.providers.codex"];
  readonly agy: SettingsValues["machine.providers.agy"];
}

export interface LiveRoleRun {
  readonly runId: string;
  readonly itemId: string;
  readonly provider: ProviderId;
}

export interface RoleUse {
  readonly role: string;
  readonly runs?: readonly LiveRoleRun[];
}

export interface BindingChange {
  readonly before: { readonly bindings: RoleBindingMap; readonly profiles: ModelProfileMap };
  readonly after: { readonly bindings: RoleBindingMap; readonly profiles: ModelProfileMap };
  readonly mode?: BindingRemovalMode;
  readonly roles?: readonly RoleDefinition[];
  readonly projectBindings?: RoleBindingMap;
  readonly projectProfiles?: ModelProfileMap;
  readonly hostProviders?: HostProviderMap;
}

export type BindingError =
  | { readonly code: "INVALID_BINDING_INPUT"; readonly detail: string }
  | { readonly code: "EMPTY_ACTIVE_BINDING"; readonly role: string }
  | { readonly code: "UNKNOWN_ROLE"; readonly role: string }
  | { readonly code: "DUPLICATE_PROFILE"; readonly role: string; readonly profileId: string }
  | { readonly code: "UNKNOWN_PROFILE"; readonly role: string; readonly profileId: string }
  | { readonly code: "MODEL_CLASS_MISMATCH"; readonly role: string; readonly profileId: string }
  | { readonly code: "SELF_DISTINCTION"; readonly role: string }
  | { readonly code: "UNSATISFIABLE_DIVERSITY"; readonly roles: readonly string[] }
  | { readonly code: "REMOVED_PROVIDER_REINTRODUCED"; readonly role: string; readonly provider: ProviderId };

export interface RoleRemovalPlan {
  readonly role: string;
  readonly removedProviders: readonly ProviderId[];
  readonly mode: BindingRemovalMode;
  readonly affectedRunIds: readonly string[];
  readonly affectedItemIds: readonly string[];
  readonly machine?: BindingRemovalState;
  readonly effects: readonly BindingRemovalEffect[];
}

export interface BindingDelta {
  readonly removals: readonly RoleRemovalPlan[];
  readonly selectionChangedRoles: readonly string[];
}

const PROVIDERS: readonly ProviderId[] = ["claude", "codex", "agy"];

export function isPlainObject(value: unknown): value is Readonly<Record<string, unknown>> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  const proto: object | null = Object.getPrototypeOf(value);
  return proto === null || Object.getPrototypeOf(proto) === null;
}

const nonEmpty = (v: unknown): v is string => typeof v === "string" && v !== "";
const isProvider = (v: unknown): v is ProviderId => typeof v === "string" && PROVIDERS.some((p) => p === v);

function own<T>(map: Readonly<Record<string, T>>, key: string): T | undefined {
  return Object.hasOwn(map, key) ? map[key] : undefined;
}

function isProfileMap(map: unknown): map is ModelProfileMap {
  if (!isPlainObject(map)) return false;
  return Object.values(map).every(
    (p) =>
      isPlainObject(p) && isProvider(p.provider) && nonEmpty(p.model) && nonEmpty(p.effort) && nonEmpty(p.modelClass),
  );
}

function isBindingMap(map: unknown): map is RoleBindingMap {
  if (!isPlainObject(map)) return false;
  return Object.values(map).every(
    (b) =>
      isPlainObject(b) &&
      Array.isArray(b.chain) &&
      b.chain.every(nonEmpty) &&
      (b.distinct_provider_from === undefined || nonEmpty(b.distinct_provider_from)),
  );
}

export function enabledHostProviders(host: HostProviderMap): ReadonlySet<ProviderId> | undefined {
  if (!isPlainObject(host)) return undefined;
  const active = new Set<ProviderId>();
  for (const p of PROVIDERS) {
    const entry = host[p];
    if (!isPlainObject(entry) || !nonEmpty(entry.adapter) || !nonEmpty(entry.image)) return undefined;
    const disabled = entry.adapter === "disabled" || entry.image === "disabled";
    if (disabled && (entry.adapter !== "disabled" || entry.image !== "disabled")) return undefined;
    if (!disabled) active.add(p);
  }
  return active;
}

function providerSetOf(chain: readonly string[], profiles: ModelProfileMap): ReadonlySet<ProviderId> {
  const out = new Set<ProviderId>();
  for (const id of chain) {
    const profile = own(profiles, id);
    if (profile !== undefined) out.add(profile.provider);
  }
  return out;
}

/** Backtracking graph-coloring check over the active roles (at most 5 roles and 3 providers). */
function diversitySatisfiable(
  roleProviders: ReadonlyMap<string, readonly ProviderId[]>,
  edges: readonly (readonly [string, string])[],
): boolean {
  const relevant = edges.filter(([a, b]) => roleProviders.has(a) && roleProviders.has(b));
  if (relevant.length === 0) return true;
  const constrained = [...new Set(relevant.flat())].sort();
  const chosen = new Map<string, ProviderId>();

  const search = (index: number): boolean => {
    const role = constrained[index];
    if (role === undefined) return true;
    const options = roleProviders.get(role) ?? [];
    for (const provider of options) {
      const clash = relevant.some(
        ([a, b]) => (a === role && chosen.get(b) === provider) || (b === role && chosen.get(a) === provider),
      );
      if (clash) continue;
      chosen.set(role, provider);
      if (search(index + 1)) return true;
      chosen.delete(role);
    }
    return false;
  };
  return search(0);
}

export interface ChainValidationInput {
  readonly bindings: RoleBindingMap;
  readonly profiles: ModelProfileMap;
  readonly requiredRoles: readonly string[];
  readonly roles?: readonly RoleDefinition[];
  readonly projectBindings?: RoleBindingMap;
  readonly projectProfiles?: ModelProfileMap;
  readonly hostProviders?: HostProviderMap;
}

/** Pure validation of role binding chains, model classes, host availability, diversity and scope narrowing. */
export function validateBindingChains(input: ChainValidationInput): Result<void, BindingError> {
  const { bindings, profiles, requiredRoles, roles, projectBindings, projectProfiles, hostProviders } = input;
  if (!isBindingMap(bindings) || !isProfileMap(profiles)) {
    return err({ code: "INVALID_BINDING_INPUT", detail: "bindings_or_profiles" });
  }
  const roleDefs = new Map<string, RoleDefinition>();
  if (roles !== undefined) {
    if (!Array.isArray(roles) || !roles.every(validateRoleDefinition)) {
      return err({ code: "INVALID_BINDING_INPUT", detail: "roles" });
    }
    for (const def of roles) {
      if (roleDefs.has(def.roleId)) return err({ code: "INVALID_BINDING_INPUT", detail: "duplicate_role_definition" });
      roleDefs.set(def.roleId, def);
    }
  }
  let enabledProviders: ReadonlySet<ProviderId> | undefined;
  if (hostProviders !== undefined) {
    enabledProviders = enabledHostProviders(hostProviders);
    if (enabledProviders === undefined) return err({ code: "INVALID_BINDING_INPUT", detail: "host_providers" });
  }
  if (projectBindings !== undefined && !isBindingMap(projectBindings)) {
    return err({ code: "INVALID_BINDING_INPUT", detail: "project_bindings" });
  }
  const baseProfiles = projectProfiles ?? profiles;
  if (!isProfileMap(baseProfiles)) return err({ code: "INVALID_BINDING_INPUT", detail: "project_profiles" });

  for (const role of requiredRoles) {
    if (roleDefs.size > 0 && !roleDefs.has(role)) return err({ code: "UNKNOWN_ROLE", role });
    const entry = own(bindings, role);
    if (entry === undefined || entry.chain.length === 0) return err({ code: "EMPTY_ACTIVE_BINDING", role });
  }

  const activeProvidersByRole = new Map<string, readonly ProviderId[]>();
  const diversityEdges: (readonly [string, string])[] = [];

  for (const role of Object.keys(bindings).sort()) {
    const entry = own(bindings, role);
    if (entry === undefined) continue;
    const def = roleDefs.get(role);
    if (roleDefs.size > 0 && def === undefined) return err({ code: "UNKNOWN_ROLE", role });

    if (entry.distinct_provider_from !== undefined) {
      if (entry.distinct_provider_from === role) return err({ code: "SELF_DISTINCTION", role });
      if (roleDefs.size > 0 && !roleDefs.has(entry.distinct_provider_from)) {
        return err({ code: "UNKNOWN_ROLE", role: entry.distinct_provider_from });
      }
      diversityEdges.push([role, entry.distinct_provider_from]);
    }

    const seenProfiles = new Set<string>();
    const providers = new Set<ProviderId>();
    for (const profileId of entry.chain) {
      if (seenProfiles.has(profileId)) return err({ code: "DUPLICATE_PROFILE", role, profileId });
      seenProfiles.add(profileId);
      const profile = own(profiles, profileId);
      if (profile === undefined) return err({ code: "UNKNOWN_PROFILE", role, profileId });
      if (def !== undefined && profile.modelClass !== def.modelClass) {
        return err({ code: "MODEL_CLASS_MISMATCH", role, profileId });
      }
      if (enabledProviders === undefined || enabledProviders.has(profile.provider)) {
        providers.add(profile.provider);
      }
    }

    if (projectBindings !== undefined) {
      const projectEntry = own(projectBindings, role);
      const allowed = providerSetOf(projectEntry?.chain ?? [], baseProfiles);
      for (const profileId of entry.chain) {
        const profile = own(profiles, profileId);
        if (profile !== undefined && !allowed.has(profile.provider)) {
          return err({ code: "REMOVED_PROVIDER_REINTRODUCED", role, provider: profile.provider });
        }
      }
    }

    if (entry.chain.length > 0) {
      if (providers.size === 0 && requiredRoles.includes(role)) {
        return err({ code: "EMPTY_ACTIVE_BINDING", role });
      }
      if (providers.size > 0) activeProvidersByRole.set(role, [...providers]);
    }
  }

  for (const [roleId, def] of roleDefs) {
    for (const other of def.distinctProviderFrom ?? []) {
      if (other === roleId) return err({ code: "SELF_DISTINCTION", role: roleId });
      diversityEdges.push([roleId, other]);
    }
  }

  if (!diversitySatisfiable(activeProvidersByRole, diversityEdges)) {
    const involved = [...new Set(diversityEdges.flat())].filter((r) => activeProvidersByRole.has(r)).sort();
    return err({ code: "UNSATISFIABLE_DIVERSITY", roles: involved });
  }
  return ok(undefined);
}

function sameChain(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((id, index) => id === b[index]);
}

function validateUses(uses: unknown): uses is readonly RoleUse[] {
  return (
    Array.isArray(uses) &&
    uses.every(
      (u) =>
        isPlainObject(u) &&
        nonEmpty(u.role) &&
        (u.runs === undefined ||
          (Array.isArray(u.runs) &&
            u.runs.every(
              (r) => isPlainObject(r) && nonEmpty(r.runId) && nonEmpty(r.itemId) && isProvider(r.provider),
            ))),
    )
  );
}

/**
 * Validates a role binding change across old and new profile maps, ensuring required roles stay usable
 * and starting a removal machine only when removed providers have live affected runs.
 */
export function validateBindingChange(
  change: BindingChange,
  uses: readonly RoleUse[],
): Result<BindingDelta, BindingError> {
  if (!isPlainObject(change) || !isPlainObject(change.before) || !isPlainObject(change.after)) {
    return err({ code: "INVALID_BINDING_INPUT", detail: "change" });
  }
  if (!isBindingMap(change.before.bindings) || !isProfileMap(change.before.profiles)) {
    return err({ code: "INVALID_BINDING_INPUT", detail: "before" });
  }
  if (!validateUses(uses)) return err({ code: "INVALID_BINDING_INPUT", detail: "uses" });
  const mode = change.mode ?? settingsDefaults["project.bindings.removal_mode"];
  if (mode !== "drain" && mode !== "stop_now") return err({ code: "INVALID_BINDING_INPUT", detail: "mode" });

  const requiredRoles = [...new Set(uses.map((u) => u.role))].sort();
  const chainCheck = validateBindingChains({
    bindings: change.after.bindings,
    profiles: change.after.profiles,
    requiredRoles,
    ...(change.roles !== undefined ? { roles: change.roles } : {}),
    ...(change.projectBindings !== undefined ? { projectBindings: change.projectBindings } : {}),
    ...(change.projectProfiles !== undefined ? { projectProfiles: change.projectProfiles } : {}),
    ...(change.hostProviders !== undefined ? { hostProviders: change.hostProviders } : {}),
  });
  if (!chainCheck.ok) return chainCheck;

  const runsByRole = new Map<string, LiveRoleRun[]>();
  for (const use of uses) {
    const list = runsByRole.get(use.role) ?? [];
    for (const run of use.runs ?? []) list.push(run);
    runsByRole.set(use.role, list);
  }

  const allRoles = [...new Set([...Object.keys(change.before.bindings), ...Object.keys(change.after.bindings)])].sort();
  const removals: RoleRemovalPlan[] = [];
  const selectionChangedRoles: string[] = [];

  for (const role of allRoles) {
    const prevChain = own(change.before.bindings, role)?.chain ?? [];
    const nextChain = own(change.after.bindings, role)?.chain ?? [];
    const prevProviders = providerSetOf(prevChain, change.before.profiles);
    const nextProviders = providerSetOf(nextChain, change.after.profiles);
    const removedProviders = [...prevProviders].filter((p) => !nextProviders.has(p)).sort();

    if (removedProviders.length === 0) {
      if (!sameChain(prevChain, nextChain) || prevProviders.size !== nextProviders.size) {
        selectionChangedRoles.push(role);
      }
      continue;
    }

    const affected = (runsByRole.get(role) ?? []).filter((r) => removedProviders.includes(r.provider));
    const affectedRunIds = [...new Set(affected.map((r) => r.runId))];
    const affectedItemIds = [...new Set(affected.map((r) => r.itemId))];

    if (affectedRunIds.length === 0) {
      removals.push({
        role,
        removedProviders,
        mode,
        affectedRunIds: [],
        affectedItemIds: [],
        effects: [],
      });
      continue;
    }

    if (nextChain.length === 0) return err({ code: "EMPTY_ACTIVE_BINDING", role });
    const stepped = bindingRemovalTransition(
      { tag: "active", role, removedProviders, affectedRunIds, affectedItemIds },
      { type: "removal_committed", successorChain: nextChain, mode },
    );
    if (!stepped.ok) return err({ code: "EMPTY_ACTIVE_BINDING", role });
    removals.push({
      role,
      removedProviders,
      mode,
      affectedRunIds,
      affectedItemIds,
      machine: stepped.value.state,
      effects: stepped.value.effects,
    });
  }

  return ok({ removals, selectionChangedRoles });
}
