import { existsSync } from "node:fs";
import { lstat, mkdir, realpath, rm } from "node:fs/promises";
import { isAbsolute, join } from "node:path";
import { LoginError } from "@acharapakha/factory-connectors/client-auth-file";
import type { MergeRule } from "@acharapakha/factory-connectors/github";
import { loadOwnProviders, providerSearchEnv } from "@acharapakha/factory-connectors/providers";
import { agyRuntime } from "@acharapakha/factory-connectors/runtime-agy";
import { claudeRuntime } from "@acharapakha/factory-connectors/runtime-claude";
import { codexRuntime } from "@acharapakha/factory-connectors/runtime-codex";
import { showsText } from "@acharapakha/factory-connectors/workspace-clone";
import { type Digest, type ProjectConfiguration, validateDigest, validateId } from "@acharapakha/factory-contracts";
import { whyOwnWorkTypeCannotRun } from "@acharapakha/factory-features/intake/api";
import {
  checkWorkType,
  choosesModels,
  machineDefaults,
  type Packs,
  ProgramFailure,
  parseProjectFileWithLaunch,
  parseWorkerProfiles,
  type ReleaseChange,
  repositoryPath,
  type SetupHost,
  SetupRefused,
  SetupStepFailed,
  servedTools,
  setUpProject,
  usedProviders,
  withModels,
} from "@acharapakha/factory-features/projects/api";
import { WORKSPACE_TOOL_NAMES } from "@acharapakha/factory-features/session/activities/host";
import { loadOwnWorkTypes } from "@acharapakha/factory-platform/own";
import { DamagedPacks, loadPacks } from "@acharapakha/factory-platform/packs";
import { listSkills } from "@acharapakha/factory-platform/skills";
import { ensureProjectNamespace } from "@acharapakha/factory-platform/temporal";
import { ProvisionError, readAdmission, readItemIntake } from "@acharapakha/factory-platform-db";
import { openSetupRepositories } from "@acharapakha/factory-platform-db/provision";
import { Connection } from "@temporalio/client";
import {
  type CodeHostEntry,
  type CodeHostList,
  CodeHostProblem,
  chooseCodeHost,
  codeHostNamed,
  loadCodeHosts,
  noCodeHost,
} from "./code-hosts.ts";
import { StartError } from "./database.ts";
import { operatorError } from "./logins.ts";
import { changeSetting } from "./project-add.ts";
import { controlProject } from "./project-control.ts";
import { editProject, editUsage } from "./project-edit.ts";
import { type Discovery, findProject, findUsage } from "./project-find.ts";
import type { modelDiscovery } from "./project-models.ts";
import {
  abandonProject,
  type Env,
  openProjectDatabase,
  ownerLogin,
  projectOperator,
  projectSettings,
  readProjectFile,
  SetupProblem,
  setting,
  settingsUsage,
} from "./project-operator.ts";
import { placeCommand, placeUsage } from "./project-place.ts";

import { accountEmails } from "./scan.ts";
import { loadTrackers, noTracker, type Tracker, type TrackerEntry, trackerNamed } from "./trackers.ts";

export { WorkOpen } from "./project-operator.ts";

/** Runs keep their files and clones here, so nobody else may enter it. */
async function dataRoot(env: Env): Promise<string> {
  const path = setting(env, "FACTORY_DATA_ROOT");
  const found = isAbsolute(path) ? await lstat(path).catch(() => undefined) : undefined;
  if (
    !found?.isDirectory() ||
    (found.mode & 0o077) !== 0 ||
    found.uid !== process.getuid?.() ||
    (await realpath(path)) !== path
  )
    throw new SetupProblem("FACTORY_DATA_ROOT must be an absolute folder of this user with mode 0700, without links.");
  return path;
}

type ChosenCodeHost = ReturnType<typeof chooseCodeHost>;

async function copyFromCodeHost({ repo, open }: ChosenCodeHost, branch: string, path: string) {
  const host = open();
  try {
    const copied = await host.mirrorRepository({ repo, branch, path });
    if (!copied.ok) throw new Error(copied.error.kind);
  } finally {
    await host.dispose?.();
  }
}

