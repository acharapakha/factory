import {
  checkRules,
  type ProjectConfiguration,
  QUESTION_DENY,
  type SettingsValues,
  validateId,
  validateProjectConfiguration,
  validateProjectId,
  validateSettingsPatchForProject,
} from "@acharapakha/factory-contracts";
import { digest } from "@acharapakha/factory-contracts/digest";
import { err, ok } from "@acharapakha/factory-contracts/kernel";
import {
  type ModelProfileMap,
  type ResolutionInputs,
  type RoleBindingMap,
  resolve,
  validateBindingChains,
} from "@acharapakha/factory-domain/settings";
import { kindOfWork } from "@acharapakha/factory-domain/work";
import { isMap, isNode, isScalar, stringify } from "yaml";
import { projectEnvironment } from "../environment.ts";
import { environmentOfFile, environmentOfInput } from "../environment-file.ts";
import { mergeWayOf } from "../merge-way.ts";
import { parseWorkerProfiles } from "../models.ts";
import { namesNoModel, profilesKey, readProfiles } from "../profiles.ts";
import { mapping, readProjectYaml } from "../project-yaml.ts";
import { fileIdentity, gatedChanges } from "../store.ts";
import {
  criticalPathsOf,
  helpersOf,
  internetOf,
  isAllowedHost,
  npmRegistryOf,
  passthroughOf,
  reviewApprovalOf,
} from "../switches.ts";
import { changeFile, generatedModel, type ProjectFileChange } from "./change.ts";

export type { ProjectChange } from "@acharapakha/factory-domain/policy";
export {
  currentProposal,
  type ProjectEnvironment,
  projectEnvironment,
  setupApproved,
  setupHeader,
} from "../environment.ts";

export type ParsedProjectYaml = Extract<ReturnType<typeof readProjectYaml>, { ok: true }>["value"] & {
  readonly input?: unknown;
};

function ticketSettingsOfInput(input: unknown, projectId: string) {
  if (!mapping(input) || input.projectId !== projectId) return;
  const { allowedTeamIds, workType } = input;
  if (
    !Array.isArray(allowedTeamIds) ||
    !allowedTeamIds.length ||
    !allowedTeamIds.every(validateId) ||
    !validateId(workType)
  )
    return;
  const { configuration } = input;
  const tracker = validateProjectConfiguration(configuration)
    ? configuration.connectors.find(({ port }) => port === "work-source")
    : undefined;
  return { allowedTeamIds, workType, tracker };
}

/** Read the choices in a file independently of the installed setup. Setup still validates the full file. */
export function ticketSettingsOfFile(text: string, projectId: string) {
  const parsed = readProjectYaml(text);
  if (!parsed.ok) return;
  return ticketSettingsOfInput(parsed.value.doc.toJS(), projectId);
}

export type ProjectNetworkReach =
  { readonly internet: "open" } | { readonly internet: "listed"; readonly allowedHosts: string[] };

function networkOfInput(
  input: unknown,
  projectId: string,
  fallbackHosts: string | readonly string[] | undefined = [],
): ProjectNetworkReach | undefined {
  if (!mapping(input) || input.projectId !== projectId) return;
  const internet = !("internet" in input) ? "listed" : internetOf(input);
  if (!internet) return;
  if (
    "npmRegistry" in input &&
    (!npmRegistryOf(input.npmRegistry) || (mapping(input.environment) && input.environment.run === "machine"))
  )
    return;
  if (internet === "open") return { internet };
  if ("allowedHosts" in input) {
    const raw = input.allowedHosts;
    if (!Array.isArray(raw) || !raw.every(isAllowedHost)) return;
    return { internet, allowedHosts: [...new Set(raw)] };
  }
  const inherited =
    typeof fallbackHosts === "string" ? fallbackHosts.split(",").flatMap((host) => host.trim() || []) : fallbackHosts;
  if (!inherited?.every(isAllowedHost)) return;
  return { internet, allowedHosts: [...new Set(inherited)] };
}

