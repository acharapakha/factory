import { existsSync } from "node:fs";
import { delimiter, isAbsolute, join } from "node:path";
import {
  formats,
  type ProjectId,
  type SettingsValues,
  validateId,
  validateSettingsPatchForUser,
} from "@acharapakha/factory-contracts";
import { type ActivityName, activities as declared } from "@acharapakha/factory-contracts/temporal";
import { CLEAN_UP_MS, holdHost } from "@acharapakha/factory-features/session/activities/host";
import {
  assertNamespaceMode,
  NAMESPACE_MODE_PER_PROJECT,
  projectNamespace,
  runWorkers,
  type SupportedNamespaceMode,
  type WorkerRegistration,
} from "@acharapakha/factory-platform/temporal";
import { type CheckReports, checkReports, openSessionHost, ProgramCheckFailed, runnerStopped } from "./session.ts";
import { runnerTracing } from "./tracing.ts";

/** The only variables a runner may be started with: its own settings and what a plain login shell sets. */
const ALLOWED_ENV: ReadonlySet<string> = new Set([
  "FACTORY_ACCOUNT_FILE",
  "FACTORY_ALLOWED_HOSTS",
  "FACTORY_CLAUDE_EFFORT",
  "FACTORY_CLAUDE_MODEL",
  "FACTORY_CLAUDE_PROGRAM",
  "FACTORY_CODEX_PROGRAM",
  "FACTORY_AGY_PROGRAM",
  "FACTORY_DATA_ROOT",
  "FACTORY_DOCKER_SOCKET",
  "FACTORY_HOST_ID",
  "FACTORY_MCP_URL",
  "FACTORY_NAMESPACE_MODE",
  "FACTORY_OTLP_TRACES_URL",
  "FACTORY_PROFILE_ID",
  "FACTORY_PROFILES",
  "FACTORY_PROJECT_HOSTS",
  "FACTORY_PROJECTS",
  "FACTORY_PROXY_ID_FILE",
  "FACTORY_PROXY_SETTINGS",
  "FACTORY_RUNNER_KEY_FILE",
  "FACTORY_RUNNER_URL",
  "FACTORY_SANDBOX_IMAGE",
  "FACTORY_SCANNER",
  "FACTORY_TEST_STAND_INS",
  "FACTORY_WORKFLOW_BUILD",
  "TEMPORAL_ADDRESS",
  "HOME",
  "LANG",
  "LC_ALL",
  "LC_CTYPE",
  "LOGNAME",
  "OLDPWD",
  "PATH",
  "PWD",
  "SHELL",
  "SHLVL",
  "TERM",
  "TMPDIR",
  "TZ",
  "USER",
  "_",
  // macOS sets these on every process it starts.
  "__CF_USER_TEXT_ENCODING",
  "XPC_FLAGS",
  "XPC_SERVICE_NAME",
]);

export interface RunnerShellConfig {
  readonly hostId: string;
  readonly temporalAddress: string;
  readonly namespaceMode: SupportedNamespaceMode;
  readonly projectIds: readonly ProjectId[];
}

/** What the session host needs. Every path is absolute. */
export interface HostSettings {
  readonly dataRoot: string;
  readonly dockerSocket: string;
  readonly image: string;
  readonly scanner: string;
  readonly traces?: { build: string; url: string };
  readonly profileId: string;
  readonly profiles: SettingsValues["user.model_profiles.{id}"];
  readonly codexProgram?: string;
  readonly agyProgram?: string;
  readonly claude: { readonly program: string; readonly model: string; readonly effort: string };
  /** The factory tools of the agents. */
  readonly toolsUrl: string;
  /** Where the API answers this runner, and the file with the key for it. */
  readonly live: { readonly url: string; readonly keyFile: string };
  readonly accountFile: string;
  /** With an empty list of hosts a sandbox reaches no network at all. A run of an earlier start may have had some. */
  readonly proxy?: { readonly hosts: readonly string[]; readonly idFile: string; readonly settingsFile: string };
}

/** The proxy's rule, `isHostName` in `apps/proxy/src/bindings/settings.ts`. Change both together. */
const isHostName = (name: string): boolean =>
  name.length <= 253 && /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(name);

/** The proxy refuses all its settings for one wrong name, so the start refuses it first, without showing it. */
function allowedHosts(list: string): readonly string[] {
  const hosts = list.split(",").flatMap((host) => host.trim() || []);
  const wrong = hosts.findIndex((host) => !isHostName(host));
  if (wrong >= 0)
    throw new Error(
      `FACTORY_ALLOWED_HOSTS: entry ${wrong + 1} is not a host name. Write plain names in lower case, such as registry.npmjs.org, without https://, port, path or *.`,
    );
  return hosts;
}