/**
 * Says how a change gets merged and what the target branch lacks. It only informs. GitHub alone can still refuse a
 * merge after the factory's last look at the checks.
 */
async function mergeRuleOnCodeHost({ repo, open }: ChosenCodeHost, branch: string): Promise<string | undefined> {
  const host = open();
  try {
    if (!host.mergeRule) return mergeRules.own;
    const read = await host.mergeRule(repo, branch);
    if (!read.ok) return mergeRules.unreadable;
    const rule = read.value;
    // A queue can be known although the rest of the rules isn't.
    if (rule.requiresMergeQueue === true) return mergeRules.queue;
    if ("reason" in rule || rule.requiresMergeQueue !== false) return mergeRules.unreadable;
    if (rule.requiresChecks && rule.requiresUpToDate === null) return mergeRules.unreadable;
    const merged = mergeRules.direct(rule);
    if (!rule.requiresChecks) return `${merged} ${mergeRules.noChecks}`;
    return rule.requiresUpToDate ? merged : `${merged} ${mergeRules.notUpToDate}`;
  } finally {
    await host.dispose?.();
  }
}

/** The factory gives no review on GitHub and resolves no conversation there, so what the rules ask for is named. */
function directMerge({ requiredApprovals, requiresCodeOwnerReview, requiresConversationResolution }: MergeRule) {
  const needs = [
    typeof requiredApprovals === "number" && requiredApprovals > 0 && `${requiredApprovals} approving review(s)`,
    requiresCodeOwnerReview === true && "a review by a code owner",
    requiresConversationResolution === true && "resolved conversations",
  ].filter((need) => need !== false);
  const unknown = [requiredApprovals, requiresCodeOwnerReview, requiresConversationResolution].some(
    (value) => typeof value === "object",
  );
  return (
    "The factory merges a change itself, directly into the target branch, once it is approved, by you or by whoever " +
    "this project lets approve for you, and its checks have passed" +
    (needs.length > 0 ? `; GitHub also requires ${needs.join(" and ")}, which the factory doesn't provide` : "") +
    (unknown ? "; it couldn't be read which reviews GitHub requires there" : "") +
    "."
  );
}
const byRule =
  "To have GitHub refuse such a merge, too, change the rules of that branch on GitHub. Setup changes nothing there.";
const mergeRules = {
  direct: directMerge,
  queue: "The target branch requires a merge queue, so the factory uses it for approved changes.",
  noChecks: `GitHub requires no check before a merge into the target branch. The factory waits for the checks it sees. ${byRule}`,
  notUpToDate: `GitHub doesn't require a branch to be up to date before a merge into the target branch. The factory looks before each merge. ${byRule}`,
  unreadable:
    "It couldn't be read whether GitHub requires checks, an up-to-date branch or a merge queue before the factory " +
    "merges an approved change directly into the target branch. Look at the rules of that branch on GitHub.",
  own: "This code host doesn't report branch merge rules. Check the rules of the target branch there.",
};

/** Each program that can run an agent: how its owner knows it, who starts it and where its path is set. */
const PROGRAMS = {
  claude: { title: "Claude", runtime: claudeRuntime, variable: "FACTORY_CLAUDE_PROGRAM" },
  codex: { title: "Codex", runtime: codexRuntime, variable: "FACTORY_CODEX_PROGRAM" },
  agy: { title: "Antigravity", runtime: agyRuntime, variable: "FACTORY_AGY_PROGRAM" },
} as const;
const programOf = (provider: string) => Object.entries(PROGRAMS).find(([id]) => id === provider)?.[1];
const titleOf = (provider = "") => programOf(provider)?.title ?? provider;

type OpenProvider = (options: Parameters<typeof codexRuntime>[0]) => Pick<ReturnType<typeof codexRuntime>, "pins">;

