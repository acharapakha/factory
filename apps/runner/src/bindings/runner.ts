import { existsSync } from "node:fs";
import { delimiter, isAbsolute, join } from "node:path";
import { findModels, loadOwnProviders } from "@acharapakha/factory-connectors/providers";
import {
  formats,
  type ProjectId,
  type SettingsValues,
  validateId,
  validateSettingsPatchForUser,
} from "@acharapakha/factory-contracts";
import { type ActivityName, activities as declared } from "@acharapakha/factory-contracts/temporal";
import { type ProjectEnvironment, projectEnvironment } from "@acharapakha/factory-features/projects/activities/host";
import {
  assertNamespaceMode,
  NAMESPACE_MODE_PER_PROJECT,
  projectNamespace,
  runWorkers,
  type SupportedNamespaceMode,
} from "@acharapakha/factory-platform/temporal";
import { isHostName } from "./network.ts";
import {
  type CheckReports,
  checkReports,
  NoAgent,
  type OwnRuntime,
  openSessionHost,
  ProgramCheckFailed,
  runnerStopped,
} from "./session.ts";
import { runnerTracing } from "./tracing.ts";

function factoryHome(folder: string) {
  if (!isAbsolute(folder)) throw new Error("FACTORY_HOME must be an absolute path.");
  return folder;
}