/** Parse a project file once and read its live internet policy, ticket settings and environment summary. */
export function readProjectFileSummary(
  text: string,
  projectId: string,
  fallbackHosts: string | readonly string[] | undefined = [],
) {
  const parsed = readProjectYaml(text);
  if (!parsed.ok) return;
  const input: unknown = parsed.value.doc.toJS();
  if (!mapping(input) || input.projectId !== projectId) return;
  const yaml: ParsedProjectYaml = { ...parsed.value, input };
  return {
    yaml,
    network: networkOfInput(input, projectId, fallbackHosts),
    ticketSettings: ticketSettingsOfInput(input, projectId),
    environment: environmentOfInput(input, projectId),
  };
}

export type { MergeWay } from "../merge-way.ts";
export {
  choosesModels,
  type ModelSelection,
  modelProfiles,
  parseWorkerProfiles,
  profilesForProviders,
  selectedModelProfiles,
  withModels,
} from "../models.ts";
export {
  claimsOf,
  enabledProviders,
  machineDefaults,
  type Packs,
  ProgramFailure,
  type ReleaseChange,
  type RuntimeFacts,
  repositoryPath,
  runtimeManifest,
  SERVED_TOOLS,
  type ShippedSkill,
  servedTools,
  unservedEntries,
  usedProviders,
} from "../release.ts";
export {
  abandonSetup,
  checkWorkType,
  lifecycleChange,
  type SetupHost,
  type SetupInput,
  SetupRefused,
  SetupStepFailed,
  serviceIdentities,
  setUpProject,
} from "../store.ts";
export { criticalPathsIn } from "../switches.ts";
export { archiveProject } from "./archive.ts";
export type { ProjectFileChange } from "./change.ts";
export { editableModel, generatedModel, generatedReviewer } from "./change.ts";
export { checkedProjectChange, confirmProjectChange } from "./proof.ts";
export {
  addProtectedPath,
  allowQuestions,
  QuestionRefusal,
  questionOffer,
  readEffectiveSettings,
  readProjectSetting,
} from "./settings.ts";
export { environmentOfFile };

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const fields = [
  "projectId",
  "provider",
  "providers",
  "profileId",
  "model",
  "effort",
  "profiles",
  "modelPool",
  "workType",
  "allowedTeamIds",
  "trackerStatusTeamIds",
  "configuration",
  "settings",
  "approvalCode",
  "criticalPaths",
  "internet",
  "allowedHosts",
  "npmRegistry",
  "passthrough",
  "reviewApproval",
  "helpers",
  "environment",
  "linearProjectId",
  "merge",
];
const bindingsKey = "project.bindings.{role}";

/** Apply the setup rule again with only the profiles that passed on this runner. */
export function checkActiveBindings(
  choices: { bindings: RoleBindingMap; profiles: ModelProfileMap },
  requiredRoles: readonly string[],
  refusalFor: (id: string, provider: string | undefined) => string | undefined,
) {
  const bindings: RoleBindingMap = {};
  let firstRefusal: string | undefined;
  for (const role of requiredRoles) {
    const binding = choices.bindings[role];
    if (!binding) return `one_profile:${role}`;
    let refusal: string | undefined;
    const chain = binding.chain.filter((id) => {
      const error = refusalFor(id, choices.profiles[id]?.provider);
      refusal ??= error;
      return !error;
    });
    if (!chain.length) return refusal ?? `one_profile:${role}`;
    firstRefusal ??= refusal;
    bindings[role] = { ...binding, chain };
  }
  const checked = validateBindingChains({ bindings, profiles: choices.profiles, requiredRoles });
  if (!checked.ok) return firstRefusal ?? checked.error.code.toLowerCase();
}

export function parseProjectFile(source: string | ParsedProjectYaml, defaults: ResolutionInputs) {
  const parsed = parseProjectFileWithLaunch(source, defaults);
  return parsed.ok ? ok(parsed.value.project) : parsed;
}