/** Construction checks the arguments offline. Only the returned reader asks the program for its pins. */
function programReader(
  program: string,
  runtime: OpenProvider,
  profile: { provider: string; model: string; effort: string },
  helpers: boolean,
  line?: number,
) {
  const tools = [
    ...servedTools(helpers).map((name) => `mcp__factory__${name}`),
    ...WORKSPACE_TOOL_NAMES.map((name) => `mcp__sandbox__${name}`),
  ];
  const runToken = () => Promise.reject(new Error("No session starts during setup"));
  try {
    const reader = runtime({ program, profile, tools, runToken });
    return () => reader.pins().catch(() => null);
  } catch {
    throw new SetupRefused("model_profile", line);
  }
}

function imageDigest(image: string): Digest {
  const digest = image.slice(image.indexOf("@") + 1);
  if (!/^[\w][\w./:-]*@/.test(image) || !validateDigest(digest))
    throw new SetupProblem("FACTORY_SANDBOX_IMAGE must name the image by digest: <name>@sha256:<digest>.");
  return digest;
}

async function ensureNamespace(address: string, projectId: string) {
  const connection = await Connection.connect({ address, connectTimeout: "10s" });
  try {
    await ensureProjectNamespace(connection, projectId);
  } finally {
    await connection.close();
  }
}

/** Only the kind of a refusal is known here. No text of a tracker or its program is ever shown. */
async function askTracker(entry: TrackerEntry, tracker: Tracker) {
  const reader = entry.connect()(tracker);
  if (!reader) throw new SetupProblem(entry.advice?.() ?? `Nothing on this machine can read ${entry.title}.`);
  const health = await reader.health();
  if (health.status !== "ok")
    throw new SetupProblem(entry.advice?.(health.reason) ?? `${entry.title} gave no usable answer (${health.reason}).`);
}

/** The tracker that the project names. Another one is never opened instead. */
function trackerOf(connectors: ProjectConfiguration["connectors"], trackers: readonly TrackerEntry[]) {
  const named = connectors.find(({ port }) => port === "work-source");
  if (!named) return undefined;
  const entry = trackerNamed(trackers, named.connector);
  if (!entry) throw new SetupProblem(noTracker(named.connector, trackers));
  const problem = entry.refuseId?.(named.connectorInstanceId);
  if (problem) throw new SetupProblem(problem);
  return { entry, connectorInstanceId: named.connectorInstanceId };
}