/** The only variables a runner may be started with: its own settings and what a plain login shell sets. */
const ALLOWED_ENV: ReadonlySet<string> = new Set([
  "FACTORY_ACCOUNT_FILE",
  "FACTORY_AGENT_PLACES",
  "FACTORY_ALLOWED_HOSTS",
  "FACTORY_CLAUDE_PROGRAM",
  "FACTORY_CODEX_PROGRAM",
  "FACTORY_AGY_PROGRAM",
  "FACTORY_DATA_ROOT",
  "FACTORY_DOCKER_SOCKET",
  "FACTORY_ENVIRONMENT",
  "FACTORY_HAND_BACK_TRIAL",
  "FACTORY_HELPERS",
  "FACTORY_HOME",
  "FACTORY_HOST_ID",
  "FACTORY_INTERNET",
  "FACTORY_MCP_URL",
  "FACTORY_NAMESPACE_MODE",
  "FACTORY_OTLP_TRACES_URL",
  "FACTORY_OWN_ROOT",
  "FACTORY_PROFILES",
  "FACTORY_PROJECT_HOSTS",
  "FACTORY_PROJECT_FILE",
  "FACTORY_PROJECTS",
  "FACTORY_PROXY_ID_FILE",
  "FACTORY_PROXY_PORT_FILE",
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
  readonly held?: boolean;
  readonly hostId: string;
  readonly temporalAddress: string;
  readonly namespaceMode: SupportedNamespaceMode;
  readonly projectIds: readonly ProjectId[];
}

/** What the session host needs. Every path is absolute. */
export interface HostSettings {
  readonly maxSessions: number;
  readonly dataRoot: string;
  readonly dockerSocket: string;
  readonly image: string;
  readonly scanner: string;
  readonly traces?: { build: string; url: string };
  readonly helpers: boolean;
  readonly environment?: ProjectEnvironment;
  /** The factory's folder, which commands on this machine never read. */
  readonly factoryHome?: string;
  /** The user's own folder, with the own skills of a run. */
  readonly ownRoot?: string;
  readonly profiles: SettingsValues["user.model_profiles.{id}"];
  readonly codexProgram?: string;
  readonly agyProgram?: string;
  readonly claudeProgram?: string | undefined;
  /** The factory tools of the agents. */
  readonly toolsUrl: string;
  /** Where the API answers this runner, and the file with the key for it. */
  readonly live: { readonly url: string; readonly keyFile: string };
  readonly accountFile: string;
  /** With an empty list of hosts a sandbox reaches no network at all. A run of an earlier start may have had some. */
  readonly proxy?: {
    readonly internet?: "open" | "listed";
    readonly hosts: readonly string[];
    readonly idFile: string;
    readonly portFile?: string;
    readonly settingsFile: string;
    readonly projectFile?: string;
  };
}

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
function claudeProgram(env: Readonly<Record<string, string | undefined>>) {
  const other = env.FACTORY_CLAUDE_PROGRAM?.trim();
  if (other) {
    if (env.FACTORY_TEST_STAND_INS !== "allowed")
      throw new Error("Unset FACTORY_CLAUDE_PROGRAM. The runner uses the installed program");
    if (!isAbsolute(other)) throw new Error("FACTORY_CLAUDE_PROGRAM must be an absolute path");
    return other;
  }
  const folders = (env.PATH ?? "").split(delimiter).filter((folder) => isAbsolute(folder));
  const found = folders.map((folder) => join(folder, "claude")).find((path) => existsSync(path));
  return found;
}

function workerProfiles(text: string) {
  const invalid = new Error("Invalid FACTORY_PROFILES");
  const key = "user.model_profiles.{id}";
  let patch: unknown;
  try {
    patch = { [key]: JSON.parse(text) };
  } catch {
    throw invalid;
  }
  if (!validateSettingsPatchForUser(patch)) throw invalid;
  const result: HostSettings["profiles"] = {};
  for (const [id, profile] of Object.entries(patch[key] ?? {})) {
    if (!profile || !validateId(profile.model)) throw invalid;
    result[id] = profile;
  }
  if (!Object.keys(result).length) throw invalid;
  return result;
}

export function parseHostSettings(env: Readonly<Record<string, string | undefined>>): HostSettings {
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
  const places = env.FACTORY_AGENT_PLACES ?? "2";
  if (!/^[1-9]\d*$/.test(places) || Number(places) > 2_147_483_647)
    throw new Error("FACTORY_AGENT_PLACES must be a whole number from 1 to 2147483647.");
  const image = setting("FACTORY_SANDBOX_IMAGE");
  if (!/^[\w./:-]+@sha256:[a-f0-9]{64}$/.test(image))
    throw new Error("FACTORY_SANDBOX_IMAGE must name the image by digest: <name>@sha256:<digest>");
  let raw: unknown;
  if (env.FACTORY_ENVIRONMENT !== undefined) {
    try {
      raw = JSON.parse(env.FACTORY_ENVIRONMENT);
    } catch {
      throw new Error("Invalid FACTORY_ENVIRONMENT");
    }
  }
  const environment = projectEnvironment(raw);
  if (typeof environment === "string") throw new Error(environment);
  const internet = env.FACTORY_INTERNET;
  if (internet !== undefined && internet !== "open" && internet !== "listed")
    throw new Error("FACTORY_INTERNET must be open or listed.");
  const hosts = allowedHosts(env.FACTORY_ALLOWED_HOSTS ?? "");
  if (internet === "open" && hosts.length > 0)
    throw new Error("FACTORY_ALLOWED_HOSTS cannot be set with FACTORY_INTERNET=open.");
  const portFile = env.FACTORY_PROXY_PORT_FILE === undefined ? undefined : path("FACTORY_PROXY_PORT_FILE");
  const proxy =
    internet !== undefined ||
    hosts.length > 0 ||
    portFile ||
    env.FACTORY_PROXY_ID_FILE ||
    env.FACTORY_PROXY_SETTINGS ||
    env.FACTORY_PROJECT_FILE;
  const build = env.FACTORY_WORKFLOW_BUILD;
  const url = env.FACTORY_OTLP_TRACES_URL;
  const port = url && /^http:\/\/127\.0\.0\.1:([1-9]\d{0,4})\/v1\/traces$/.exec(url)?.[1];
  const dataRoot = path("FACTORY_DATA_ROOT");
  const profiles = workerProfiles(setting("FACTORY_PROFILES"));
  const needs = (name: string) => Object.values(profiles).some(({ provider }) => provider === name);
  return {
    dataRoot,
    maxSessions: Number(places),
    dockerSocket: path("FACTORY_DOCKER_SOCKET"),
    image,
    scanner: path("FACTORY_SCANNER"),
    ...(build && url && port && Number(port) <= 65535 && { traces: { build, url } }),
    ...(environment && { environment }),
    // Not trimmed: a space at the end belongs to the folder's name, and without it the folder would stay open.
    ...(env.FACTORY_HOME !== undefined && { factoryHome: factoryHome(env.FACTORY_HOME) }),
    helpers: env.FACTORY_HELPERS === "on",
    ...(env.FACTORY_OWN_ROOT?.trim() && { ownRoot: path("FACTORY_OWN_ROOT") }),
    profiles,
    ...(needs("claude") && { claudeProgram: claudeProgram(env) }),
    ...(needs("codex") && { codexProgram: path("FACTORY_CODEX_PROGRAM") }),
    ...(needs("agy") && { agyProgram: path("FACTORY_AGY_PROGRAM") }),
    toolsUrl: setting("FACTORY_MCP_URL"),
    live: { url: setting("FACTORY_RUNNER_URL"), keyFile: path("FACTORY_RUNNER_KEY_FILE") },
    accountFile: path("FACTORY_ACCOUNT_FILE"),
    ...(proxy && {
      proxy: {
        ...(internet && { internet }),
        hosts,
        idFile: path("FACTORY_PROXY_ID_FILE"),
        ...(portFile && { portFile }),
        settingsFile: path("FACTORY_PROXY_SETTINGS"),
        ...(env.FACTORY_PROJECT_FILE && { projectFile: path("FACTORY_PROJECT_FILE") }),
      },
    }),
  };
}

type Hosts = HostSettings | { live: HostSettings["live"]; projects: ReadonlyMap<ProjectId, HostSettings> };

const record = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** Project files can choose profiles and destinations, never a program, key or socket. */
export function parseHosts(env: NodeJS.ProcessEnv, { projectIds }: RunnerShellConfig): Hosts {
  const raw = env.FACTORY_PROJECT_HOSTS;
  if (env.FACTORY_PROJECT_FILE && (raw !== undefined || projectIds.length !== 1))
    throw new Error("FACTORY_PROJECT_FILE is for one project.");
  if (raw === undefined) {
    if (projectIds.length > 1 && allowedHosts(env.FACTORY_ALLOWED_HOSTS ?? "").length > 0)
      throw new Error("FACTORY_ALLOWED_HOSTS is for one project. Give each project its hosts in FACTORY_PROJECT_HOSTS");
    if (projectIds.length !== 1 && env.FACTORY_INTERNET !== undefined)
      throw new Error("FACTORY_INTERNET is for one project. Use FACTORY_PROJECT_HOSTS.");
    if (projectIds.length !== 1 && env.FACTORY_ENVIRONMENT !== undefined)
      throw new Error("FACTORY_ENVIRONMENT is for one project. Use FACTORY_PROJECT_HOSTS.");
    return parseHostSettings(env);
  }
  const invalid = new Error("Invalid FACTORY_PROJECT_HOSTS");
  const shared = [
    "FACTORY_ENVIRONMENT",
    "FACTORY_PROFILES",
    "FACTORY_INTERNET",
    "FACTORY_ALLOWED_HOSTS",
    // One switch for all would give some projects other tools than their release names.
    "FACTORY_HELPERS",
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
    if (
      !formats.uuid(id) ||
      !record(entry) ||
      Object.keys(entry).some((k) => !["profiles", "allowedHosts", "environment"].includes(k))
    )
      throw invalid;
    const { profiles, allowedHosts } = entry;
    if (
      !record(profiles) ||
      !Array.isArray(allowedHosts) ||
      !allowedHosts.every((host: unknown) => typeof host === "string" && isHostName(host))
    )
      throw invalid;
    projects.set(
      id,
      parseHostSettings({
        ...env,
        ...(entry.environment !== undefined && { FACTORY_ENVIRONMENT: JSON.stringify(entry.environment) }),
        FACTORY_PROFILES: JSON.stringify(profiles),
        FACTORY_ALLOWED_HOSTS: allowedHosts.join(","),
      }),
    );
  }
  const first = projects.values().next().value;
  if (!first) throw invalid;
  return { live: first.live, projects };
}

const HOST_ID = /^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$/;

/** Parses and validates host-runner config. Refuses any variable that isn't on the allowlist, by name only. */
export function parseRunnerConfig(env: Readonly<Record<string, string | undefined>>): RunnerShellConfig {
  const unexpected = Object.keys(env).filter((name) => !ALLOWED_ENV.has(name));
  if (unexpected.length > 0) {
    throw new Error(`runner must not receive ${unexpected.sort().join(", ")}; start it with a clean environment`);
  }

  const namespaceMode = assertNamespaceMode(env.FACTORY_NAMESPACE_MODE?.trim() || NAMESPACE_MODE_PER_PROJECT);
  const hostId = env.FACTORY_HOST_ID?.trim() ?? "";
  if (!HOST_ID.test(hostId) || hostId.includes("..")) {
    throw new Error("FACTORY_HOST_ID must be a valid host identifier");
  }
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
  return { hostId, temporalAddress, namespaceMode, projectIds, held: env.FACTORY_HAND_BACK_TRIAL === "1" };
}

const isActivity = (name: string): name is ActivityName => Object.hasOwn(declared, name);
/** Everything a workflow can call on a host's queue. The start is refused while one of them has no answer. */
const calls = Object.keys(declared)
  .filter(isActivity)
  .filter((name) => declared[name].execution === "host");

/** One unversioned host worker per recovered project on `run.<hostId>`, with no workflows. */
async function hostRegistrations(
  config: RunnerShellConfig,
  settings: Hosts,
  report: (line: string) => void,
  checks: CheckReports,
  lifetime: AsyncDisposableStack,
  dependencies: RunnerDependencies,
) {
  // The hosts of one runner share its trace address, scanner, key and account file.
  const [shared] = "projects" in settings ? settings.projects.values() : [settings];
  if (!shared) throw new Error("Missing project host settings");
  const tracing = runnerTracing(shared, lifetime);
  const own = await loadOwnProviders<OwnRuntime>(shared.ownRoot, report);
  const programs = await findModels({ env: process.env, signal: AbortSignal.timeout(120_000), report, providers: own });
  const ownProviders = own.flatMap((connector) => {
    const found = programs.find(({ id }) => id === connector.id);
    return found ? [{ connector, program: found.program }] : [];
  });
  return recoverHosts(
    config,
    settings,
    report,
    (host, id) =>
      openSessionHost(
        host,
        id,
        config.hostId,
        report,
        checks,
        lifetime,
        tracing,
        dependencies.session,
        ownProviders,
        config.held,
      ),
    undefined,
    dependencies.wait,
  );
}

export async function recoverHosts<T>(
  config: RunnerShellConfig,
  settings: Hosts,
  report: (line: string) => void,
  recoverHost: (host: HostSettings, id: ProjectId) => Promise<T>,
  api?: Parameters<typeof runnerStopped>[3],
  wait?: Parameters<typeof runnerStopped>[4],
) {
  const registrations = [];
  let failure: string | undefined;
  const recover = "Check access to the project's host folder and Docker, then stop the factory and start it again.";
  for (const projectId of config.projectIds) {
    try {
      const host = "projects" in settings ? settings.projects.get(projectId) : settings;
      if (!host) throw new Error("Missing project host settings");
      const activities = await recoverHost(host, projectId);
      registrations.push({
        role: "host",
        projectId,
        hostId: config.hostId,
        activities,
        calls,
      } as const);
    } catch (error) {
      if (error instanceof ProgramCheckFailed) {
        if (!("projects" in settings))
          throw await runnerStopped(settings.live, config.projectIds, error.message, api, wait);
        failure ??= error.message;
        report(`Runner skipped project ${projectId}. ${error.message}`);
        continue;
      }
      if (!(error instanceof Error && "type" in error && error.type === "host_recovery_failed")) throw error;
      failure = `No project host could recover. ${recover}`;
      report(`Runner skipped project ${projectId} because its host could not recover. ${recover}`);
    }
  }
  if (!registrations.length) throw await runnerStopped(settings.live, config.projectIds, failure ?? recover, api, wait);
  return registrations;
}

export interface RunnerDependencies {
  workers?: typeof runWorkers;
  session?: Parameters<typeof openSessionHost>[7];
  wait?: Parameters<typeof runnerStopped>[4];
}

/** Only connected workers may advertise their checks. A failed start must clear even projects it never opened. */
export async function runRunner(
  config: RunnerShellConfig,
  settings: Hosts,
  report: (line: string) => void,
  ready: (line: string) => void,
  dependencies: RunnerDependencies = {},
) {
  await using lifetime = new AsyncDisposableStack();
  const checks = await checkReports(settings.live, config.projectIds, report);
  const { stop: withdraw, connected } = reporting(checks);
  const hosts: (() => Promise<void>)[] = [];
  let recorded: Promise<unknown> | undefined;
  const stop = () => {
    void withdraw();
    recorded ??= Promise.allSettled(hosts.map((notify) => notify()));
  };
  try {
    const registrations = await hostRegistrations(config, settings, report, checks, lifetime, {
      ...dependencies,
      session: { ...dependencies.session, onStop: (notify) => hosts.push(notify) },
    });
    const served = registrations.map(({ projectId }) => projectId);
    // The SDK starts draining on the signal. Withdraw now, even while open work is finishing.
    process.once("SIGINT", stop);
    process.once("SIGTERM", stop);
    await (dependencies.workers ?? runWorkers)(
      config.temporalAddress,
      { namespaceMode: config.namespaceMode, registrations, held: config.held ?? false },
      () => {
        connected(served, () => ready(`Runner ready for ${served.join(", ")} on host ${config.hostId}`));
      },
    );
  } finally {
    process.off("SIGINT", stop);
    process.off("SIGTERM", stop);
    await Promise.all([withdraw(), recorded]);
  }
}

// Withdrawal is final even if the worker connection finishes while workers drain.
export function reporting(checks: CheckReports) {
  let stopping: Promise<unknown> | undefined;
  return {
    stop: () => (stopping ??= Promise.all(Array.from(checks.values(), (check) => check.stop()))),
    connected(served: readonly ProjectId[], ready: () => void) {
      if (stopping) return;
      ready();
      for (const id of served) checks.get(id)?.connect();
    },
  };
}

export async function startRunner(
  env: NodeJS.ProcessEnv,
  output: { report(line: string): void; ready(line: string): void; exit(code: number): void },
  dependencies?: RunnerDependencies,
) {
  try {
    const config = parseRunnerConfig(env);
    const settings = parseHosts(env, config);
    await runRunner(config, settings, output.report, output.ready, dependencies);
  } catch (error) {
    output.report(`Runner stopped: ${error instanceof Error ? error.message : String(error)}`);
    output.exit(error instanceof NoAgent ? 75 : 1);
  }
}
