// Normalizes and checks a project file's model profiles and role binding chains.
import {
  type RoleDefinition,
  validateId,
  validateSettingsPatchForProject,
  validateSettingsPatchForUser,
  type WorkTypePackEntry,
} from "@acharapakha/factory-contracts";
import { err, ok, type Result } from "@acharapakha/factory-contracts/kernel";
import {
  type BindingError,
  type HostProviderMap,
  type ModelProfileMap,
  type RoleBindingMap,
  validateBindingChange,
} from "@acharapakha/factory-domain/settings";
import { mapping } from "./project-yaml.ts";

export type ProfileProvider = "claude" | "codex";
export type ProjectProfile = ModelProfileMap[string] & { readonly provider: ProfileProvider };

export interface ProjectProfiles {
  readonly profileId: string;
  readonly model: { readonly model: string; readonly effort: string };
  readonly workType: string;
  readonly profiles: ModelProfileMap;
  readonly bindings: RoleBindingMap;
  readonly requiredRoles: readonly string[];
}

export interface ProfileFailure {
  readonly code: string;
  readonly path: readonly string[];
}

export interface ProfileCheckOptions {
  readonly roles?: readonly RoleDefinition[] | undefined;
  readonly workTypes?: readonly WorkTypePackEntry[] | undefined;
}

export interface DeclaredProfiles {
  readonly profileId: string;
  readonly model: { readonly model: string; readonly effort: string };
  readonly workType: string;
  readonly entries: readonly (readonly [string, ProjectProfile])[];
  readonly hasProfiles: boolean;
}

export const DEFAULT_ROLES: readonly RoleDefinition[] = (
  [
    ["lead", "coding", "task_branch"],
    ["researcher", "research", "none"],
    ["architect", "deep_reasoning", "artifacts_only"],
    ["validator", "review", "none"],
    ["communicator", "fast", "none"],
  ] as const
).map(([roleId, modelClass, writeAccess]) => ({
  schemaVersion: 1,
  roleId,
  description: roleId,
  modelClass,
  writeAccess,
  independentContext: roleId !== "lead",
  quorumEligible: roleId === "architect" || roleId === "validator",
  discretionaryEgress: roleId === "researcher" ? "mode_dependent" : "forbidden",
  modes: roleId === "researcher" ? ["code", "web"] : ["default"],
  skills: [],
  tools: [],
  permittedEffectClasses: [],
}));

const CHECK_HOSTS: HostProviderMap = {
  claude: { adapter: "claude", image: "check" },
  codex: { adapter: "codex", image: "check" },
  agy: { adapter: "disabled", image: "disabled" },
};
const MODEL_CLASSES: readonly RoleDefinition["modelClass"][] = DEFAULT_ROLES.map((r) => r.modelClass);
const PROFILE_FIELDS = ["provider", "model", "effort", "modelClass"];
const SLUG = /^[a-z][a-z0-9_-]{0,63}$/;
const BINDINGS_KEY = "project.bindings.{role}";

const fail = (code: string, ...path: string[]): Result<never, ProfileFailure> => err({ code, path });
const isSlug = (value: unknown): value is string => typeof value === "string" && SLUG.test(value);
const isModelClass = (value: unknown): value is RoleDefinition["modelClass"] =>
  typeof value === "string" && MODEL_CLASSES.some((c) => c === value);

function isProfileId(id: unknown): id is string {
  return (
    isSlug(id) &&
    validateSettingsPatchForUser({
      "user.model_profiles.{id}": Object.fromEntries([
        [id, { provider: "claude", model: "m", effort: "low", modelClass: "coding" }],
      ]),
    })
  );
}

const rolesOf = (entry: WorkTypePackEntry): string[] =>
  [
    ...new Set([
      ...entry.stageBindings.flatMap((s) => [s.primaryRole, ...s.allowedDetourRoles]),
      ...entry.definition.edges.flatMap((e) => (e.to.variant === "task" ? [e.to.role] : [])),
    ]),
  ].sort();

const needsValidator = ({ definition, stageBindings }: WorkTypePackEntry) =>
  definition.requiredOutputs.length > 0 && stageBindings.some(({ primaryRole }) => primaryRole === "validator");