type Defaults = ReturnType<typeof machineDefaults>;
/** Everything that the file alone can show to be wrong. */
function readProject(
  text: string,
  defaults: Defaults,
  { roles, workTypes }: Packs,
  hosts: CodeHostList,
  trackers: readonly TrackerEntry[],
  own: Awaited<ReturnType<typeof loadOwnProviders<OpenProvider>>>,
  env?: Env,
  refused?: ReadonlyMap<string, string>,
) {
  const parsed = parseProjectFileWithLaunch(
    text,
    {
      ...defaults,
      pack: { ...defaults.pack, roles, workTypes },
    },
    refused,
  );
  if (!parsed.ok) {
    if (
      parsed.error.code === "refused_work_type" &&
      "message" in parsed.error &&
      typeof parsed.error.message === "string"
    )
      throw new SetupProblem(parsed.error.message);
    if ("workType" in parsed.error && typeof parsed.error.workType === "string") {
      checkWorkType(parsed.error.workType, workTypes);
    }
    const { code, line } = parsed.error;
    const message = "message" in parsed.error ? parsed.error.message : (fileProblems[code] ?? code);
    throw new SetupProblem(`Project file, line ${line}: ${message}`);
  }
  const { launch } = parsed.value;
  const found = env?.FACTORY_MODELS;
  const models = found === undefined ? undefined : parseWorkerProfiles(found);
  if (found !== undefined && !models)
    throw new SetupProblem("FACTORY_MODELS must hold the model profiles of this machine.");
  const project =
    models && !choosesModels(parsed.value.project) ? withModels(parsed.value.project, models) : parsed.value.project;
  if (env && !Object.keys(project.storedProfiles).length)
    throw new SetupProblem("No installed and signed-in program offers a model, so sign in to one and start again.");
  const { helpers } = launch;
  const { repos, connectors } = project.configuration;
  // All of them, also one that nothing uses yet: after the first ticket the setup can't be changed any more.
  for (const { port, connector } of connectors) {
    if (port === "code-host" && !codeHostNamed(hosts, connector)) throw new SetupProblem(noCodeHost(connector, hosts));
    if (port === "work-source" && !trackerNamed(trackers, connector))
      throw new SetupProblem(noTracker(connector, trackers));
  }
  for (const repo of repos) chooseCodeHost(project.configuration, repo, hosts);
  const tracker = trackerOf(connectors, trackers);
  const readers = Object.entries(project.storedProfiles).map(([id, profile]) => {
    const known = programOf(profile.provider);
    if (!known) {
      const provider = own.find(({ id }) => id === profile.provider);
      if (provider) {
        let program: string | undefined;
        try {
          program = env ? provider.find(providerSearchEnv(env)) : undefined;
        } catch {
          return { id, read: async () => null };
        }
        const read =
          program && isAbsolute(program)
            ? programReader(program, provider.open.bind(provider), profile, helpers, project.profileLines[id])
            : async () => null;
        return { id, read };
      }
      const titles = Object.values(PROGRAMS).map(({ title }) => title);
      throw new SetupProblem(
        `Profile ${id} names a provider that this factory has no connector for. It has one for ${titles.join(", ")}.`,
      );
    }
    const { variable: name, runtime } = known;
    const program = env ? env[name]?.trim() : "/nonexistent";
    if (!program) {
      if (env?.FACTORY_CHECK_PINNED_PROGRAMS === "true") return { id, read: async () => null };
      throw new SetupProblem(`Set ${name} for profile ${id}, or remove the profile if unused.`);
    }
    if (profile.provider !== "claude" && !isAbsolute(program))
      throw new SetupProblem(`${name} must be an absolute path`);
    const read = programReader(program, runtime, profile, helpers, project.profileLines[id]);
    return { id, read };
  });
  const pins = async () => {
    const entries = [];
    for (const { id, read } of readers) entries.push([id, await read()] as const);
    return Object.fromEntries(entries);
  };
  return { project, helpers, tracker, pins };
}

/** The outside world of the command. A test replaces the parts it can't reach. */
export interface Outside {
  namespace: typeof ensureNamespace;
  copy: typeof copyFromCodeHost;
  mergeRule: typeof mergeRuleOnCodeHost;
  codeHosts: readonly CodeHostEntry[];
  trackers: readonly TrackerEntry[];
  skills: typeof listSkills;
  models?: ReturnType<typeof modelDiscovery>;
}