export function parseProjectFileWithLaunch(
  source: string | ParsedProjectYaml,
  defaults: ResolutionInputs,
  refusedWorkTypes?: ReadonlyMap<string, string>,
) {
  const read = typeof source === "string" ? readProjectYaml(source) : ok(source);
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
  const input: unknown = typeof source !== "string" && "input" in source ? source.input : doc.toJS();
  if (!mapping(input)) return fail("expected_project");
  const { projectId, workType, allowedTeamIds, configuration } = input;
  // The start of the factory reads its switches each time. Setup stores none of them, so they can change.
  const { settings = {}, approvalCode = false, linearProjectId } = input;
  for (const key of Object.keys(input)) if (!fields.includes(key)) return fail("unknown_key", key);
  // The contract allows any text without spaces. The database knows a project by this exact form only.
  if (!validateProjectId(projectId) || !UUID.test(projectId)) return fail("invalid_project", "projectId");
  const automatic = namesNoModel(input);
  if (typeof input.provider !== "string" && !automatic) return fail("unsupported_provider", "provider");
  const { providers } = input;
  if (
    providers !== undefined &&
    (!automatic ||
      !Array.isArray(providers) ||
      !providers.length ||
      !providers.every(validateId) ||
      new Set(providers).size !== providers.length)
  )
    return fail("invalid_providers", "providers");
  if (!validateId(workType)) return fail("invalid_work_type", "workType");
  const refusal = refusedWorkTypes?.get(workType);
  if (refusal) return err({ code: "refused_work_type" as const, line: line("workType"), message: refusal });
  // Refuse the default before looking for bindings for a role chosen only at ticket start.
  const work = defaults.pack.workTypes?.find(({ definition }) => definition.typeId === workType);
  const kind = work && kindOfWork(work);
  if (workType === "research" || (kind?.ok && kind.value.variant === "report"))
    return err({ code: "ticket_only", line: line("workType"), workType });
  if (typeof approvalCode !== "boolean") return fail("invalid_approval_code", "approvalCode");
  const passthrough = passthroughOf(input);
  if (passthrough === undefined || (passthrough && input.approvalCode !== false))
    return fail("invalid_passthrough", "passthrough");
  const reviewApproval = reviewApprovalOf(input);
  if (reviewApproval === undefined || (reviewApproval && input.approvalCode !== false))
    return fail("invalid_review_approval", "reviewApproval");
  const environment = projectEnvironment(input.environment);
  if (typeof environment === "string")
    return err({ code: "invalid_environment", line: line("environment"), message: environment });
  const helpers = helpersOf(input);
  if (helpers === undefined) return fail("invalid_helpers", "helpers");
  const mergeWay = mergeWayOf(input);
  if (!mergeWay) return fail("invalid_merge", "merge");
  if (mergeWay.merge === "external")
    return err({ code: "unsupported_merge", line: line("merge"), message: "`merge: external` isn't supported yet." });
  const criticalPaths = criticalPathsOf(input);
  if (!criticalPaths) return fail("invalid_critical_paths", "criticalPaths");
  const internet = internetOf(input);
  if (!internet)
    return err({ code: "invalid_internet", line: line("internet"), message: "internet must be open or listed." });
  if (input.npmRegistry !== undefined && (!npmRegistryOf(input.npmRegistry) || environment?.run === "machine"))
    return fail("invalid_npm_registry", "npmRegistry");
  const allowedHosts = internet === "open" ? undefined : input.allowedHosts;
  if (allowedHosts !== undefined && (!Array.isArray(allowedHosts) || !allowedHosts.every(isAllowedHost)))
    return fail("invalid_allowed_hosts", "allowedHosts");
  if (linearProjectId !== undefined && !validateId(linearProjectId))
    return fail("invalid_linear_project", "linearProjectId");
  if (!Array.isArray(allowedTeamIds) || !allowedTeamIds.length || !allowedTeamIds.every(validateId))
    return fail("invalid_teams", "allowedTeamIds");
  if (!validateProjectConfiguration(configuration))
    return schemaError("configuration", validateProjectConfiguration.errors?.[0]);
  const { trackerStatusTeamIds: teamIds = [] } = input;
  const tracker = configuration.connectors.find(({ port }) => port === "work-source");
  if (
    !Array.isArray(teamIds) ||
    !teamIds.every((id: unknown): id is string => validateId(id) && allowedTeamIds.includes(id)) ||
    new Set(teamIds).size !== teamIds.length ||
    (teamIds.length && !tracker)
  )
    return fail("invalid_tracker_status_teams", "trackerStatusTeamIds");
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
  const roles = new Set<string>(work?.stageBindings.map((stage) => stage.primaryRole));
  const parsed = readProfiles(input, work && roles.has("validator"));
  if (!parsed.ok) return fail(parsed.error.code, ...parsed.error.path);
  const { provider, profileId, primary, review, reviewId, extraIds } = parsed.value;
  const modelPool =
    mapping(input.modelPool) && !Object.keys(input.modelPool).length
      ? {}
      : input.modelPool === undefined
        ? undefined
        : parseWorkerProfiles(JSON.stringify(input.modelPool));
  if (input.modelPool !== undefined && (!modelPool || Object.hasOwn(modelPool, profileId)))
    return fail("invalid_model_pool", "modelPool");
  const profiles = modelPool ?? parsed.value.profiles;
  const profileLines: Record<string, number> = {};
  for (const id of modelPool ? [] : extraIds) {
    if (!defaults.pack.roles?.some((role) => role.modelClass === profiles[id]?.modelClass))
      return fail("invalid_model_class", "profiles", id);
    profileLines[id] = line("profiles", id);
  }
  const declared = Object.entries(settings[bindingsKey] ?? {});
  const legacy = !modelPool && !extraIds.length && declared.every(([, entry]) => entry?.chain.length === 0);
  const explicit = !!modelPool || (!legacy && declared.length > 0);
  const bindings: RoleBindingMap = {};
  if (modelPool) {
    if (!work) return err({ code: "unknown_work_type", line: line("workType"), workType });
    for (const role of defaults.pack.roles ?? []) {
      const chain = Object.keys(profiles).filter((id) => profiles[id]?.modelClass === role.modelClass);
      if (chain.length) bindings[role.roleId] = { chain };
    }
    const missingRoles = [...new Set([...roles, "lead", "validator", "researcher"])].filter(
      (role) => !Object.hasOwn(bindings, role),
    );
    if (missingRoles.length) return err({ code: "missing_model_pool_roles", line: line("modelPool"), missingRoles });
  } else if (explicit) {
    if (!work) return err({ code: "unknown_work_type", line: line("workType"), workType });
    for (const [role, binding] of declared) {
      const path = ["settings", bindingsKey, role];
      if (!roles.has(role)) return fail("inactive_role", ...path);
      if (!binding?.chain.length) return fail("one_profile", ...path);
      if (binding.chain.some((id) => !Object.hasOwn(profiles, id))) return fail("unknown_profile", ...path);
      if (binding.distinct_provider_from && !roles.has(binding.distinct_provider_from))
        return fail("inactive_role", ...path);
      bindings[role] = binding;
    }
  } else if (primary) {
    bindings.lead = { chain: [profileId] };
    if (review) bindings.validator = { chain: [reviewId] };
  }
  // Check generated defaults, but store only the owner's choices. Unused profiles do not select a reviewer.
  if (explicit) patch[bindingsKey] = bindings;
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
      if (error.code === "DUPLICATE_PROFILE") return fail("repeated_profile", "settings", bindingsKey, error.role);
      if (error.code === "EMPTY_ACTIVE_BINDING") return fail(`missing_${error.role}_binding`, "settings", bindingsKey);
      return fail(error.code.toLowerCase(), "settings", bindingsKey, ...("role" in error ? [error.role] : []));
    }
    return fail(
      reason?.code ?? "invalid_settings",
      ...(reason && "key" in reason ? location(reason.key) : ["settings"]),
    );
  }
  const cap = after.value.values["spend.hard_cap"];
  // Amounts are decimal strings. Tiny positive amounts must not round to zero.
  if (
    cap.variant === "money" &&
    (cap.limit.currency !== "USD" || !/[1-9]/.test(cap.limit.amount) || cap.limit.amount.startsWith("-"))
  )
    return fail("expected_positive_usd", "settings", "spend.hard_cap");
  if (after.value.values["spend.warn_thresholds"].some((fraction) => fraction <= 0))
    return fail("expected_positive_fraction", "settings", "spend.warn_thresholds");
  const ownerProof = gatedChanges(before.value, after.value).map(({ path, gate }) => {
    const source = "member" in path ? ["settings", path.key, path.member] : location(path.key);
    return { ...path, gate, line: line(...source) };
  });
  const questionIndex = patch["policy.hard_deny"]?.indexOf(QUESTION_DENY) ?? -1;
  const node = doc.getIn(["settings", "policy.hard_deny", questionIndex], true);
  return ok({
    project: {
      // Stored with the setup, so that admission gives such a project one open ticket at a time.
      ...(environment?.run === "machine" && { run: environment.run }),
      ...(questionIndex >= 0 && {
        questionLine:
          isNode(node) && node.range ? lines.linePos(node.range[0]).line : line("settings", "policy.hard_deny"),
      }),
      projectId,
      provider,
      ...(providers !== undefined && { providers }),
      profileId,
      /** What the profile runs, if the file names it. It belongs to the owner's settings, so it is not part of the project's own. */
      model: primary && { model: primary.model, effort: primary.effort },
      ...(modelPool && { modelPool }),
      profiles,
      profileLines,
      legacy,
      explicit,
      storedProfiles: legacy && primary ? { [profileId]: primary } : profiles,
      profileRevision: after.value.provenance[profilesKey][profileId]?.revision,
      bindings,
      workType,
      allowedTeamIds,
      configuration,
      ...mergeWay,
      settings: patch,
      values: after.value.values,
      ownerProof,
    },
    launch: {
      approvalCode,
      passthrough,
      reviewApproval,
      helpers,
      ...(environment && { environment }),
      criticalPaths,
      ...(input.internet !== undefined && { internet }),
      ...(internet === "open" && input.allowedHosts !== undefined && { ignoredAllowedHosts: true }),
      allowedHosts,
      ...(linearProjectId !== undefined && { linearProjectId }),
      ...(tracker &&
        teamIds.length && { trackerStatus: { connectorInstanceId: tracker.connectorInstanceId, teamIds } }),
    },
  });
}