export function bindingErrorLocation(error: BindingError, settings: unknown): string[] {
  const raw = mapping(settings) ? settings[BINDINGS_KEY] : undefined;
  const explicit = mapping(raw) ? raw : undefined;
  if (!explicit) return ["workType"];
  const role =
    "role" in error ? error.role : "roles" in error ? error.roles.find((r) => Object.hasOwn(explicit, r)) : undefined;
  if (!role || !Object.hasOwn(explicit, role)) return ["settings", BINDINGS_KEY];
  const entry = explicit[role];
  if (
    (error.code === "SELF_DISTINCTION" || error.code === "DISTINCTION_REPLACED") &&
    mapping(entry) &&
    Object.hasOwn(entry, "distinct_provider_from")
  )
    return ["settings", BINDINGS_KEY, role, "distinct_provider_from"];
  if (
    (error.code === "DUPLICATE_PROFILE" ||
      error.code === "UNKNOWN_PROFILE" ||
      error.code === "MODEL_CLASS_MISMATCH" ||
      error.code === "EMPTY_ACTIVE_BINDING") &&
    mapping(entry) &&
    Object.hasOwn(entry, "chain")
  )
    return ["settings", BINDINGS_KEY, role, "chain"];
  return ["settings", BINDINGS_KEY, role];
}

export function parseDeclaredProfiles(input: Record<string, unknown>): Result<DeclaredProfiles, ProfileFailure> {
  const { provider, profileId, model, effort, workType, profiles } = input;
  if (provider !== "claude") return fail("unsupported_provider", "provider");
  if (!isProfileId(profileId)) return fail("invalid_profile", "profileId");
  if (!validateId(model)) return fail("invalid_model", "model");
  if (!isSlug(effort)) return fail("invalid_effort", "effort");
  if (!validateId(workType)) return fail("invalid_work_type", "workType");

  const entries: [string, ProjectProfile][] = [
    [profileId, { provider: "claude", model, effort, modelClass: "coding" }],
  ];
  const seen = new Set([profileId]);
  const hasProfiles = Object.hasOwn(input, "profiles");
  if (hasProfiles) {
    if (!mapping(profiles)) return fail("invalid_profiles", "profiles");
    for (const [id, raw] of Object.entries(profiles)) {
      if (!isProfileId(id)) return fail("invalid_profile", "profiles", id);
      if (seen.has(id)) return fail("duplicate_profile", "profiles", id);
      if (!mapping(raw)) return fail("invalid_profile", "profiles", id);
      for (const key of Object.keys(raw))
        if (!PROFILE_FIELDS.includes(key)) return fail("unknown_key", "profiles", id, key);
      const field = (name: string) => (Object.hasOwn(raw, name) ? ["profiles", id, name] : ["profiles", id]);
      if (raw.provider !== "claude" && raw.provider !== "codex")
        return fail("unsupported_provider", ...field("provider"));
      if (!validateId(raw.model)) return fail("invalid_model", ...field("model"));
      if (!isSlug(raw.effort)) return fail("invalid_effort", ...field("effort"));
      if (!isModelClass(raw.modelClass)) return fail("invalid_model_class", ...field("modelClass"));
      seen.add(id);
      entries.push([id, { provider: raw.provider, model: raw.model, effort: raw.effort, modelClass: raw.modelClass }]);
    }
  }
  return ok({ profileId, model: { model, effort }, workType, entries, hasProfiles });
}