async function setUp(
  file: string,
  env: Env,
  { namespace, copy, mergeRule, codeHosts: hosts, trackers, skills }: Outside,
  automatic: boolean,
) {
  const places = env.FACTORY_AGENT_PLACES;
  if (places !== undefined && (!/^[1-9]\d*$/.test(places) || Number(places) > 2_147_483_647))
    throw new SetupProblem("FACTORY_AGENT_PLACES must be a whole number from 1 to 2147483647.");
  const text = await readProjectFile(file);
  const { actor: owner } = await ownerLogin(env);
  const folder = await dataRoot(env);
  const image = setting(env, "FACTORY_SANDBOX_IMAGE");
  const sandboxImageDigest = imageDigest(image);
  const accountFile = setting(env, "FACTORY_ACCOUNT_FILE");
  const machineId = setting(env, "FACTORY_HOST_ID");
  if (!validateId(machineId)) throw new SetupProblem("FACTORY_HOST_ID must be a valid host identifier.");
  const instanceId = setting(env, "FACTORY_INSTANCE_ID");
  if (!validateId(instanceId)) throw new SetupProblem("FACTORY_INSTANCE_ID must be a valid identifier.");
  const workflowBuild = setting(env, "FACTORY_WORKFLOW_BUILD");
  if (!/^[0-9A-Za-z][0-9A-Za-z.+_-]{0,63}$/.test(workflowBuild))
    throw new SetupProblem("FACTORY_WORKFLOW_BUILD must be a version of letters, digits, dots, plus, hyphens.");
  const shipped = await loadPacks();
  const { catalogue, presets, shippedPacks, common, roles } = shipped;
  const { entries, refused } = await loadOwnWorkTypes(
    env.FACTORY_OWN_ROOT,
    shipped,
    whyOwnWorkTypeCannotRun,
    console.error,
  );
  const packs = { common, roles, workTypes: [...shipped.workTypes, ...entries] };
  const machine = { image, dataRoot: folder };
  const pack = { common: packs.common, presets };
  const { project, helpers, tracker, pins } = readProject(
    text,
    machineDefaults(machine, pack),
    packs,
    hosts,
    trackers,
    await loadOwnProviders<OpenProvider>(env.FACTORY_OWN_ROOT, console.error),
    env,
    refused,
  );
  // Only projects choosing another program need different defaults. These values identify stored snapshots.
  const used = usedProviders({ ...project.bindings, main: { chain: [project.profileId] } }, project.profiles);
  const defaults = machineDefaults({ ...machine, used }, pack);
  const addresses = await accountEmails(accountFile);

  await using closing = new AsyncDisposableStack();
  const { directory, service } = await openProjectDatabase(env, closing);
  const repositories = openSetupRepositories(service);
  try {
    const notes: string[] = [];
    const host: SetupHost = {
      directory,
      repositories,
      skippedProfile(id, provider) {
        notes.push(
          `Skipped profile ${id} because ${provider} could not confirm its settings. Run ${provider} --version and check the model and effort.`,
        );
      },
      ensureNamespace: (projectId) => namespace(setting(env, "TEMPORAL_ADDRESS", "127.0.0.1:7233"), projectId),
      async ensureFolders(projectId) {
        for (const path of [join(folder, "artifacts"), join(folder, "sources", projectId)])
          await mkdir(path, { recursive: true, mode: 0o700 });
      },
      async copyRepository(projectId, repo, opened) {
        const path = repositoryPath(folder, projectId, repo.repoId);
        const get = () => copy(chooseCodeHost(project.configuration, repo, hosts), repo.baseRef, path);
        await get().catch(async (cause) => {
          if (opened || !existsSync(path)) throw cause;
          // The file can name another repository now than the one that was copied, as long as no ticket has used the copy.
          await rm(path, { recursive: true });
          await get();
        });
        if (addresses.length > 0 && (await showsText(path, repo.baseRef, addresses)))
          throw new SetupProblem(
            "A provider account address appears in this repository, in a commit or a file. An agent that " +
              `reads it ends its ticket. Take the address out of ${accountFile}. The factory works without it.`,
          );
      },
      async checkTracker() {
        if (!tracker) return;
        const { entry, connectorInstanceId } = tracker;
        await askTracker(entry, { connectorInstanceId, allowedTeamIds: project.allowedTeamIds });
      },
      runtimeFacts: async () => ({
        pins: await pins(),
        sandboxImageDigest,
        workflowBuild,
        packs: shippedPacks,
      }),
      now: () => new Date().toISOString(),
    };
    const input = {
      project,
      helpers,
      owner,
      instanceId,
      machineId,
      defaults,
      packs,
      catalogue,
      skills: await skills(),
      automatic,
      ...(places && { places: Number(places) }),
    };
    const changes = await setUpProject(input, host);
    const kept: readonly ReleaseChange[] | undefined =
      env.FACTORY_SANDBOX_IMAGE_MISSING === "true" && !changes?.some(({ part }) => part === "sandbox_image")
        ? [
            ...(changes ?? []),
            { part: "sandbox_image", needed: sandboxImageDigest, installed: null, affectsTurn: true },
          ]
        : changes;
    const lacking = await Promise.all(
      project.configuration.repos.map((repo) =>
        mergeRule(chooseCodeHost(project.configuration, repo, hosts), repo.baseRef).catch(() => mergeRules.unreadable),
      ),
    );
    notes.push(...[...new Set(lacking)].flatMap(listed));
    const awaiting = [];
    if (kept?.some(({ affectsTurn }) => affectsTurn)) {
      const scope = await repositories.resolveScope(owner, project.projectId);
      if (!scope.ok) throw new SetupProblem("Could not read the open work that needs the earlier dependencies.");
      const { activeItemIds } = await readAdmission(scope.value);
      for (const itemId of activeItemIds) {
        const intake = await readItemIntake(scope.value, itemId);
        const identifier = intake?.ticket.identifier;
        awaiting.push(identifier && validateId(identifier) ? `${identifier} (${itemId})` : itemId);
      }
    }
    return { projectId: project.projectId, kept, image, notes, awaiting };
  } finally {
    await repositories.close().catch(() => {});
  }
}