/** The installed Claude program. Another one is only for tests, which have to say so. */
function claudeProgram(env: Readonly<Record<string, string | undefined>>): string {
  const other = env.FACTORY_CLAUDE_PROGRAM?.trim();
  if (other) {
    if (env.FACTORY_TEST_STAND_INS !== "allowed")
      throw new Error("Unset FACTORY_CLAUDE_PROGRAM. The runner uses the installed program");
    if (!isAbsolute(other)) throw new Error("FACTORY_CLAUDE_PROGRAM must be an absolute path");
    return other;
  }
  const folders = (env.PATH ?? "").split(delimiter).filter((folder) => isAbsolute(folder));
  const found = folders.map((folder) => join(folder, "claude")).find((path) => existsSync(path));
  if (!found) throw new Error("The Claude program is not in PATH. Install it");
  return found;
}

/** The primary profile is supplied separately and can never be replaced by the additional ones. */
function workerProfiles(profileId: string, model: string, effort: string, extra?: string) {
  const invalid = new Error("Invalid FACTORY_PROFILES");
  let profiles: unknown;
  try {
    profiles = JSON.parse(extra ?? "{}");
  } catch {
    throw invalid;
  }
  if (!profiles || typeof profiles !== "object" || Array.isArray(profiles) || Object.hasOwn(profiles, profileId))
    throw invalid;
  const all = { ...profiles, [profileId]: { provider: "claude", model, effort, modelClass: "coding" } };
  const key = "user.model_profiles.{id}";
  const patch: unknown = { [key]: all };
  if (!validateSettingsPatchForUser(patch)) throw invalid;
  const result: HostSettings["profiles"] = {};
  for (const [id, profile] of Object.entries(patch[key] ?? {})) {
    if (!profile || !["claude", "codex", "agy"].includes(profile.provider) || !validateId(profile.model)) throw invalid;
    result[id] = profile;
  }
  return result;
}

function reader(env: Readonly<Record<string, string | undefined>>) {
  const setting = (name: string) => {
    const value = env[name]?.trim();
    if (!value) throw new Error(`Set ${name}`);
    return value;
  };
  const path = (name: string) => {
    const value = setting(name);
    if (!isAbsolute(value)) throw new Error(`${name} must be an absolute path`);
    return value;
  };
  return { setting, path };
}

export type EngineSettings = Pick<HostSettings, "dataRoot" | "dockerSocket" | "image" | "proxy">;

/** What working with containers and run folders needs, without any agent program. */
export function parseEngineSettings(env: Readonly<Record<string, string | undefined>>): EngineSettings {
  const { setting, path } = reader(env);
  const image = setting("FACTORY_SANDBOX_IMAGE");
  if (!/^[\w./:-]+@sha256:[a-f0-9]{64}$/.test(image))
    throw new Error("FACTORY_SANDBOX_IMAGE must name the image by digest: <name>@sha256:<digest>");
  const hosts = allowedHosts(env.FACTORY_ALLOWED_HOSTS ?? "");
  return {
    dataRoot: path("FACTORY_DATA_ROOT"),
    dockerSocket: path("FACTORY_DOCKER_SOCKET"),
    image,
    ...((hosts.length > 0 || env.FACTORY_PROXY_ID_FILE || env.FACTORY_PROXY_SETTINGS) && {
      proxy: { hosts, idFile: path("FACTORY_PROXY_ID_FILE"), settingsFile: path("FACTORY_PROXY_SETTINGS") },
    }),
  };
}

export function parseHostSettings(env: Readonly<Record<string, string | undefined>>): HostSettings {
  const { setting, path } = reader(env);
  const engine = parseEngineSettings(env);
  const build = env.FACTORY_WORKFLOW_BUILD;
  const url = env.FACTORY_OTLP_TRACES_URL;
  const port = url && /^http:\/\/127\.0\.0\.1:([1-9]\d{0,4})\/v1\/traces$/.exec(url)?.[1];
  const profileId = setting("FACTORY_PROFILE_ID");
  const model = setting("FACTORY_CLAUDE_MODEL");
  const effort = setting("FACTORY_CLAUDE_EFFORT");
  const profiles = workerProfiles(profileId, model, effort, env.FACTORY_PROFILES);
  const needs = (name: string) => Object.values(profiles).some(({ provider }) => provider === name);
  return {
    ...engine,
    scanner: path("FACTORY_SCANNER"),
    ...(build && url && port && Number(port) <= 65535 && { traces: { build, url } }),
    profileId,
    profiles,
    claude: { program: claudeProgram(env), model, effort },
    ...(needs("codex") && { codexProgram: path("FACTORY_CODEX_PROGRAM") }),
    ...(needs("agy") && { agyProgram: path("FACTORY_AGY_PROGRAM") }),
    toolsUrl: setting("FACTORY_MCP_URL"),
    live: { url: setting("FACTORY_RUNNER_URL"), keyFile: path("FACTORY_RUNNER_KEY_FILE") },
    accountFile: path("FACTORY_ACCOUNT_FILE"),
  };
}