function readExplicitBindings(settings: Record<string, unknown>): Result<RoleBindingMap | undefined, ProfileFailure> {
  if (!Object.hasOwn(settings, BINDINGS_KEY)) return ok(undefined);
  const raw = settings[BINDINGS_KEY];
  if (!mapping(raw)) return fail("invalid_settings", "settings", BINDINGS_KEY);
  const entries: [string, RoleBindingMap[string]][] = [];
  for (const [role, entry] of Object.entries(raw)) {
    if (!isSlug(role) || !mapping(entry)) return fail("invalid_settings", "settings", BINDINGS_KEY, role);
    const { chain, distinct_provider_from: distinct } = entry;
    if (!Array.isArray(chain) || !chain.every(isSlug))
      return fail(
        "invalid_settings",
        "settings",
        BINDINGS_KEY,
        role,
        ...(Object.hasOwn(entry, "chain") ? ["chain"] : []),
      );
    if (distinct !== undefined && !isSlug(distinct))
      return fail("invalid_settings", "settings", BINDINGS_KEY, role, "distinct_provider_from");
    for (const key of Object.keys(entry))
      if (key !== "chain" && key !== "distinct_provider_from")
        return fail("invalid_settings", "settings", BINDINGS_KEY, role, key);
    entries.push([
      role,
      { chain: [...chain], ...(distinct !== undefined ? { distinct_provider_from: distinct } : {}) },
    ]);
  }
  const bindings: RoleBindingMap = Object.fromEntries(entries);
  if (!validateSettingsPatchForProject({ [BINDINGS_KEY]: bindings }))
    return fail("invalid_settings", "settings", BINDINGS_KEY);
  return ok(bindings);
}

export function resolveProjectProfiles(
  declared: DeclaredProfiles,
  settings: unknown = {},
  options: ProfileCheckOptions = {},
): Result<ProjectProfiles, ProfileFailure> {
  if (!mapping(settings)) return fail("invalid_settings", "settings");
  const explicit = readExplicitBindings(settings);
  if (!explicit.ok) return explicit;

  const { profileId, model, workType, hasProfiles } = declared;
  const entries = [...declared.entries];
  const activeWorkType = options.workTypes?.find(({ definition }) => definition.typeId === workType);
  const packRoles = activeWorkType ? rolesOf(activeWorkType) : undefined;
  const usesValidator = packRoles ? packRoles.includes("validator") : workType === "ticket_with_review";

  let bindings: RoleBindingMap;
  let requiredRoles: readonly string[];
  if (explicit.value !== undefined) {
    bindings = explicit.value;
    requiredRoles = packRoles ?? (usesValidator ? ["lead", "validator"] : ["lead"]);
  } else if (usesValidator) {
    const reviewId = `${profileId}-review`;
    if (!isProfileId(reviewId)) return fail("invalid_profile", "profileId");
    if (entries.some(([id]) => id === reviewId)) return fail("duplicate_profile", "profiles", reviewId);
    entries.push([reviewId, { provider: "claude", model: model.model, effort: model.effort, modelClass: "review" }]);
    bindings = { lead: { chain: [profileId] }, validator: { chain: [reviewId] } };
    requiredRoles =
      activeWorkType && needsValidator(activeWorkType) && !hasProfiles
        ? (packRoles ?? []).filter((r) => r === "lead" || r === "validator")
        : (packRoles ?? ["lead", "validator"]);
  } else {
    bindings = { lead: { chain: [profileId] } };
    requiredRoles = options.workTypes ? (packRoles ?? []) : ["lead"];
  }

  const profiles: ModelProfileMap = Object.fromEntries(entries);
  if (!validateSettingsPatchForUser({ "user.model_profiles.{id}": profiles }))
    return fail("invalid_profile", "profileId");

  const snap = { bindings, profiles, hostProviders: CHECK_HOSTS };
  const checked = validateBindingChange(
    { before: snap, after: snap, roles: options.roles ?? DEFAULT_ROLES },
    requiredRoles.map((role) => ({ role })),
  );
  if (!checked.ok) return fail(checked.error.code.toLowerCase(), ...bindingErrorLocation(checked.error, settings));

  return ok({ profileId, model, workType, profiles, bindings, requiredRoles });
}

export function readProjectProfiles(
  input: unknown,
  options: ProfileCheckOptions = {},
): Result<ProjectProfiles, ProfileFailure> {
  if (!mapping(input)) return fail("expected_project");
  const declared = parseDeclaredProfiles(input);
  if (!declared.ok) return declared;
  const settings = Object.hasOwn(input, "settings") && input.settings !== undefined ? input.settings : {};
  return resolveProjectProfiles(declared.value, settings, options);
}