const fileProblems: Record<string, string> = {
  invalid_helpers: "Write helpers: true or helpers: false.",
  invalid_providers: "List distinct provider IDs with automatic models.",
  expected_positive_usd: "Set the spending limit to an amount in USD greater than zero.",
  expected_positive_fraction: "Set each spending warning to a number greater than zero.",
  project_secrets:
    "configuration.connectors names a secret-store. The agent's container can't get project secrets yet, so remove it.",
  invalid_profile: "Check the profile name, provider, model, effort and model class.",
  duplicate_profile: "This ID already names the primary profile.",
  invalid_model_class: "Choose a model class used by a role in the installed packs.",
  model_class_mismatch: "The profile's model class doesn't match this role.",
  repeated_profile: "The chain names a profile more than once.",
  unknown_profile: "The chain names an unknown profile.",
  one_profile: "Choose at least one profile for this role.",
  invalid_model_pool: "Choose a valid model pool with project change.",
  missing_model_pool_roles: "Choose a usable model for each role with project change.",
  inactive_role: "This work type does not use this role. Remove the reference to the inactive role.",
  missing_lead_binding: "Choose at least one profile for lead.",
  missing_validator_binding: "Choose at least one profile for validator.",
  unsatisfiable_diversity: "These roles must use different providers.",
  self_distinction: "A role cannot require a different provider from itself.",
  reserved_review_profile: "This name is taken by the generated review profile. Remove the additional profile.",
};
const refusals: Record<SetupRefused["code"], string> = {
  owner_proof: "This setting loosens a protection and needs the owner's proof. Setup doesn't support that yet.",
  unknown_work_type: "No shipped pack has this workType.",
  ticket_only: "Choose a ticket type for the project. You can select research when starting an individual ticket.",
  cannot_run: "This workType can't run",
  repository_ids: "Two repository IDs differ only in upper and lower case.",
  model_profile: "The profile ID, its model or its effort isn't valid.",
};
const provisions: Record<
  Exclude<ProvisionError["code"], "archive_blocked" | "ticket_open" | "fixed_part" | "loosened">,
  string