type Hosts = HostSettings | { live: HostSettings["live"]; projects: ReadonlyMap<ProjectId, HostSettings> };

const record = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** Project files can choose profiles and destinations, never a program, key or socket. */
export function parseHosts(env: NodeJS.ProcessEnv, { projectIds }: RunnerShellConfig): Hosts {
  const raw = env.FACTORY_PROJECT_HOSTS;
  if (raw === undefined) {
    if (projectIds.length > 1 && allowedHosts(env.FACTORY_ALLOWED_HOSTS ?? "").length > 0)
      throw new Error("FACTORY_ALLOWED_HOSTS is for one project. Give each project its hosts in FACTORY_PROJECT_HOSTS");
    return parseHostSettings(env);
  }
  const invalid = new Error("Invalid FACTORY_PROJECT_HOSTS");
  const shared = [
    "FACTORY_PROFILE_ID",
    "FACTORY_CLAUDE_MODEL",
    "FACTORY_CLAUDE_EFFORT",
    "FACTORY_PROFILES",
    "FACTORY_ALLOWED_HOSTS",
  ];
  if (shared.some((name) => env[name] !== undefined)) throw invalid;
  let input: unknown;
  try {
    input = JSON.parse(raw);
  } catch {
    throw invalid;
  }
  if (!record(input) || Object.keys(input).length !== projectIds.length) throw invalid;
  const projects = new Map<ProjectId, HostSettings>();
  for (const id of projectIds) {
    const entry = input[id];
    if (!formats.uuid(id) || !record(entry) || Object.keys(entry).length !== 5) throw invalid;
    const { profileId, model, effort, extraProfiles, allowedHosts } = entry;
    if (
      typeof profileId !== "string" ||
      typeof model !== "string" ||
      typeof effort !== "string" ||
      !record(extraProfiles) ||
      !Array.isArray(allowedHosts) ||
      !allowedHosts.every((host: unknown) => typeof host === "string" && isHostName(host))
    )
      throw invalid;
    projects.set(
      id,
      parseHostSettings({
        ...env,
        FACTORY_PROFILE_ID: profileId,
        FACTORY_CLAUDE_MODEL: model,
        FACTORY_CLAUDE_EFFORT: effort,
        FACTORY_PROFILES: JSON.stringify(extraProfiles),
        FACTORY_ALLOWED_HOSTS: allowedHosts.join(","),
      }),
    );
  }
  const first = projects.values().next().value;
  if (!first) throw invalid;
  return { live: first.live, projects };
}

const HOST_ID = /^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$/;

/** Refuses any variable that isn't on the allowlist, by name only, and reads this machine's name. */
export function parseHostId(env: Readonly<Record<string, string | undefined>>): string {
  const unexpected = Object.keys(env).filter((name) => !ALLOWED_ENV.has(name));
  if (unexpected.length > 0) {
    throw new Error(`runner must not receive ${unexpected.sort().join(", ")}; start it with a clean environment`);
  }

  const hostId = env.FACTORY_HOST_ID?.trim() ?? "";
  if (!HOST_ID.test(hostId) || hostId.includes("..")) {
    throw new Error("FACTORY_HOST_ID must be a valid host identifier");
  }
  return hostId;
}

/** Parses and validates host-runner config. */
export function parseRunnerConfig(env: Readonly<Record<string, string | undefined>>): RunnerShellConfig {
  const hostId = parseHostId(env);
  const namespaceMode = assertNamespaceMode(env.FACTORY_NAMESPACE_MODE?.trim() || NAMESPACE_MODE_PER_PROJECT);
  const temporalAddress = env.TEMPORAL_ADDRESS?.trim() || "127.0.0.1:7233";
  const rawProjects = env.FACTORY_PROJECTS?.trim() ?? "";
  const projectIds = rawProjects
    .split(",")
    .map((entry) => entry.trim())
    .filter((entry) => entry.length > 0) as ProjectId[];

  if (projectIds.length === 0) {
    throw new Error("FACTORY_PROJECTS must name at least one project ID");
  }
  if (new Set(projectIds).size !== projectIds.length)
    throw new Error("FACTORY_PROJECTS names a project more than once");
  for (const projectId of projectIds) {
    projectNamespace(projectId);
  }
  return { hostId, temporalAddress, namespaceMode, projectIds };
}

