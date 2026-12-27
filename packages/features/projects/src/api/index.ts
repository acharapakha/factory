import {
  checkRules,
  validateId,
  validateProjectConfiguration,
  validateProjectId,
  validateSettingsPatchForProject,
} from "@acharapakha/factory-contracts";
import { err, ok } from "@acharapakha/factory-contracts/kernel";
import { type ResolutionInputs, resolve } from "@acharapakha/factory-domain/settings";
import { isMap, isNode, isScalar } from "yaml";
import {
  bindingErrorLocation,
  DEFAULT_ROLES,
  type ProfileProvider,
  parseDeclaredProfiles,
  resolveProjectProfiles,
} from "../profiles.ts";
import { mapping, readProjectYaml } from "../project-yaml.ts";
import { gatedChanges } from "../store.ts";
import { criticalPathsOf, passthroughOf } from "../switches.ts";

export {
  type ProfileCheckOptions,
  type ProfileFailure,
  type ProfileProvider,
  type ProjectProfile,
  type ProjectProfiles,
  readProjectProfiles,
} from "../profiles.ts";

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
  "passthrough",
];

function checkDefaults(defaults: ResolutionInputs, requiredRoles: readonly string[]): ResolutionInputs {
  const { host, pack } = defaults;
  const provider = (name: ProfileProvider) =>
    host.providers[name].adapter === "disabled" ? { adapter: name, image: "check" } : host.providers[name];
  const promoted = host.promotedProviders;
  const checkPromoted =
    promoted === undefined
      ? undefined
      : {
          ...(promoted.claude !== undefined && host.providers.claude.adapter !== "disabled"
            ? { claude: promoted.claude }
            : {}),
          ...(promoted.codex !== undefined && host.providers.codex.adapter !== "disabled"
            ? { codex: promoted.codex }
            : {}),
          ...(promoted.agy !== undefined ? { agy: promoted.agy } : {}),
        };
  const { promotedProviders: _, ...restHost } = host;
  return {
    ...defaults,
    requiredRoles,
    host: {
      ...restHost,
      providers: { ...host.providers, claude: provider("claude"), codex: provider("codex") },
      ...(checkPromoted !== undefined ? { promotedProviders: checkPromoted } : {}),
    },
    pack: { ...pack, roles: pack.roles ?? DEFAULT_ROLES },
  };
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
  for (const key of Object.keys(input)) if (!fields.includes(key)) return fail("unknown_key", key);
  const { projectId, allowedTeamIds, configuration } = input;
  // The start of the factory reads these three lines each time. The project stores nothing of them, so they can change.
  const { settings = {}, approvalCode = true } = input;
  // The contract allows any text without spaces. The database knows a project by this exact form only.
  if (!validateProjectId(projectId) || !UUID.test(projectId)) return fail("invalid_project", "projectId");
  const declared = parseDeclaredProfiles(input);
  if (!declared.ok) return fail(declared.error.code, ...declared.error.path);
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
  const resolvedProfiles = resolveProjectProfiles(declared.value, settings, defaults.pack);
  if (!resolvedProfiles.ok) return fail(resolvedProfiles.error.code, ...resolvedProfiles.error.path);
  const { profileId, model, workType, profiles, bindings, requiredRoles } = resolvedProfiles.value;
  const patch = { ...settings, [key]: configuration.configId };
  const priorUser = defaults.layers?.user;
  const user = {
    revision: priorUser?.revision ?? 1,
    ...(priorUser?.grants !== undefined ? { grants: priorUser.grants } : {}),
    values: { ...priorUser?.values, "user.model_profiles.{id}": profiles },
  };
  const project = { revision: 1, values: { ...patch, "project.bindings.{role}": bindings } };
  const after = resolve({
    ...checkDefaults(defaults, requiredRoles),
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
    if (reason?.code === "binding_invalid")
      return fail(reason.error.code.toLowerCase(), ...bindingErrorLocation(reason.error, settings));
    return fail(
      reason?.code ?? "invalid_settings",
      ...(reason && "key" in reason ? location(reason.key) : ["settings"]),
    );
  }
  const ownerProof = gatedChanges(before.value, after.value).map(({ path, gate }) => {
    const source = "member" in path ? ["settings", path.key, path.member] : location(path.key);
    return { ...path, gate, line: line(...source) };
  });
  const values = Object.freeze({
    ...after.value.values,
    "machine.providers.claude": before.value.values["machine.providers.claude"],
    "machine.providers.codex": before.value.values["machine.providers.codex"],
    "machine.providers.agy": before.value.values["machine.providers.agy"],
  });
  return ok({
    projectId,
    provider: "claude" as const,
    profileId,
    /** What the profile runs. It belongs to the owner's settings, so it is not part of the project's own. */
    model,
    profiles,
    bindings,
    workType,
    allowedTeamIds,
    configuration,
    settings: patch,
    values,
    ownerProof,
  });
}