/** The next version of a project's file. A profile name that another project has too, one of `taken`, stays as it is. */
export const changeProjectFile = (
  text: string,
  change: ProjectFileChange,
  taken: readonly string[],
  defaults: ResolutionInputs,
) => changeFile(parseProjectFileWithLaunch, text, change, taken, defaults);

/** What a code host's connector gives for one repository. */
export interface CodeHostSettings {
  readonly connector: string;
  readonly connectorInstanceId: string;
  readonly externalRepoId: string;
  readonly baseRef: string;
}
/** What a tracker's connector gives for one place of tickets. */
export interface TrackerSettings {
  readonly connector: string;
  readonly connectorInstanceId: string;
  readonly allowedTeamIds: readonly string[];
}

/** The lines of a project file that say where its code and its tickets are. */
export function connections(codeHost: CodeHostSettings, tracker: TrackerSettings) {
  const connector = (connectorInstanceId: string) => ({
    connectorInstanceId,
    slot: "main",
    requiredCapabilities: [],
    enrollmentGeneration: 1,
    configDigest: digest({ connectorInstanceId }),
  });
  const { connectorInstanceId: codeHostInstanceId, externalRepoId, baseRef } = codeHost;
  return {
    allowedTeamIds: [...tracker.allowedTeamIds],
    configuration: {
      configId: "main",
      repos: [{ repoId: "main", codeHostInstanceId, externalRepoId, baseRef }],
      connectors: [
        { port: "code-host" as const, connector: codeHost.connector, ...connector(codeHostInstanceId) },
        { port: "work-source" as const, connector: tracker.connector, ...connector(tracker.connectorInstanceId) },
      ],
      profileImports: [],
    },
  };
}