> = {
  user_denied: "The owner’s user layer forbids questions.",
  user_changed: "The project has an older copy of the user layer, so run setup first.",
  invalid: "The project or its identities aren't valid.",
  busy: "Another project setup is running. Wait until it ends.",
  lock_lost: "Setup lost its lock with the database connection and stopped. Run the same command again.",
  not_owner: "This installation or project belongs to another login. Use the login of its owner.",
  identity_closed: "Access of the owner or a service was closed. Setup never opens it again.",
  not_available: "This project is suspended, archived, reserved or was made another way. Setup can't use it.",
  incomplete: "A result of an earlier step is missing.",
};
function provisionMessage({ code, subject }: ProvisionError): string {
  if (code === "archive_blocked")
    return (
      `Cannot archive while these remain unresolved: ${subject}.` +
      (/\b(operation|turn) /.test(subject ?? "")
        ? " If an operation stays here after its ticket has ended, look at it with " +
          "node deploy/local/factory.ts project recheck <project UUID> <operation>. It says whether you can settle it. " +
          "A turn that stays can't be settled yet. The project then can't be archived. Nothing is lost."
        : "")
    );
  if (code === "ticket_open")
    return (
      `The project file changed, and ${subject ? `ticket ${subject}` : "a ticket"} is still open. It goes on with the ` +
      "earlier file. Put the earlier values back and start again. Once the ticket has ended or is cancelled, change the file."
    );
  if (code === "fixed_part")
    return (
      `The project file changed ${subject}. That is fixed once a ticket was started, because finished tickets belong ` +
      "to it. Put the earlier value back. For another repository, tracker or profile give the file a new projectId: " +
      "that makes a new project, and earlier tickets stay with the old one."
    );
  if (code === "loosened")
    return (
      `The project file loosens ${subject}. Once a ticket was started, that needs the owner's proof, and setup doesn't ` +
      "support that yet. Put the earlier value back, or give the file a new projectId: that makes a new project."
    );
  return provisions[code];
}
const steps: Partial<Record<SetupStepFailed["step"], string>> = {
  temporal_route: "Check TEMPORAL_ADDRESS and that Temporal runs.",
  storage_root: "Check FACTORY_DATA_ROOT.",
  repository_copy: "Check the repository, its branch and the login of gh.",
  ticket_tracker: "Check the login of the ticket tracker, connectorInstanceId and allowedTeamIds.",
  settings: "The settings couldn't be resolved or stored.",
  runtime_release: "Check the installed programs, models and efforts. A revoked release is never used again.",
  capacity:
    "The project has another run slot, such as one for another FACTORY_HOST_ID or an earlier profileId. Put the " +
    "earlier value back. A profile name keeps its provider. Give the changed profile a new name. " +
    "If no ticket was started yet, you can also give the file a new projectId and start over.",
  access: "An identity, the settings or the release is missing.",
};

const listed = (text: string | undefined) => (text === undefined ? [] : [text]);

/** What the owner can do about each part that open tickets need and this machine no longer has. */
const goBack: Record<ReleaseChange["part"], (change: ReleaseChange, image: string) => string> = {
  program: ({ provider, needed, installed }) =>
    (installed === null
      ? `${titleOf(provider)} could not confirm its version and settings, and they started with ${needed}. ` +
        `Run ${provider} --version to see why, and check the model and effort.`
      : `${titleOf(provider)} is version ${installed}, and they started with ${needed}.`) +
    " To let their agents go on, install that version.",
  sandbox_image: ({ needed, installed }, image) =>
    installed === null
      ? `Docker could not open the required sandbox image ${image}. Restore it in Docker, for example with docker pull ${image}.`
      : "The sandbox image is another one. To let their agents go on, set " +
        `FACTORY_SANDBOX_IMAGE=${image.slice(0, image.indexOf("@"))}@${needed}, if Docker still has it.`,
  session: ({ installed }) =>
    installed === null
      ? "A required session configuration is missing. Restore the earlier profiles."
      : "The model, its effort or the tools are different. Check the earlier model and effort and the program's model list.",
};
/** Nothing is changed under an open ticket, so this says what works, what doesn't, and how to go on. */
function keptMessage(kept: readonly ReleaseChange[], image: string): string {
  return [
    "Open tickets keep what they started with, and this machine has changed since:",
    ...new Set(kept.map((change) => `- ${goBack[change.part](change, image)}`)),
    "Once no ticket is open, stop the factory and start it again: it then takes what is installed.",
  ].join("\n");
}

function stepAdvice({ step, cause }: SetupStepFailed) {
  if (cause instanceof SetupProblem || cause instanceof CodeHostProblem) return [cause.message];
  if (cause instanceof ProgramFailure) {
    const { provider, profileId } = cause;
    const program = titleOf(provider);
    if (!profileId) return [`${program} changed during setup. Wait for the update to finish.`];
    return [
      `For profile ${profileId}, run ${provider} --version and check the model and effort. Remove the profile if unused.`,
    ];
  }
  return listed(steps[step]);
}

