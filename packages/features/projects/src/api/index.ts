import {
  checkRules,
  settingsKeyMeta,
  validateId,
  validateProjectConfiguration,
  validateProjectId,
  validateSettingsPatchForProject,
} from "@acharapakha/factory-contracts";
import { err, ok } from "@acharapakha/factory-contracts/kernel";
import { diff, type ResolutionInputs, resolve } from "@acharapakha/factory-domain/settings";
import { isAlias, isMap, isNode, isScalar, LineCounter, parseDocument, visit } from "yaml";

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
  "workType",
  "allowedTeamIds",
  "configuration",
  "settings",
  "approvalCode",
  "criticalPaths",
];
function mapping(input: unknown): input is Record<string, unknown> {
  return typeof input === "object" && input !== null && !Array.isArray(input);
}

export function parseProjectFile(text: string, defaults: ResolutionInputs) {
  const lines = new LineCounter();
  const doc = parseDocument(text, { lineCounter: lines, prettyErrors: false, stringKeys: true });
  const problem = doc.errors[0] ?? doc.warnings[0];
  if (problem) return err({ code: "invalid_yaml", line: lines.linePos(problem.pos[0]).line });
  let invalid: number | undefined;
  visit(doc, (_, node) => {
    if (isNode(node) && (node.tag || node.anchor || isAlias(node))) {
      invalid = node.range?.[0] ?? 0;
      return visit.BREAK;
    }
    return undefined;
  });
  if (invalid !== undefined) return err({ code: "unsupported_yaml", line: lines.linePos(invalid).line });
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
  const { projectId, provider, profileId, model, effort, workType, allowedTeamIds, configuration } = input;
  // The start of the factory reads these two lines each time. The project stores nothing of them, so they can change.
  const { settings = {}, approvalCode = true, criticalPaths = [] } = input;
  // The contract allows any text without spaces. The database knows a project by this exact form only.
  if (!validateProjectId(projectId) || !UUID.test(projectId)) return fail("invalid_project", "projectId");
  if (provider !== "claude") return fail("unsupported_provider", "provider");
  if (!validateId(profileId)) return fail("invalid_profile", "profileId");
  if (!validateId(model)) return fail("invalid_model", "model");
  if (!validateId(effort)) return fail("invalid_effort", "effort");
  if (!validateId(workType)) return fail("invalid_work_type", "workType");
  if (typeof approvalCode !== "boolean") return fail("invalid_approval_code", "approvalCode");
  if (!Array.isArray(criticalPaths) || !criticalPaths.every((path) => typeof path === "string" && path !== ""))
    return fail("invalid_critical_paths", "criticalPaths");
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
  const after = resolve({ ...defaults, layers: { ...defaults.layers, project: { revision: 1, values: patch } } });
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
  const ownerProof = diff(before.value, after.value).flatMap(({ path, direction }) => {
    const gate = settingsKeyMeta[path.key].widenGate;
    if (gate === "none" || direction === "tighten") return [];
    const source = "member" in path ? ["settings", path.key, path.member] : location(path.key);
    return [{ ...path, gate, line: line(...source) }];
  });
  return ok({
    projectId,
    provider: "claude" as const,
    profileId,
    /** What the profile runs. It belongs to the owner's settings, so it is not part of the project's own. */
    model: { model, effort },
    workType,
    allowedTeamIds,
    configuration,
    settings: patch,
    values: after.value.values,
    ownerProof,
  });
}