/** The file of a first project. It names no provider or model: those are found at each start. */
export function newProjectFile(
  given: { projectId: string; codeHost: CodeHostSettings; tracker: TrackerSettings },
  defaults: ResolutionInputs,
) {
  const text = stringify({
    projectId: given.projectId,
    approvalCode: false,
    internet: "open",
    workType: "ticket_with_review",
    ...connections(given.codeHost, given.tracker),
  });
  const parsed = parseProjectFileWithLaunch(text, defaults);
  if (!parsed.ok)
    throw new Error(`The new project file has a mistake in line ${parsed.error.line}: ${parsed.error.code}`);
  return text;
}

/** Inherit file choices only from the setup in force. A terminal addition changes the snapshot, not the file digest. */
export function draftProjectFile(
  { project, launch }: Extract<ReturnType<typeof parseProjectFileWithLaunch>, { ok: true }>["value"],
  defaults: ResolutionInputs,
  stored: { digest: string; values: SettingsValues },
  target: {
    projectId: string;
    allowedTeamIds: string[];
    configuration: ProjectConfiguration;
    providers?: readonly string[];
    allowedHosts?: readonly string[];
  },
) {
  const { fileDigest, earlier } = fileIdentity(project);
  // A setup of an earlier version stays in force while a ticket is open.
  if (stored.digest !== fileDigest(project.settings) && stored.digest !== earlier) return;
  const base = resolve(defaults);
  if (!base.ok) return;
  const skipped = new Set<string>();
  const general = (path: string) => {
    if (path.startsWith("**/")) return true;
    skipped.add(path);
    return false;
  };
  const { "project.configuration": _configuration, ...settings } = project.settings;
  if (project.modelPool) delete settings[bindingsKey];
  // Terminal additions accept literal paths and subtrees only. Keep all snapshot-only protections.
  const declared = new Set(settings["policy.protected_paths"]);
  const named = new Set(settings["policy.hard_deny"]);
  const omit = !named.has(QUESTION_DENY) && stored.values["policy.hard_deny"].includes(QUESTION_DENY);
  for (const key of ["policy.hard_deny", "policy.protected_paths"] as const) {
    const shipped = new Set(base.value.values[key]);
    const extra = stored.values[key].filter((entry) =>
      key === "policy.hard_deny" && (entry.startsWith("skill:") || entry.startsWith("tool:"))
        ? named.has(entry)
        : !shipped.has(entry),
    );
    const entries =
      key === "policy.protected_paths" ? extra.filter((path) => !declared.has(path) || general(path)) : extra;
    if (entries.length) settings[key] = entries;
    else delete settings[key];
  }
  // Generated reviewers must be generated again. Only declared profiles have a line in the file.
  const generated = generatedModel(project);
  if (generated || target.providers) delete settings[bindingsKey];
  const primary = project.profiles[(generated && project.bindings.lead?.chain[0]) || project.profileId];
  const declaredIds = generated || target.providers ? [] : Object.keys(project.profileLines);
  const profiles = Object.fromEntries(declaredIds.map((id) => [id, project.profiles[id]]));
  const text = stringify({
    ...target,
    ...(primary &&
      !target.providers && {
        provider: project.provider,
        profileId: project.profileId,
        model: primary.model,
        effort: primary.effort,
      }),
    ...(Object.keys(profiles).length && { profiles }),
    workType: project.workType,
    approvalCode: launch.approvalCode,
    criticalPaths: launch.criticalPaths.filter(general),
    internet: target.allowedHosts === undefined ? "open" : "listed",
    passthrough: false,
    reviewApproval: launch.reviewApproval,
    settings,
  });
  const parsed = parseProjectFile(text, defaults);
  if (!parsed.ok) return;
  return {
    text,
    skippedPaths: [...skipped],
    ...(omit && {
      questionNotice: `The draft leaves out ${QUESTION_DENY} because the source file does not forbid questions.`,
    }),
  };
}