const isActivity = (name: string): name is ActivityName => Object.hasOwn(declared, name);
/** Everything a workflow can call on a host's queue. The start is refused while one of them has no answer. */
const calls = Object.keys(declared)
  .filter(isActivity)
  .filter((name) => declared[name].execution === "host");

/** The clean-up holds a project's folder for a minute at most. A runner that is ending needs less. */
const LOCK_WAIT_MS = CLEAN_UP_MS + 15_000;

/** One unversioned host worker per recovered project on `run.<hostId>`, with no workflows. */
async function hostRegistrations(
  config: RunnerShellConfig,
  settings: Hosts,
  report: (line: string) => void,
  checks: CheckReports,
  lifetime: AsyncDisposableStack,
) {
  const registrations = [];
  let failure: string | undefined;
  // The hosts of one runner share its trace address, scanner, key and account file.
  const [shared] = "projects" in settings ? settings.projects.values() : [settings];
  if (!shared) throw new Error("Missing project host settings");
  const tracing = runnerTracing(shared, lifetime);
  const recover = "Check access to the project's host folder and Docker, then stop the factory and start it again.";
  for (const projectId of config.projectIds) {
    try {
      const host = "projects" in settings ? settings.projects.get(projectId) : settings;
      if (!host) throw new Error("Missing project host settings");
      const lock = await holdHost(join(host.dataRoot, projectId, "host"), "a runner", LOCK_WAIT_MS);
      if ("heldBy" in lock) {
        failure = `The folder of project ${projectId} is used by ${lock.heldBy}. Wait until it has ended or stop it, then stop the factory and start it again.`;
        report(`Runner skipped project ${projectId}. ${failure}`);
        continue;
      }
      // A host that opened keeps the lock until the process ends, because its last calls can outlive the worker.
      let activities: Awaited<ReturnType<typeof openSessionHost>>;
      try {
        activities = await openSessionHost(host, projectId, config.hostId, report, checks, lifetime, tracing);
      } catch (error) {
        lock.release();
        throw error;
      }
      registrations.push({
        role: "host",
        projectId,
        hostId: config.hostId,
        activities,
        calls,
      } satisfies WorkerRegistration);
    } catch (error) {
      if (error instanceof ProgramCheckFailed) {
        if (!("projects" in settings)) throw await runnerStopped(settings.live, config.projectIds, error.message);
        failure ??= error.message;
        report(`Runner skipped project ${projectId}. ${error.message}`);
        continue;
      }
      if (!(error instanceof Error && "type" in error && error.type === "host_recovery_failed")) throw error;
      failure = `No project host could recover. ${recover}`;
      report(`Runner skipped project ${projectId} because its host could not recover. ${recover}`);
    }
  }
  if (!registrations.length) throw await runnerStopped(settings.live, config.projectIds, failure ?? recover);
  return registrations;
}

/** Only connected workers may advertise their checks. A failed start must clear even projects it never opened. */
export async function runRunner(
  config: RunnerShellConfig,
  settings: Hosts,
  report: (line: string) => void,
  ready: (line: string) => void,
) {
  await using lifetime = new AsyncDisposableStack();
  const checks = await checkReports(settings.live, config.projectIds, report);
  let stopping: Promise<unknown> | undefined;
  const stop = () => (stopping ??= Promise.all(Array.from(checks.values(), (check) => check.stop())));
  try {
    const registrations = await hostRegistrations(config, settings, report, checks, lifetime);
    const served = registrations.map(({ projectId }) => projectId);
    // The SDK starts draining on the signal. Withdraw now, even while open work is finishing.
    process.once("SIGINT", stop);
    process.once("SIGTERM", stop);
    await runWorkers(config.temporalAddress, { namespaceMode: config.namespaceMode, registrations }, () => {
      if (stopping) return;
      ready(`Runner ready for ${served.join(", ")} on host ${config.hostId}`);
      for (const id of served) checks.get(id)?.connect();
    });
  } finally {
    process.off("SIGINT", stop);
    process.off("SIGTERM", stop);
    await stop();
  }
}
