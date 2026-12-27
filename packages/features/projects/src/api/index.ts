import {
  checkRules,
  validateId,
  validateProjectConfiguration,
  validateProjectId,
  validateSettingsPatchForProject,
  validateSettingsPatchForUser,
} from "@acharapakha/factory-contracts";
import { digest } from "@acharapakha/factory-contracts/digest";
import { err, ok } from "@acharapakha/factory-contracts/kernel";
import {
  type ModelProfileMap,
  type ResolutionInputs,
  type RoleBindingMap,
  resolve,
} from "@acharapakha/factory-domain/settings";
import { isMap, isNode, isScalar } from "yaml";
import { mapping, readProjectYaml } from "../project-yaml.ts";
import { gatedChanges } from "../store.ts";
import { criticalPathsOf, passthroughOf } from "../switches.ts";

export {
  githubRepository,
  machineDefaults,
  type Packs,
  ProgramFailure,
  type ReleaseChange,
  type RuntimeFacts,
  repositoryPath,
  SERVED_TOOLS,
} from "../release.ts";
export {
  checkRunner,
  checkWorkType,
  type SetupHost,
  type SetupInput,
  SetupRefused,
  SetupStepFailed,
  serviceIdentities,
  setUpProject,
} from "../store.ts";

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const fields = [
  "projectId",
  "provider",
  "profileId",
  "model",
  "effort",
  "profiles",
  "workType",
  "allowedTeamIds",
  "configuration",
  "settings",
  "approvalCode",
  "criticalPaths",
  "passthrough",
];
const bindingsKey = "project.bindings.{role}";
const profilesKey = "user.model_profiles.{id}";

function reviewProfileId(id: string) {
  return id.length <= 57 ? `${id}-review` : `review-${digest(id).slice(7, 39)}`;
}