export function setupMessage(error: unknown): string {
  if (
    error instanceof SetupProblem ||
    error instanceof CodeHostProblem ||
    error instanceof StartError ||
    error instanceof DamagedPacks
  )
    return error.message;
  if (error instanceof LoginError) return operatorError(error);
  if (error instanceof SetupRefused) {
    const { code, line, workTypes, why } = error;
    const usable = workTypes.length > 0 ? ` Use one of these: ${workTypes.join(", ")}.` : "";
    return `${line === undefined ? "" : `Project file, line ${line}: `}${refusals[code]}${why === undefined ? "" : `: ${why}.`}${usable}`;
  }
  if (error instanceof ProvisionError) return provisionMessage(error);
  if (error instanceof SetupStepFailed)
    return [
      `Setup failed at step ${error.step}.`,
      ...stepAdvice(error),
      error.active ? "The project stays active." : "The project isn't open yet.",
      "Run the same command again to repeat it.",
    ].join(" ");
  return "Project setup failed.";
}

export async function projectCommand(
  args: readonly string[],
  env: Env = process.env,
  outside: Partial<Outside & Discovery> = {},
): Promise<string> {
  const [verb, file, option] = args;
  if (verb === "control" && file && args.length === 2) return controlProject(file, env);
  if (verb === "find") return findProject(args.slice(1), env, readProjectFile, outside);
  if (verb === "edit") return editProject(args.slice(1), env, readProjectFile, outside, outside.models);
  if (verb === "settings")
    return (file === "add" || file === "allow-questions" ? changeSetting : projectSettings)(args.slice(1), env);
  if (verb === "place") return placeCommand(args.slice(1), env);
  if ((verb === "inventory" && args.length <= 2) || (verb === "idle" && args.length === 1))
    return projectOperator(verb, env, file);
  if (verb === "abandon" && file && args.length === 2) return abandonProject(file, env);
  if (verb === "archive")
    throw new SetupProblem("Use node deploy/local/factory.ts project archive <project UUID> with the factory stopped.");
  if (verb === "delete") throw new SetupProblem("Deleting a project isn't supported.");
  const automatic = verb === "setup" && args.length === 3 && option === "--automatic";
  if ((verb !== "setup" && verb !== "check") || !file || (args.length !== 2 && !automatic))
    throw new SetupProblem(
      `Use: project setup <file> [--automatic], project check <file>, ${findUsage}, ${editUsage}, project inventory [project ID], project idle, ${placeUsage} or ${settingsUsage}`,
    );
  const hosts = outside.codeHosts ?? (await loadCodeHosts(env));
  const list = outside.trackers ?? (await loadTrackers(env));
  if (verb === "check") {
    const shipped = await loadPacks();
    const { common, presets, roles } = shipped;
    const { entries, refused } = await loadOwnWorkTypes(env.FACTORY_OWN_ROOT, shipped, whyOwnWorkTypeCannotRun);
    const workTypes = [...shipped.workTypes, ...entries];
    // The machine's own values don't decide whether the file is well formed.
    const defaults = machineDefaults({ image: "none", dataRoot: "/" }, { common, presets });
    const { project } = readProject(
      await readProjectFile(file),
      defaults,
      { common, roles, workTypes },
      hosts,
      list,
      await loadOwnProviders<OpenProvider>(env.FACTORY_OWN_ROOT, console.error),
      undefined,
      refused,
    );
    checkWorkType(project.workType, workTypes);
    return "The project file is well formed.";
  }
  const { projectId, kept, image, notes, awaiting } = await setUp(
    file,
    env,
    {
      namespace: ensureNamespace,
      copy: copyFromCodeHost,
      mergeRule: mergeRuleOnCodeHost,
      codeHosts: hosts,
      trackers: list,
      skills: listSkills,
      ...outside,
    },
    automatic,
  );
  const state = kept?.length
    ? keptMessage(kept, image)
    : "A worker and a runner that already run must be started again: they read it only at their start.";
  const blocked = kept?.some(({ affectsTurn }) => affectsTurn);
  const hold = blocked
    ? [
        `Project ${projectId} is waiting for pinned dependencies.`,
        ...awaiting.map((ticket) => `Open work: ${ticket}`),
        "Restore the required dependencies, then stop the factory and run factory up again.",
      ]
    : [];
  return [...hold, `Project ${projectId} is active. ${state}`, ...notes].join("\n");
}
