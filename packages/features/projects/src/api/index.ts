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
import { criticalPathsOf, isAllowedHost, passthroughOf } from "../switches.ts";

export {
  githubRepository,
  machineDefaults,
  type Packs,
  type ReleaseChange,
  type RuntimeFacts,
  repositoryPath,
  SERVED_TOOLS,
} from "../release.ts";
export {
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
  "allowedHosts",
  "passthrough",
];
const bindingsKey = "project.bindings.{role}";
const profilesKey = "user.model_profiles.{id}";

function reviewProfileId(id: string) {
  return id.length <= 57 ? `${id}-review` : `review-${digest(id).slice(7, 39)}`;
}

export function parseProjectFile(text: string, defaults: ResolutionInputs) {
  const parsed = parseProjectFileWithLaunch(text, defaults);
  return parsed.ok ? ok(parsed.value.project) : parsed;
}

export function parseProjectFileWithLaunch(text: string, defaults: ResolutionInputs) {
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
  // The start of the factory reads its switches each time. Setup stores none of them, so they can change.
  const { settings = {}, approvalCode = true, allowedHosts } = input;
  // Setup stores only the primary profile. Older files may name roles without choosing a profile.
  const reviewId =
    workType === "ticket_with_review" && typeof profileId === "string" ? reviewProfileId(profileId) : undefined;
  if (input.profiles !== undefined) {
    if (!mapping(input.profiles)) return fail("unsupported_profiles", "profiles");
    if (reviewId && Object.hasOwn(input.profiles, reviewId))
      return fail("reserved_review_profile", "profiles", reviewId);
    if (Object.keys(input.profiles).length) return fail("unsupported_profiles", "profiles");
  }
  const explicit = mapping(settings) ? settings[bindingsKey] : undefined;
  if (explicit !== undefined) {
    const empty = (entry: unknown) => mapping(entry) && Array.isArray(entry.chain) && !entry.chain.length;
    if (!mapping(explicit) || !Object.values(explicit).every(empty))
      return fail("unsupported_profiles", "settings", bindingsKey);
  }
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
  const criticalPaths = criticalPathsOf(input);
  if (!criticalPaths) return fail("invalid_critical_paths", "criticalPaths");
  if (allowedHosts !== undefined && (!Array.isArray(allowedHosts) || !allowedHosts.every(isAllowedHost)))
    return fail("invalid_allowed_hosts", "allowedHosts");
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
  const bindings: RoleBindingMap = { lead: { chain: [profileId] } };
  if (reviewId) {
    profiles[reviewId] = { ...primary, modelClass: "review" };
    bindings.validator = { chain: [reviewId] };
  }
  const prior = defaults.layers?.user;
  const values = { ...prior?.values, [profilesKey]: { ...prior?.values[profilesKey], ...profiles } };
  const user = { revision: 1, ...prior, values };
  const project = { revision: 1, values: { ...patch, [bindingsKey]: bindings } };
  const after = resolve({ ...defaults, layers: { ...defaults.layers, user, project } });
  function location(k: string) {
    if (k === key) return ["configuration", "configId"];
    const widen = "policy.widen.{ruleId}";
    const rule = Object.entries(patch[widen] ?? {}).find(([, delta]) => delta?.targetKey === k);
    if (rule) return ["settings", widen, rule[0]];
    return ["settings", k];
  }
  if (!after.ok) {
    const reason = after.error[0];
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
    project: {
      projectId,
      provider: "claude" as const,
      profileId,
      /** What the profile runs. It belongs to the owner's settings, so it is not part of the project's own. */
      model: { model, effort },
      profiles,
      profileRevision: after.value.provenance[profilesKey][profileId]?.revision,
      bindings,
      workType,
      allowedTeamIds,
      configuration,
      settings: patch,
      values: after.value.values,
      ownerProof,
    },
    launch: { approvalCode, passthrough, criticalPaths, allowedHosts },
  });
}