export function parseProjectFile(text: string, defaults: ResolutionInputs) {
  const read = readProjectYaml(text);
  if (!read.ok) return read;
  const { doc, lines } = read.value;
  function line(...path: string[]) {
    const key = path.pop();
    const parent = doc.getIn(path, true);
    const pair = isMap(parent) ? parent.items.find((p) => isScalar(p.key) && p.key.value === key) : undefined;
    const node = pair?.key ?? parent;
    return isNode(node) && node.range ? lines.linePos(node.range[0]).line : 1;
  }
  const fail = (code: string, ...path: string[]) => err({ code, line: line(...path) });
  function schemaError(field: string, error?: { instancePath: string; params: Record<string, unknown> }) {
    const path =
      error?.instancePath
        .split("/")
        .slice(1)
        .map((s) => s.replaceAll("~1", "/").replaceAll("~0", "~")) ?? [];
    const extra = error?.params.additionalProperty;
    if (typeof extra === "string") path.push(extra);
    return fail(`invalid_${field}`, field, ...path);
  }
  const input: unknown = doc.toJS();
  if (!mapping(input)) return fail("expected_project");
  const { projectId, provider, profileId, model, effort, workType, allowedTeamIds, configuration } = input;
  // The start of the factory reads these three lines each time. The project stores nothing of them, so they can change.
  const { settings = {}, approvalCode = true } = input;
  for (const key of Object.keys(input)) if (!fields.includes(key)) return fail("unknown_key", key);
  // The contract allows any text without spaces. The database knows a project by this exact form only.
  if (!validateProjectId(projectId) || !UUID.test(projectId)) return fail("invalid_project", "projectId");
  if (provider !== "claude") return fail("unsupported_provider", "provider");
  if (!validateId(profileId) || !validateSettingsPatchForUser({ [profilesKey]: { [profileId]: null } }))
    return fail("invalid_profile", "profileId");
  if (!validateId(model)) return fail("invalid_model", "model");
  if (!validateId(effort) || !/^[a-z][a-z0-9_-]{0,63}$/.test(effort)) return fail("invalid_effort", "effort");
  if (!validateId(workType)) return fail("invalid_work_type", "workType");
  if (typeof approvalCode !== "boolean") return fail("invalid_approval_code", "approvalCode");
  const passthrough = passthroughOf(input);
  if (passthrough === undefined || (passthrough && approvalCode)) return fail("invalid_passthrough", "passthrough");
  if (!criticalPathsOf(input)) return fail("invalid_critical_paths", "criticalPaths");
  if (!Array.isArray(allowedTeamIds) || !allowedTeamIds.length || !allowedTeamIds.every(validateId))
    return fail("invalid_teams", "allowedTeamIds");
  if (!validateProjectConfiguration(configuration))
    return schemaError("configuration", validateProjectConfiguration.errors?.[0]);
  if (!configuration.repos.length) return fail("missing_repository", "configuration", "repos");
  // A project's secret store is the one field that would give its secrets to the agent's container.
  const secrets = configuration.connectors.findIndex(({ port }) => port === "secret-store");
  if (secrets >= 0) return fail("project_secrets", "configuration", "connectors", String(secrets), "port");
  const violation = checkRules(configuration)[0];
  if (violation) return fail(violation.rule, "configuration", ...violation.path.split("/").slice(1));
  if (!validateSettingsPatchForProject(settings))
    return schemaError("settings", validateSettingsPatchForProject.errors?.[0]);
  const key = "project.configuration";
  if (Object.hasOwn(settings, key) && settings[key] !== configuration.configId)
    return fail("configuration_mismatch", "settings", key);
  const before = resolve(defaults);
  if (!before.ok) return fail("invalid_defaults");
  const patch = { ...settings, [key]: configuration.configId };
  const primary = { provider, model, effort, modelClass: "coding" } as const;
  const profiles: ModelProfileMap = { [profileId]: primary };
  const extra = input.profiles ?? {};
  if (!mapping(extra)) return fail("invalid_profile", "profiles");
  const work = defaults.pack.workTypes?.find(({ definition }) => definition.typeId === workType);
  const roles = new Set<string>(work?.stageBindings.map((stage) => stage.primaryRole));
  const review = work ? roles.has("validator") : workType === "ticket_with_review";
  const reviewId = reviewProfileId(profileId);
  const profileLines: Record<string, number> = {};
  for (const [id, raw] of Object.entries(extra)) {
    if (id === profileId) return fail("duplicate_profile", "profiles", id);
    if (review && id === reviewId) return fail("reserved_review_profile", "profiles", id);
    if (mapping(raw) && raw.provider !== "claude" && raw.provider !== "codex")
      return fail("unsupported_profile_provider", "profiles", id);
    const patch: unknown = { [profilesKey]: { [id]: raw } };
    if (!validateSettingsPatchForUser(patch)) return fail("invalid_profile", "profiles", id);
    const profile = patch[profilesKey]?.[id];
    if (!profile || !validateId(profile.model)) return fail("invalid_profile", "profiles", id);
    if (!defaults.pack.roles?.some((role) => role.modelClass === profile.modelClass))
      return fail("invalid_model_class", "profiles", id);
    profiles[id] = profile;
    profileLines[id] = line("profiles", id);
  }
  const declared = Object.entries(settings[bindingsKey] ?? {});
  const legacy = !Object.keys(extra).length && declared.every(([, entry]) => entry?.chain.length === 0);
  const explicit = !legacy && declared.length > 0;
  const bindings: RoleBindingMap = {};
  if (review) profiles[reviewId] = { ...primary, modelClass: "review" };
  let unsupportedRoleLine: number | undefined;
  if (explicit) {
    if (!work) return err({ code: "unknown_work_type", line: line("workType"), workType });
    for (const [role, binding] of declared) {
      const path = ["settings", bindingsKey, role];
      if (!roles.has(role)) return fail("inactive_role", ...path);
      if (binding?.chain.length !== 1) return fail("one_profile", ...path);
      const [id] = binding.chain;
      if (!id || !Object.hasOwn(profiles, id)) return fail("unknown_profile", ...path);
      if (binding.distinct_provider_from && !roles.has(binding.distinct_provider_from))
        return fail("inactive_role", ...path);
      bindings[role] = binding;
      if (id !== (role === "validator" ? reviewId : profileId)) unsupportedRoleLine ??= line(...path);
    }
  } else {
    bindings.lead = { chain: [profileId] };
    if (review) bindings.validator = { chain: [reviewId] };
  }
  // Old files, including empty chains, keep exactly the patch that named their stored setup.
  if (!legacy) patch[bindingsKey] = bindings;
  const prior = defaults.layers?.user;
  const values = { ...prior?.values, [profilesKey]: { ...prior?.values[profilesKey], ...profiles } };
  const user = { revision: 1, ...prior, values };
  const project = { revision: 1, values: { ...patch, [bindingsKey]: bindings } };
  const after = resolve({
    ...defaults,
    ...(!legacy && { requiredRoles: [...roles] }),
    layers: { ...defaults.layers, user, project },
  });
  function location(k: string) {
    if (k === key) return ["configuration", "configId"];
    const widen = "policy.widen.{ruleId}";
    const rule = Object.entries(patch[widen] ?? {}).find(([, delta]) => delta?.targetKey === k);
    if (rule) return ["settings", widen, rule[0]];
    return ["settings", k];
  }
  if (!after.ok) {
    const reason = after.error[0];
    if (reason?.code === "binding_invalid") {
      const { error } = reason;
      if (error.code === "EMPTY_ACTIVE_BINDING") return fail(`missing_${error.role}_binding`, "settings", bindingsKey);
      return fail(error.code.toLowerCase(), "settings", bindingsKey, ...("role" in error ? [error.role] : []));
    }
    return fail(
      reason?.code ?? "invalid_settings",
      ...(reason && "key" in reason ? location(reason.key) : ["settings"]),
    );
  }
  const ownerProof = gatedChanges(before.value, after.value).map(({ path, gate }) => {
    const source = "member" in path ? ["settings", path.key, path.member] : location(path.key);
    return { ...path, gate, line: line(...source) };
  });
  return ok({
    projectId,
    provider: "claude" as const,
    profileId,
    /** What the profile runs. It belongs to the owner's settings, so it is not part of the project's own. */
    model: { model, effort },
    profiles,
    profileLines,
    unsupportedRoleLine,
    legacy,
    storedProfiles: legacy ? { [profileId]: primary } : profiles,
    profileRevision: after.value.provenance[profilesKey][profileId]?.revision,
    bindings,
    workType,
    allowedTeamIds,
    configuration,
    settings: patch,
    values: after.value.values,
    ownerProof,
  });
}
