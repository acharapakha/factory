// Normalizes and checks a project file's model profiles and role binding chains.
import {
  type RoleDefinition,
  validateId,
  validateSettingsPatchForProject,
  validateSettingsPatchForUser,
  type WorkTypePackEntry,
} from "@acharapakha/factory-contracts";
import { digest } from "@acharapakha/factory-contracts/digest";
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
}

interface LocatedFailure extends ProfileFailure {
  readonly path: readonly string[];
}

export interface ProfileCheckOptions {
  readonly roles?: readonly RoleDefinition[] | undefined;
  readonly workTypes?: readonly WorkTypePackEntry[] | undefined;
}

interface DeclaredProfiles extends Pick<ProjectProfiles, "profileId" | "model" | "workType"> {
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

const fail = (code: string, ...path: string[]): Result<never, LocatedFailure> => err({ code, path });
const isSlug = (value: unknown): value is string => typeof value === "string" && SLUG.test(value);
const isModelClass = (value: unknown): value is RoleDefinition["modelClass"] =>
  typeof value === "string" && MODEL_CLASSES.some((c) => c === value);

const isProfileId = (id: unknown): id is string =>
  isSlug(id) && validateSettingsPatchForUser({ "user.model_profiles.{id}": { [id]: null } });

const rolesOf = (entry: WorkTypePackEntry): string[] =>
  [
    ...new Set([
      ...entry.stageBindings.flatMap((s) => [s.primaryRole, ...s.allowedDetourRoles]),
      ...entry.definition.edges.flatMap((e) => (e.to.variant === "task" ? [e.to.role] : [])),
    ]),
  ].sort();

const needsValidator = ({ definition, stageBindings }: WorkTypePackEntry) =>
  definition.requiredOutputs.length > 0 && stageBindings.some(({ primaryRole }) => primaryRole === "validator");

export function bindingFailure(error: BindingError, settings: unknown): LocatedFailure {
  const raw = mapping(settings) ? settings[BINDINGS_KEY] : undefined;
  const code =
    error.code === "EMPTY_ACTIVE_BINDING" && (error.role === "validator" || error.role === "lead")
      ? `missing_${error.role}_binding`
      : error.code.toLowerCase();
  if (!mapping(raw)) return { code, path: ["workType"] };
  const path = ["settings", BINDINGS_KEY];
  const role =
    "role" in error
      ? error.role
      : "roles" in error
        ? error.roles.find((r) => {
            const entry = raw[r];
            return mapping(entry) && Object.hasOwn(entry, "distinct_provider_from");
          })
        : undefined;
  if (role && Object.hasOwn(raw, role)) {
    path.push(role);
    if (
      error.code === "UNSATISFIABLE_DIVERSITY" ||
      error.code === "SELF_DISTINCTION" ||
      error.code === "DISTINCTION_REPLACED"
    )
      path.push("distinct_provider_from");
    else if ("profileId" in error || error.code === "EMPTY_ACTIVE_BINDING") path.push("chain");
  }
  return { code, path };
}

export function parseDeclaredProfiles(input: Record<string, unknown>): Result<DeclaredProfiles, LocatedFailure> {
  const { provider, profileId, model, effort, workType, profiles } = input;
  if (provider !== "claude") return fail("unsupported_provider", "provider");
  if (!isProfileId(profileId)) return fail("invalid_profile", "profileId");
  if (!validateId(model)) return fail("invalid_model", "model");
  if (!isSlug(effort)) return fail("invalid_effort", "effort");
  if (!validateId(workType)) return fail("invalid_work_type", "workType");

  const entries: [string, ProjectProfile][] = [
    [profileId, { provider: "claude", model, effort, modelClass: "coding" }],
  ];
  const hasProfiles = Object.hasOwn(input, "profiles");
  if (hasProfiles) {
    if (!mapping(profiles)) return fail("invalid_profiles", "profiles");
    for (const [id, raw] of Object.entries(profiles)) {
      if (!isProfileId(id)) return fail("invalid_profile", "profiles", id);
      if (id === profileId) return fail("duplicate_profile", "profiles", id);
      if (!mapping(raw)) return fail("invalid_profile", "profiles", id);
      for (const key of Object.keys(raw))
        if (!PROFILE_FIELDS.includes(key)) return fail("unknown_key", "profiles", id, key);
      const field = (name: string) => (Object.hasOwn(raw, name) ? ["profiles", id, name] : ["profiles", id]);
      if (raw.provider !== "claude" && raw.provider !== "codex")
        return fail("unsupported_provider", ...field("provider"));
      if (!validateId(raw.model)) return fail("invalid_model", ...field("model"));
      if (!isSlug(raw.effort)) return fail("invalid_effort", ...field("effort"));
      if (!isModelClass(raw.modelClass)) return fail("invalid_model_class", ...field("modelClass"));
      entries.push([id, { provider: raw.provider, model: raw.model, effort: raw.effort, modelClass: raw.modelClass }]);
    }
  }
  return ok({ profileId, model: { model, effort }, workType, entries, hasProfiles });
}

export function resolveProjectProfiles(
  declared: DeclaredProfiles,
  settings: unknown = {},
  options: ProfileCheckOptions = {},
): Result<ProjectProfiles, LocatedFailure> {
  if (!mapping(settings)) return fail("invalid_settings", "settings");
  const explicit: RoleBindingMap = {};
  const hasBindings = Object.hasOwn(settings, BINDINGS_KEY);
  if (hasBindings) {
    const patch = { [BINDINGS_KEY]: settings[BINDINGS_KEY] };
    if (!validateSettingsPatchForProject(patch)) return fail("invalid_settings", "settings", BINDINGS_KEY);
    for (const [role, binding] of Object.entries(patch[BINDINGS_KEY] ?? {})) {
      if (!binding) return fail("invalid_settings", "settings", BINDINGS_KEY, role);
      explicit[role] = binding;
    }
  }

  const { profileId, model, workType, hasProfiles } = declared;
  const entries = [...declared.entries];
  const activeWorkType = options.workTypes?.find(({ definition }) => definition.typeId === workType);
  const packRoles = activeWorkType ? rolesOf(activeWorkType) : undefined;
  const usesValidator = packRoles ? packRoles.includes("validator") : workType === "ticket_with_review";

  let bindings: RoleBindingMap;
  let requiredRoles: readonly string[];
  const empty = Object.values(explicit).every((entry) => !entry.chain.length && !entry.distinct_provider_from);
  if (hasBindings && (hasProfiles || !empty)) {
    bindings = explicit;
    requiredRoles = packRoles ?? (usesValidator ? ["lead", "validator"] : ["lead"]);
  } else if (usesValidator) {
    const reviewId = profileId.length <= 57 ? `${profileId}-review` : `review-${digest(profileId).slice(7, 39)}`;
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

  for (const [role, { distinct_provider_from: other }] of Object.entries(bindings)) {
    if (other && !requiredRoles.includes(other))
      return fail("inactive_distinction", "settings", BINDINGS_KEY, role, "distinct_provider_from");
  }
  const snap = { bindings, profiles, hostProviders: CHECK_HOSTS };
  const checked = validateBindingChange(
    { before: snap, after: snap, roles: options.roles ?? DEFAULT_ROLES },
    requiredRoles.map((role) => ({ role })),
  );
  if (!checked.ok) return err(bindingFailure(checked.error, settings));

  return ok({ profileId, model, workType, profiles, bindings, requiredRoles });
}

export function readProjectProfiles(
  input: unknown,
  options: ProfileCheckOptions = {},
): Result<ProjectProfiles, ProfileFailure> {
  if (!mapping(input)) return err({ code: "expected_project" });
  const declared = parseDeclaredProfiles(input);
  const result = declared.ok ? resolveProjectProfiles(declared.value, input.settings, options) : declared;
  return result.ok ? result : err({ code: result.error.code });
}
