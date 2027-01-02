// `pnpm factory:up` starts the whole factory on this machine and stops it on Ctrl-C.
// `pnpm factory:secrets` makes the private folder for its passwords and keys.

import { execFile, spawnSync } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";
import {
  chmodSync,
  closeSync,
  constants,
  existsSync,
  linkSync,
  lstatSync,
  mkdirSync,
  openSync,
  readdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  writeFileSync,
  writeSync,
} from "node:fs";
import { readFile } from "node:fs/promises";
import { createServer } from "node:net";
import { homedir } from "node:os";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { setTimeout as pause } from "node:timers/promises";
import { loadCodeHosts } from "../../apps/api/src/bindings/code-hosts.ts";
import { loginCommandFailed, loginErrorMessages } from "../../apps/api/src/bindings/logins.ts";
import { readVersion, replaceVersion, transition } from "../../apps/api/src/bindings/new-version.ts";
import type { ProjectAdditions } from "../../apps/api/src/bindings/project-requests.ts";
import { trackers } from "../../apps/api/src/bindings/trackers.ts";
import { deviceLogins } from "../../packages/connectors/client-auth-file/src/index.ts";
import { fileSecretStore } from "../../packages/connectors/secrets-file/src/index.ts";
import { uuid } from "../../packages/contracts/src/formats.ts";
import { type ProjectId, validateProjectId } from "../../packages/contracts/src/index.ts";
import { whyOwnWorkTypeCannotRun } from "../../packages/features/intake/src/api/index.ts";
import { machineDefaults, parseWorkerProfiles } from "../../packages/features/projects/src/api/index.ts";
import { type ProjectEnvironment, projectEnvironment } from "../../packages/features/projects/src/environment.ts";
import { namesNoModel, readProfiles, type WorkerProfiles } from "../../packages/features/projects/src/profiles.ts";
import { mapping, readProjectYaml } from "../../packages/features/projects/src/project-yaml.ts";
import {
  criticalPathsOf,
  helpersOf,
  internetOf,
  isAllowedHost,
  passthroughOf,
  reviewApprovalOf,
} from "../../packages/features/projects/src/switches.ts";
import { hostClean } from "../../packages/features/session/src/activities/host/cleanup.ts";
import { startLimitMs } from "../../packages/features/session/src/activities/host/start-limit.ts";
import { installed } from "../../packages/platform/host-program/src/find.ts";
import { loadOwnWorkTypes } from "../../packages/platform/own/src/index.ts";
import { loadPacks } from "../../packages/platform/packs/src/index.ts";
import { additionEffects } from "./addition-effects.ts";
import { additions } from "./additions.ts";
import {
  type Board,
  boardLogin,
  boardProgram,
  boardStatus,
  findBoard,
  installBoard,
  installNewestBoard,
} from "./board.ts";
import { hasReleaseManifest, readBuild, sameBuild } from "./build.ts";
import { writeClientFile } from "./client.ts";
import {
  ask,
  askResult,
  type CommandResult,
  type Env,
  forDocker,
  forProgram,
  forStack,
  PLAIN,
  pick,
} from "./command.ts";
import { connectorCommand, machineConnectors } from "./connectors.ts";
import { machineProxy } from "./gate.ts";
import { imageProgram, sandboxImage } from "./images.ts";
import { compatible, directory, inventory, launch } from "./launch.ts";
import {
  acceptPause,
  cancelResume,
  readAdditionHold,
  requireClear,
  restartRequested,
  selected,
  watchIncident,
  watchPath,
} from "./maintenance.ts";
import { refreshModels, withMachineModels } from "./models.ts";
import { ownCommand } from "./own.ts";
import { checkConflicts, type Draft, ProjectConflict, readProjects } from "./projects.ts";
import { installation, lastProjects, localReport, type recoveryReport, verifiedStorage } from "./recovery.ts";
import { restarts } from "./restarts.ts";
import { askLine, firstProject, hasProject, startTickets } from "./setup.ts";
import { DEFAULT_STOP_WITHIN_MS, type Program, type Projects, type SupervisorSystem, supervise } from "./supervisor.ts";
import { type Ended, startUpdate, updateCommand } from "./update.ts";

const REPOSITORY = realpathSync(join(import.meta.dirname, "../.."));
const LOOPBACK = "127.0.0.1";
const SELF = "factory:up";
const TRACKER_STOP_WITHIN_MS = 150_000;

export class Refused extends Error {}

/**
 * The factory's four ports and the names that go with them. `FACTORY_PORT` is the first of the ports, for a machine
 * where another program has one. Two factories side by side also need names of their own: a runner removes the
 * containers that its machine's name left behind.
 */
export function addresses(env: NodeJS.ProcessEnv) {
  // Not 8080: the local stack has its Temporal page there.
  const { FACTORY_PORT: first = "8090" } = env;
  const api = /^\d{4,5}$/.test(first) ? Number(first) : 0;
  if (api < 1024 || api > 65532) throw new Error("FACTORY_PORT must be a port from 1024 to 65532");
  const own = api === 8090 ? "" : `-${api}`;
  return {
    api,
    /** The factory's tools for agents. */
    tools: api + 1,
    /** The answers for the runner. */
    runner: api + 2,
    /** The board in the browser. */
    board: api + 3,
    /** Scheduling and the runner must name this machine alike, or a run waits for a host that never answers. */
    host: `local${own}`,
    proxy: `factory-proxy${own}`,
  };
}
/**
 * A test run on this machine may connect to every port from 49152 up, for the test's own servers. This is the first of
 * the factory's ports that it would reach. A port that isn't fixed may be any.
 */
const openPort = (port: number | undefined): Env => (port === undefined ? {} : { FACTORY_OPEN_PORT: String(port) });
const factoryPorts = ({ api, tools, runner, board }: ReturnType<typeof addresses>, { published = [] }: Stack) => [
  api,
  tools,
  runner,
  board,
  ...published,
];
const testPortOf = (ports: readonly number[]) => ports.find((port) => !(port > 0 && port < 49152));
const INSTANCE_ID = "local";
/** The login for setup lives 30 days. The last day is left for what is under way. */
const SETUP_LOGIN_MS = 29 * 24 * 60 * 60_000;
/** CI pulls it by this name before the tests start. */
export const PROXY_IMAGE =
  "node:26-trixie-slim@sha256:a74d637856659a6f5bb7e8e815a0c9c0be1901711ae0d0279c1e8a53e8d0c27e";

/** Where the factory keeps what must outlive a start. Everything is under one folder outside the repository. */
export interface Places {
  readonly home: string;
  readonly secrets: string;
  readonly logins: string;
  readonly proxy: string;
  /** What the runner reads: its key for the API and the provider account addresses. */
  readonly runner: string;
  /** Clones, journals and the file store of every project. */
  readonly data: string;
  /** The programs of the present start. */
  readonly running: string;
}
/** What the local stack's own configuration says, so a change in its `.env` counts here too. */
export interface Stack {
  readonly database: string;
  readonly postgresPort: number;
  readonly temporalPort: number;
  readonly tracesPort?: number;
  /** The ports that Compose publishes on this computer, as set and as a running stack has them. 0: not fixed. */
  readonly published?: readonly number[];
  readonly passwords: Readonly<Record<string, string>>;
}

export class InvalidFactoryHome extends Refused {}

export function places(folder?: string, env = process.env): Places {
  const path = folder ?? env.FACTORY_HOME ?? join(realpathSync(env.HOME ?? homedir()), ".factory");
  if (!isAbsolute(path)) throw new InvalidFactoryHome("FACTORY_HOME must be an absolute path.");
  const home = resolve(path);
  const at = (name: string) => join(home, name);
  return {
    home,
    secrets: at("secrets"),
    logins: at("logins"),
    proxy: at("proxy"),
    runner: at("runner"),
    data: at("data"),
    running: at("running.json"),
  };
}
const projectFile = ({ home }: Places) => join(home, "project.yaml");
const requestFolder = ({ home }: Places) => join(home, "project-requests");
const accountFile = ({ runner }: Places) => join(runner, "account");
const apiSecrets = ({ home }: Places) => join(home, "api-secrets");
const ownEnv = ({ home, secrets }: Places) => ({
  FACTORY_OWN_ROOT: join(home, "own"),
  FACTORY_OWN_SECRETS_ROOT: join(secrets, "own"),
});
const proxyIdFile = ({ home }: Places) => join(home, "proxy.id");

/** What the project file says to the programs. Setup reads all of it and checks it. */
export interface Project {
  readonly file: string;
  readonly projectId: string;
  readonly profileId: string;
  readonly profiles: WorkerProfiles;
  /** The profiles come from the models of this machine, not from the file. */
  readonly fromModels?: boolean;
  readonly allowedHosts?: readonly string[];
  readonly trackerStatus?: { readonly connectorInstanceId: string; readonly teamIds: readonly string[] };
  /** Whether the owner confirms a merge with a code from their authenticator, or with a plain yes. */
  readonly approvalCode: boolean;
  /** Paths whose change is critical, besides what the factory's own rules find. */
  readonly criticalPaths: readonly string[];
  /** Whether a program with its own login may approve what leaves the owner nothing to decide. */
  readonly passthrough: boolean;
  readonly reviewApproval: boolean;
  /** Whether the agent that writes a change may split it among helpers. */
  readonly helpers: boolean;
  readonly environment?: ProjectEnvironment;
}
/** What a project needs on this machine. */
export interface Machine {
  readonly project: Project;
  /** Names the code that runs. */
  readonly build: string;
  readonly commit?: string;
  readonly checkout?: string;
  /** Local prerequisite settings for setup and the API. */
  readonly apiEnv: Env;
  readonly dockerSocket: string;
  readonly image: string;
  readonly scanner: string;
  /** The system that the factory runs on. Only on a Mac can agents work outside a container. */
  readonly platform?: NodeJS.Platform;
}

export function databaseEnv({ secrets }: Places, stack: Stack) {
  return {
    PGHOST: LOOPBACK,
    PGPORT: String(stack.postgresPort),
    PGDATABASE: stack.database,
    FACTORY_SECRETS_ROOT: secrets,
  };
}

interface Start {
  readonly stackRuns: boolean;
  readonly token: string;
  readonly boardToken: string;
  readonly board?: Board;
}

type Computer = Omit<Machine, "project">;

/**
 * The single project rehearsal uses the same programs as a normal start. `token` is a login of the owner. Only setup
 * and the inventory get it. `boardToken` is another one, for the board alone.
 */
export function plan(at: Places, stack: Stack, machine: Machine, env: NodeJS.ProcessEnv, start: Start): Program[] {
  const p = programs(at, stack, machine, env, start, [machine.project]);
  const { project } = machine;
  return [
    ...p.stack,
    p.migration,
    p.setup(project),
    p.api([project]),
    ...p.board(project),
    p.proxy,
    p.worker(project),
    ...p.machineProxy(project),
    p.runner(project),
  ];
}

const needs = ({ profiles }: Project, id: string) => Object.values(profiles).some(({ provider }) => provider === id);

export function programs(
  at: Places,
  stack: Stack,
  machine: Computer,
  env: NodeJS.ProcessEnv,
  { stackRuns, token, boardToken, board = findBoard(at.home, env) }: Start,
  projects: readonly Project[],
) {
  const { logins, proxy, runner, data } = at;
  // The host serializes proxy settings updates within one process. Give each additional runner its own file.
  const settings = (id: string) => (id === projects[0]?.projectId ? "settings.json" : `${id}.json`);
  const portFile = (id: string) => join(runner, `proxy-${id}.port`);
  const cwd = REPOSITORY;
  const plain = forProgram(env);
  const node = process.execPath;
  const database = databaseEnv(at, stack);
  const script = join(REPOSITORY, "deploy/local/stack.sh");
  const mount = (from: string, to: string) => ["--mount", `type=bind,src=${from},dst=${to},readonly`];
  const claudeProgram = machine.apiEnv.FACTORY_CLAUDE_PROGRAM;
  const claudeForSetup = (project: Project) => {
    const program = needs(project, "claude") && (claudeProgram ?? installed(env, "claude"));
    return program ? { FACTORY_CLAUDE_PROGRAM: program } : {};
  };
  // If a program has gone from PATH, let setup check beside Claude and keep an open ticket's pins.
  const paths = (id: "codex" | "agy", needed: boolean) => {
    const name = `FACTORY_${id.toUpperCase()}_PROGRAM`;
    const path = needed
      ? env[name]?.trim() || installed(env, id) || (claudeProgram && join(dirname(claudeProgram), id))
      : env[name];
    return path ? { [name]: path } : {};
  };
  // The API and the worker must judge a program's approval by the same settings.
  const mode = ({ approvalCode, passthrough, projectId, criticalPaths }: Project) => ({
    FACTORY_APPROVAL_CODE: String(approvalCode),
    FACTORY_PASSTHROUGH: passthrough ? projectId : "false",
    FACTORY_CRITICAL_PATHS: JSON.stringify(criticalPaths),
  });
  const own = addresses(env);
  const highPort = testPortOf(factoryPorts(own, stack));
  /** Otherwise the runner has no way to this computer, and the owner's switch is refused with that reason. */
  const canLeaveSandbox = ({ environment }: Project) =>
    environment?.run === "machine" || ((machine.platform ?? process.platform) === "darwin" && highPort === undefined);
  const temporal = (projects: readonly Project[]) => ({
    TEMPORAL_ADDRESS: `${LOOPBACK}:${stack.temporalPort}`,
    FACTORY_PROJECTS: projects.map((p) => p.projectId).join(","),
  });
  // Setup records these, and every other program must be started with the same ones.
  const same = {
    FACTORY_INSTANCE_ID: INSTANCE_ID,
    FACTORY_HOST_ID: own.host,
    FACTORY_WORKFLOW_BUILD: machine.build,
    FACTORY_SANDBOX_IMAGE: machine.image,
    FACTORY_DATA_ROOT: data,
  };
  // A stack that ran before the factory is not touched: even an interrupted start of it would take it down.
  const ownStack: Program[] = stackRuns
    ? []
    : [
        {
          name: "local stack",
          command: [script, "up"],
          undo: [script, "down"],
          cwd,
          env: forStack(env),
          withinMs: 600_000,
        },
      ];
  const setup = (project: Project, automatic = false): Program => ({
    name: "project setup",
    command: [node, "apps/api/src/main.ts", "project", "setup", project.file, ...(automatic ? ["--automatic"] : [])],
    cwd,
    env: {
      ...plain,
      ...database,
      ...temporal([project]),
      ...same,
      ...paths("codex", needs(project, "codex")),
      // An owner without Antigravity never hears of it, even with a variable left over.
      ...(needs(project, "agy") && paths("agy", true)),
      ...(project.fromModels && { FACTORY_MODELS: JSON.stringify(project.profiles) }),
      FACTORY_ACCOUNT_FILE: accountFile(at),
      ...machine.apiEnv,
      ...claudeForSetup(project),
      ...ownEnv(at),
      FACTORY_LOGIN_ROOT: logins,
      FACTORY_TOKEN: token,
    },
    // The first time it copies the repository.
    withinMs: 900_000,
  });
  return {
    stack: ownStack,
    hostId: own.host,
    temporal,
    inventory: {
      name: "project inventory",
      command: [node, "apps/api/src/main.ts", "project", "inventory"],
      cwd,
      env: {
        ...plain,
        ...database,
        FACTORY_OWN_ROOT: ownEnv(at).FACTORY_OWN_ROOT,
        FACTORY_LOGIN_ROOT: logins,
        FACTORY_TOKEN: token,
      },
    } satisfies Program,
    control: (project: LocalProject, file: string, bootId: string): Program => ({
      name: "project control",
      command: [node, "apps/api/src/main.ts", "project", "control", file],
      cwd,
      env: {
        ...plain,
        ...database,
        FACTORY_LOGIN_ROOT: logins,
        FACTORY_TOKEN: token,
        FACTORY_PROJECTS: project.projectId,
        FACTORY_BOOT_ID: bootId,
        FACTORY_PROJECT_FILE: project.file,
        FACTORY_OWN_ROOT: ownEnv(at).FACTORY_OWN_ROOT,
        ...openPort(highPort),
      },
    }),
    abandon: (projectId: string): Program => ({
      name: "project abandon",
      command: [node, "apps/api/src/main.ts", "project", "abandon", projectId],
      cwd,
      env: {
        ...plain,
        ...database,
        FACTORY_INSTANCE_ID: INSTANCE_ID,
        FACTORY_LOGIN_ROOT: logins,
        FACTORY_TOKEN: token,
      },
    }),
    migration: {
      name: "database migration",
      command: [node, "apps/migrate/src/main.ts"],
      cwd,
      env: { ...plain, ...database },
    } satisfies Program,
    setup,
    /** Looks up what a request names and writes a draft beside it, with the first project as its model. */
    find: (first: Project, request: string, projectId: string): Program => ({
      ...setup(first),
      name: "project find",
      command: [node, "apps/api/src/main.ts", "project", "find", request, first.file, projectId],
      withinMs: 300_000,
    }),
    edit: (project: Project, request: string, taken: readonly string[]): Program => {
      const job = setup(project);
      return {
        ...job,
        name: "project edit",
        command: [node, "apps/api/src/main.ts", "project", "edit", request, ...taken],
        env: { ...job.env, ...paths("agy", false) },
        withinMs: 300_000,
      };
    },
    api: (projects: readonly Project[], recoveryOnly = false): Program => {
      const permissions = projects.flatMap(({ projectId, trackerStatus }) =>
        trackerStatus && !recoveryOnly ? [{ projectId, ...trackerStatus }] : [],
      );
      return {
        name: "API",
        // Allow the active tracker call and its read-back to finish, including their quota checks.
        ...(permissions.length && { stopWithinMs: TRACKER_STOP_WITHIN_MS }),
        command: [node, "apps/api/src/main.ts"],
        cwd,
        env: {
          ...plain,
          ...(machine.commit && { FACTORY_RUNNING_COMMIT: machine.commit }),
          ...(machine.checkout && {
            FACTORY_CHECKOUT: machine.checkout,
            ...pick(env, ["GH_CONFIG_DIR", "XDG_CONFIG_HOME", "SSH_AUTH_SOCK"]),
          }),
          FACTORY_API_HOST: LOOPBACK,
          FACTORY_API_PORT: String(own.api),
          ...(projects[0] && mode(projects.find((p) => p.passthrough) ?? projects[0])),
          FACTORY_DATA_ROOT: data,
          FACTORY_LOGIN_ROOT: logins,
          FACTORY_PROJECT_REQUESTS: requestFolder(at),
          ...ownEnv(at),
          ...openPort(highPort),
          ...database,
          FACTORY_SECRETS_ROOT: apiSecrets(at),
          // Enrollment replaces this file while the API is running.
          FACTORY_STEPUP_FILE: approvalCodeFile(at),
          FACTORY_INSTANCE_ID: INSTANCE_ID,
          ...(projects.length && { FACTORY_PROJECTS: temporal(projects).FACTORY_PROJECTS }),
          ...(projects.length &&
            !recoveryOnly && {
              FACTORY_MCP_PORT: String(own.tools),
              FACTORY_RUNNER_PORT: String(own.runner),
              // An empty list switches off outstanding updates. Recovery omits the setting.
              FACTORY_TRACKER_STATUS: JSON.stringify(permissions),
            }),
          FACTORY_SCANNER: machine.scanner,
          FACTORY_ACCOUNT_FILE: accountFile(at),
          ...paths("codex", false),
          ...paths("agy", false),
          ...machine.apiEnv,
        },
        ready: /^Listening on /,
      };
    },
    board: ({ projectId }: Project) =>
      boardProgram(
        board,
        {
          ...plain,
          ...forBoard(at, own),
          FACTORY_API_URL: `http://${LOOPBACK}:${own.api}`,
          FACTORY_PROJECT: projectId,
          FACTORY_TOKEN: boardToken,
        },
        own.board,
      ),
    proxy: {
      name: "proxy",
      // The charter of the proxy gives these switches. It publishes no port: only containers reach it.
      command: [
        ...[
          "docker",
          "run",
          "--rm",
          "--name",
          own.proxy,
          "--cidfile",
          proxyIdFile(at),
          "--user",
          "10002:10002",
          "--read-only",
          "--cap-drop",
          "ALL",
        ],
        ...["--security-opt", "no-new-privileges", "--sysctl", "net.ipv4.ip_forward=0"],
        ...["--memory", "256m", "--pids-limit", "64"],
        ...mount(join(REPOSITORY, "apps/proxy"), "/app"),
        ...mount(proxy, "/settings"),
        ...["--env", "FACTORY_PROXY_SETTINGS=/settings", PROXY_IMAGE, "node", "/app/src/main.ts"],
      ] as [string, ...string[]],
      cwd,
      env: forDocker(env),
      ready: /"ready":true/,
      withinMs: 300_000,
    } satisfies Program,
    /**
     * Each project has its own, so it starts and ends with the project's worker and runner. On a Mac every project has
     * one, because its owner can move it out of the sandbox while it runs.
     */
    machineProxy: (project: Project): Program[] => {
      if (project.environment?.run === "machine" && highPort !== undefined)
        throw new Refused(
          `A project that runs on this machine needs the factory's ports below 49152, not ${highPort}.`,
        );
      return canLeaveSandbox(project) ? [machineProxy(cwd, proxy, plain, portFile(project.projectId))] : [];
    },
    worker: (project: Project): Program => ({
      name: "worker",
      command: [node, "apps/worker/src/main.ts"],
      cwd,
      env: {
        ...plain,
        ...database,
        ...temporal([project]),
        ...same,
        ...mode(project),
        FACTORY_REVIEW_APPROVAL: project.reviewApproval ? project.projectId : "false",
        ...(project.environment && { FACTORY_ENVIRONMENT: "on" }),
        ...(project.helpers && { FACTORY_HELPERS: "on" }),
        FACTORY_RUNNER_URL: `http://${LOOPBACK}:${own.runner}`,
        ...ownEnv(at),
        FACTORY_ACCOUNT_FILE: accountFile(at),
        FACTORY_SCANNER: machine.scanner,
      },
      ready: /^Worker ready /,
      // It first bundles the workflows.
      withinMs: 180_000,
    }),
    runner: (project: Project): Program => ({
      name: "runner",
      onExit: () => {
        const file = join(proxy, settings(project.projectId));
        try {
          clearProxy(file);
        } catch {
          // Without its file a run has no grants either. Only if that fails too, everything has to stop.
          rmSync(file, { force: true });
        }
      },
      command: [node, "apps/runner/src/main.ts"],
      cwd,
      env: {
        ...plain,
        ...temporal([project]),
        FACTORY_HOST_ID: own.host,
        ...(env.FACTORY_TELEMETRY === "true" &&
          stack.tracesPort && {
            FACTORY_WORKFLOW_BUILD: machine.build,
            FACTORY_OTLP_TRACES_URL: `http://${LOOPBACK}:${stack.tracesPort}/v1/traces`,
          }),
        ...runnerProfiles(project, env, project.file === projectFile(at)),
        FACTORY_PROJECT_FILE: project.file,
        ...(needs(project, "codex") && paths("codex", true)),
        ...(needs(project, "agy") && paths("agy", true)),
        FACTORY_ACCOUNT_FILE: accountFile(at),
        FACTORY_DATA_ROOT: data,
        FACTORY_DOCKER_SOCKET: machine.dockerSocket,
        FACTORY_MCP_URL: `http://${LOOPBACK}:${own.tools}/mcp/v1`,
        FACTORY_OWN_ROOT: join(at.home, "own"),
        FACTORY_PROXY_ID_FILE: proxyIdFile(at),
        // Commands on this machine must not read anything of the factory, wherever its folder lies.
        ...(canLeaveSandbox(project) && {
          FACTORY_HOME: at.home,
          FACTORY_PROXY_PORT_FILE: portFile(project.projectId),
        }),
        FACTORY_PROXY_SETTINGS: join(proxy, settings(project.projectId)),
        FACTORY_RUNNER_KEY_FILE: join(runner, "key"),
        FACTORY_RUNNER_URL: `http://${LOOPBACK}:${own.runner}`,
        FACTORY_SANDBOX_IMAGE: machine.image,
        FACTORY_SCANNER: machine.scanner,
      },
      ready: /^Runner ready /,
      // While a ticket is open and Claude can't be used, the owner can still see, decide and cancel.
      maySitOut: true,
      withinMs: startLimitMs(Object.keys(project.profiles).length),
    }),
  };
}

export type Programs = ReturnType<typeof programs>;

function runnerProfiles({ profiles, helpers, environment }: Project, env: NodeJS.ProcessEnv, legacy: boolean): Env {
  const fallback = legacy ? env.FACTORY_ALLOWED_HOSTS?.split(",").flatMap((host) => host.trim() || []) : undefined;
  return {
    FACTORY_PROFILES: JSON.stringify(profiles),
    ...(environment && { FACTORY_ENVIRONMENT: JSON.stringify(environment) }),
    ...(helpers && { FACTORY_HELPERS: "on" }),
    ...(fallback?.every(isAllowedHost) && { FACTORY_ALLOWED_HOSTS: fallback.join(",") }),
  };
}

const forBoard = ({ home }: Places, own: ReturnType<typeof addresses>): Env => ({
  FACTORY_BOARD_PORT: String(own.board),
  FACTORY_BOARD_ROOT: join(home, "board"),
});

/** Why this isn't a private folder of this user, or undefined. */
export function folderProblem(path: string): string | undefined {
  const info = lstatSync(path, { throwIfNoEntry: false });
  if (!info)
    return `there is no folder ${path}. If it was there before, check its disk. For an empty one, run: pnpm factory:secrets`;
  if (!info.isDirectory() || realpathSync(path) !== path) return `${path} must be a real folder, not a link or a file`;
  if (info.uid !== process.getuid?.()) return `${path} belongs to another user`;
  if ((info.mode & 0o7777) !== 0o700) return `other users can open ${path}. Run: chmod 700 '${path}'`;
  return undefined;
}

const listed = (problem: string | undefined) => (problem === undefined ? [] : [problem]);

/**
 * Everything in this folder that is open to others, each with the command that closes it. No store reads a name that
 * starts with a dot: a Mac leaves such files of its own.
 */
function openEntries(folder: string): string[] {
  const found = listed(folderProblem(folder));
  const info = lstatSync(folder, { throwIfNoEntry: false });
  if (!info?.isDirectory() || info.uid !== process.getuid?.() || (info.mode & 0o500) !== 0o500) return found;
  const inside = readdirSync(folder).flatMap((name) => {
    const path = join(folder, name);
    const info = name.startsWith(".") ? undefined : lstatSync(path, { throwIfNoEntry: false });
    if (!info) return [];
    return info.isDirectory() ? openEntries(path) : listed(fileProblem(path, info));
  });
  return [...found, ...inside];
}
/** Why this isn't a private file of this user, or undefined. */
export function fileProblem(path: string, info = lstatSync(path)): string | undefined {
  if (!info.isFile() || info.uid !== process.getuid?.()) return `${path} must be a file of yours, not a link`;
  return (info.mode & 0o7777) === 0o600 ? undefined : `Only you may read ${path}. Run: chmod 600 '${path}'`;
}

/** Said as long as there is no project. */
const projectStep = (at: Places) =>
  hasReleaseManifest()
    ? `There is no project file ${projectFile(at)}. Run factory up to set up a project.`
    : `There is no project file ${projectFile(at)} yet. pnpm factory:up finds what goes into it and writes it. ` +
      "deploy/local/project.example.yaml shows how to write one yourself.";

/** Asked for as long as the project file wants a code and there is none. */
const approvalCodeFile = ({ secrets }: Places) => join(secrets, "stepup/owner");
const enrolment = ({ logins, secrets }: Places) =>
  "Set up your approval code. Run this in your own terminal, from the repository's folder. Its output is secret: " +
  `don't let an agent run it or read it.\n     FACTORY_LOGIN_ROOT='${logins}' FACTORY_SECRETS_ROOT='${secrets}' node apps/api/src/main.ts stepup enroll`;

/** Reads the lines of the project file that the other programs need. Setup is the one that checks the file. */
export function readProject(at: Places): Project | string[] {
  const file = projectFile(at);
  const text = readFileSync(file, "utf8");
  // A value of the example that nobody replaced would be refused only after the whole stack had started.
  const left = text
    .split("\n")
    .flatMap((line, index) => (/<[^>]+>/.test(line.replace(/(^|\s)#.*$/, "")) ? [index + 1] : []));
  if (left.length > 0) return [`${file} still has the example's values in angle brackets, in line ${left.join(", ")}.`];
  // A line that is read in another way than setup reads it would protect nothing, and nobody would notice.
  const yaml = readProjectYaml(text);
  if (!yaml.ok) return [`${file} can't be read: see line ${yaml.error.line}.`];
  const input: unknown = yaml.value.doc.toJS();
  const code = mapping(input) ? input.approvalCode : undefined;
  if (
    code !== undefined &&
    (typeof code !== "boolean" || !/^approvalCode:[ \t]+(true|false)[ \t]*(?:#.*)?$/m.test(text))
  )
    return [`${file} must say approvalCode: true or approvalCode: false. With false a plain yes approves a merge.`];
  const criticalPaths = criticalPathsOf(input);
  if (!criticalPaths) return [`${file} must give criticalPaths as a list, like this: criticalPaths: ["infra/**"]`];
  const passthrough = passthroughOf(input);
  if (passthrough === undefined) return [`${file} must say passthrough: true or passthrough: false.`];
  const reviewApproval = reviewApprovalOf(input);
  if (reviewApproval === undefined) return [`${file} must say reviewApproval: true or reviewApproval: false.`];
  if (reviewApproval && code !== false)
    return [`${file} says reviewApproval: true, but only you can approve unless you set approvalCode: false.`];
  const helpers = helpersOf(input);
  if (helpers === undefined) return [`${file} must say helpers: true or helpers: false.`];
  if (passthrough && code !== false)
    return [`${file} says passthrough: true, but only you can approve unless you set approvalCode: false.`];
  if (
    !mapping(input) ||
    typeof input.projectId !== "string" ||
    !input.projectId ||
    (!namesNoModel(input) && (!input.profileId || !input.model || !input.effort))
  )
    return [`${file} needs the lines projectId, profileId, model and effort, each with its value.`];
  if (!internetOf(input)) return [`${file}: internet must be open or listed.`];
  const environment = projectEnvironment(input.environment);
  if (typeof environment === "string") return [environment];
  const parsed = readProfiles(input);
  if (!parsed.ok)
    return [`${file} has invalid profile settings. Run: node apps/api/src/main.ts project check '${file}'`];
  const { profileId } = parsed.value;
  const profiles =
    input.modelPool === undefined ? parsed.value.profiles : parseWorkerProfiles(JSON.stringify(input.modelPool));
  if (!profiles)
    return [`${file} has invalid model pool settings. Run: node apps/api/src/main.ts project check '${file}'`];
  return {
    file,
    projectId: input.projectId,
    profileId,
    profiles,
    approvalCode: code === true,
    criticalPaths,
    passthrough,
    reviewApproval,
    helpers,
    ...(environment && { environment }),
  };
}

function makeFolder(path: string) {
  try {
    mkdirSync(path, { mode: 0o700 });
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "EEXIST") return;
    throw error;
  }
  chmodSync(path, 0o700);
}

/** Makes the home if there is none, and says why it can't be used. It repairs nothing: another form is a reason to look. */
function makeHome(home: string) {
  const path = relative(REPOSITORY, home);
  if (path !== ".." && !path.startsWith(`..${sep}`)) throw new Error(`${home} is inside the repository`);
  if (!lstatSync(home, { throwIfNoEntry: false })) makeFolder(home);
  return folderProblem(home);
}

const privateFolders = (at: Places) => [at.secrets, at.logins, at.runner, at.data];

/** Whether no start got past making folders. In a used home, a new empty data folder would hide that its disk is gone. */
export function firstHome(at: Places) {
  const folders = privateFolders(at);
  return readdirSync(at.home).every(
    (name) => name.startsWith(".") || name === "start.lock" || folders.includes(join(at.home, name)),
  );
}

function makeFolders(at: Places): string | undefined {
  for (const path of privateFolders(at)) if (!lstatSync(path, { throwIfNoEntry: false })) makeFolder(path);
  return privateFolders(at).map(folderProblem).find(Boolean);
}

export function makeSecrets(at: Places): string {
  const problem = makeHome(at.home) ?? makeFolders(at);
  if (problem) throw new Error(problem);
  return [
    `The secrets folder is ${at.secrets}`,
    "",
    `Before the first start: ${projectStep(at)}`,
    "",
    "A plain yes approves a merge. If you want a code from an authenticator app instead, write approvalCode: true into " +
      `the project file. ${enrolment(at)}`,
    "",
    "Then run: pnpm factory:up",
  ].join("\n");
}

/** Writes a file for this user only, whole or not at all. The new file is this start's own: no link can lead it away. */
export function writePrivate(path: string, text: string | Buffer, mode = 0o600): void {
  const next = `${path}.${randomBytes(8).toString("hex")}.new`;
  try {
    writeFileSync(next, text, { mode, flag: "wx" });
    chmodSync(next, mode);
    renameSync(next, path);
  } catch (error) {
    rmSync(next, { force: true });
    throw error;
  }
}
/** Room for every change of the readiness, taken while there still is some. */
const READINESS_BYTES = 8192;
/**
 * Replaces what the API reads about this start. On a full disk it goes into the space that the file already has, so a
 * project can always be withdrawn. JSON may end in spaces. The API takes a half-written answer for none.
 */
export function writeReadiness(path: string, text: string): void {
  // Counted in bytes: a project's name can have letters that take more than one.
  const padded = (size: number) => {
    const next = Buffer.from(text);
    return Buffer.concat([next, Buffer.alloc(Math.max(0, size - next.length), " ")]);
  };
  try {
    writePrivate(path, padded(READINESS_BYTES));
  } catch (error) {
    const size = lstatSync(path, { throwIfNoEntry: false })?.size ?? 0;
    const whole = padded(size);
    if (whole.length > size) throw error;
    const fd = openSync(path, constants.O_WRONLY | constants.O_NOFOLLOW);
    try {
      if (writeSync(fd, whole, 0, size, 0) !== size) throw error;
    } finally {
      closeSync(fd);
    }
  }
}
/** Puts a password into place once. Another one than the stored one is never written: one of the two is wrong. */
function keepPassword(path: string, password: string): void {
  if (!existsSync(path)) {
    writePrivate(path, password);
    return;
  }
  checkPassword(path, password);
}
function checkPassword(path: string, password: string): void {
  if (lstatSync(path).isFile() && readFileSync(path, "utf8") === password) return;
  throw new Error(
    `${path} differs from the local stack's own setting. Set the stack's password back, or remove that file`,
  );
}

function privateFolder(path: string) {
  if (!existsSync(path)) mkdirSync(path, { mode: 0o700 });
  const problem = folderProblem(path);
  if (problem) throw new Error(problem);
}

/** Files whose name starts with a dot are the Mac's own, and no store reads them. */
const unexpected = (folder: string, known: readonly string[]) =>
  readdirSync(folder).find((name) => !name.startsWith(".") && !known.includes(name));

/** Under the start lock, before the API can run. Rebuild both hard links even after an interrupted start. */
function prepareApiSecrets(at: Places) {
  const root = apiSecrets(at);
  const files = { postgres: "factory_app", runner: "key" };
  privateFolder(root);
  const refuse = (folder: string, known: readonly string[]) => {
    const name = unexpected(folder, known);
    if (name !== undefined) throw new Error(`Unexpected entry ${join(folder, name)}. The API may read nothing else.`);
  };
  refuse(root, Object.keys(files));
  for (const [folder, name] of Object.entries(files)) {
    const path = join(root, folder);
    privateFolder(path);
    refuse(path, [name]);
    const source = join(at.secrets, folder, name);
    const target = join(path, name);
    rmSync(target, { force: true });
    if (!existsSync(source)) continue;
    const problem = fileProblem(source);
    if (problem) throw new Error(problem);
    linkSync(source, target);
  }
}

/**
 * Puts what the programs read into place: the stack's database passwords, a new key between the runner and the API,
 * and the proxy's empty settings.
 */
export function prepare(at: Places, { passwords }: Pick<Stack, "passwords">): void {
  const { secrets, proxy, runner, data } = at;
  const folder = join(secrets, "postgres");
  for (const path of [folder, join(secrets, "runner"), join(data, "artifacts"), requestFolder(at)]) privateFolder(path);
  for (const [role, password] of Object.entries(passwords)) keepPassword(join(folder, role), password);
  const key = randomBytes(32).toString("base64url");
  for (const path of [join(secrets, "runner/key"), join(runner, "key")]) writePrivate(path, key);
  prepareApiSecrets(at);
  // Docker refuses to start a container over the name file of an earlier one.
  rmSync(proxyIdFile(at), { force: true });
  // The proxy runs as another user in its container and must read this mount.
  if (!existsSync(proxy)) mkdirSync(proxy);
  if (realpathSync(proxy) !== proxy) throw new Error(`${proxy} must be a real folder, not a link`);
  chmodSync(proxy, 0o755);
  // Under the start lock, discard grants even for removed projects and a new first project.
  for (const name of readdirSync(proxy))
    if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.json$/.test(name)) rmSync(join(proxy, name));
  clearProxy(join(proxy, "settings.json"));
  // A command belongs to the start that it was given to. A new one for its project would find its place taken.
  for (const name of readdirSync(requestFolder(at)))
    if (name.endsWith(".control.json")) rmSync(join(requestFolder(at), name));
}

function clearProxy(file: string) {
  writePrivate(file, JSON.stringify({ version: 1, runs: [] }), 0o644);
}

/**
 * Whether every lasting service of the stack is healthy, or none runs. Anything else is neither the factory's to
 * start nor to stop.
 */
export function stackState(config: string, running: string | undefined, strict = false): "up" | "down" | "unclear" {
  if (running === undefined) return "unclear";
  const { services } = JSON.parse(config);
  const lasting = Object.keys(services).filter((name) => services[name].healthcheck);
  const healthy = new Set<unknown>();
  const lines = running.split("\n").filter((line) => line.trim());
  for (const line of lines) {
    const { Service, Health } = JSON.parse(line);
    if (Health === "healthy") healthy.add(Service);
  }
  if (lines.length === 0) return "down";
  return (!strict || lines.length === lasting.length) && lasting.every((name) => healthy.has(name)) ? "up" : "unclear";
}

const ROLE = /^FACTORY_(\w+)_PASSWORD$/;
/**
 * Reads the stack's resolved settings from Compose, which holds the defaults and applies `.env`. A stack that runs
 * already may have been started with other ports, which `running`, the answer of `compose ps`, tells.
 */
export function readStack(config: string, running = ""): Stack {
  const { services } = JSON.parse(config);
  const port = (service: string) => Number(services[service].ports[0].published);
  const roles: Env = services["postgres-bootstrap"].environment;
  const tracesPort = services.jaeger?.ports?.find(({ target }: { target: number }) => target === 4318)?.published;
  return {
    database: services.postgres.environment.POSTGRES_DB,
    postgresPort: port("postgres"),
    temporalPort: port("temporal"),
    published: [
      ...Object.values<{ ports?: { published?: string }[] }>(services).flatMap(({ ports = [] }) =>
        ports.map(({ published }) => Number(published) || 0),
      ),
      // Publishers also names ports that are only exposed, with 0.
      ...running
        .split("\n")
        .filter((line) => line.trim())
        .flatMap((line): { PublishedPort: number }[] => JSON.parse(line).Publishers ?? [])
        .flatMap(({ PublishedPort }) => (PublishedPort ? [PublishedPort] : [])),
    ],
    ...(tracesPort && { tracesPort: Number(tracesPort) }),
    passwords: Object.fromEntries(
      Object.entries(roles).flatMap(([name, password]) => {
        const role = ROLE.exec(name)?.[1]?.toLowerCase();
        return role === undefined ? [] : [[`factory_${role}`, password]];
      }),
    ),
  };
}

const portFree = (port: number, host = LOOPBACK) =>
  new Promise<boolean>((done) => {
    const server = createServer();
    // A machine without the second loopback address has no program there either.
    server.once("error", ({ code }: NodeJS.ErrnoException) =>
      done(code === "EADDRNOTAVAIL" || code === "EAFNOSUPPORT"),
    );
    server.listen(port, host, () => server.close(() => done(true)));
  });

/** A process ID is used again after a while, so the start time belongs to it. */
const startOf = (pid: number, zone?: { TZ: string }) =>
  ask("ps", ["-o", "lstart=", "-p", String(pid)], { ...pick(process.env, ["PATH"]), ...zone });
/** For the command of a backup: ps prints local time, and the machine's time zone can change meanwhile. */
export const commandStart = (pid: number) => startOf(pid, { TZ: "UTC" });

type Started = {
  readonly name: string;
  readonly pid: number;
  readonly since?: string | undefined;
  /** The command of a backup. Its whole process group has to end, not only the program that leads it. */
  readonly group?: true;
};
/** Zero and a negative number would ask about other processes. */
function exists(pid: number, group = false) {
  if (!Number.isSafeInteger(pid) || pid <= 0) return true;
  try {
    return process.kill(group ? -pid : pid, 0);
  } catch (error) {
    return (error as NodeJS.ErrnoException).code !== "ESRCH";
  }
}
export async function liveLauncher({ name, pid, since }: Started, start = startOf) {
  return name === SELF && !!since && (await start(pid)) === since;
}

async function leftOver(
  { running }: Places,
  problems?: string[],
  system = { startOf, commandStart, exists },
): Promise<Started[]> {
  if (!existsSync(running)) return [];
  const known: Started[] = JSON.parse(readFileSync(running, "utf8"));
  const now = await Promise.all(
    known.map(({ pid, group }) => (group ? system.commandStart(pid) : system.startOf(pid))),
  );
  return known.filter((each, index) => {
    const { pid, since, group } = each;
    // Its leader has ended, or ps doesn't answer. Nothing may start then, but it could also be another program.
    if (group && !now[index]) {
      Object.assign(each, { since: undefined });
      return system.exists(pid, true);
    }
    if (!problems || (now[index] && since)) return since !== undefined && now[index] === since;
    // A failed ps could also mean the process ended. Never suggest killing an unidentified process.
    if (!system.exists(pid)) return false;
    problems.push(`Cannot identify a process of the previous start (PID ${pid} in ${running}).`);
    return false;
  });
}

/** Asks the setup command whether the file is well formed, so its rules are written once. */
function checkProject(at: Places, { file }: Project, env: NodeJS.ProcessEnv): Promise<string[]> {
  const args = [join(REPOSITORY, "apps/api/src/main.ts"), "project", "check", file];
  const plain = { ...pick(env, PLAIN), FACTORY_OWN_ROOT: ownEnv(at).FACTORY_OWN_ROOT };
  return new Promise((done) => {
    execFile(process.execPath, args, { env: plain, timeout: 30_000 }, (error, _, said) =>
      done(error ? [`${file} can't be used. ${said.trim() || "It could not be checked."}`] : []),
    );
  });
}

/** What no other project may work on too. */
export type Claims = { readonly repositories: readonly string[]; readonly teams: readonly string[] };

export interface LocalProject extends Project {
  readonly project: ReturnType<typeof readProjects>["projects"][number]["project"];
  readonly label: string;
  readonly claims: Claims;
  readonly allowedHosts: readonly string[];
  checkFile(allowNetworkEdit?: boolean): void;
}

function imageFor(env: NodeJS.ProcessEnv, mode: "look" | "get") {
  return sandboxImage(env.FACTORY_SANDBOX_IMAGE, imageProgram(forDocker(env)), mode);
}

type Found =
  | {
      readonly machine: Omit<Computer, "image">;
      readonly projects: LocalProject[];
      readonly notices: string[];
      readonly commit: string;
    }
  | { readonly missing: string[]; readonly projects: LocalProject[] };

export async function localProjectDefaults(at: Places, load = loadPacks) {
  const packs = await load();
  const FACTORY_OWN_ROOT = join(at.home, "own");
  const [{ entries, refused: refusedWorkTypes }, codeHosts] = await Promise.all([
    loadOwnWorkTypes(FACTORY_OWN_ROOT, packs, whyOwnWorkTypeCannotRun),
    loadCodeHosts({ FACTORY_OWN_ROOT }),
  ]);
  return {
    ...machineDefaults({ image: "none", dataRoot: "/" }, { ...packs, workTypes: [...packs.workTypes, ...entries] }),
    refusedWorkTypes,
    codeHosts,
  };
}

/** Every project file as the programs need it. A draft counts as if it stood at its place already. */
export async function readLocal(at: Places, env: NodeJS.ProcessEnv, draft?: Draft, packs = loadPacks) {
  const defaults = await localProjectDefaults(at, packs);
  const { projects, notices } = readProjects(at.home, defaults, env.FACTORY_ALLOWED_HOSTS, draft);
  return {
    notices,
    projects: withMachineModels(
      at.home,
      projects.map(({ project, ...launch }): LocalProject => {
        const { projectId, profileId, profiles } = project;
        return { ...launch, project, projectId, profileId, profiles };
      }),
    ),
  };
}

/** Use setup's parser for the whole set. Keep the more detailed diagnostics of the original project check. */
async function configured(
  at: Places,
  env: NodeJS.ProcessEnv,
  missing: string[],
  check = checkProject,
  packs = loadPacks,
) {
  const projects: LocalProject[] = [];
  const notices: string[] = [];
  const legacy = projectFile(at);
  if (!existsSync(at.home)) return { projects, notices };
  try {
    const files = await readLocal(at, env, undefined, packs);
    notices.push(...files.notices);
    projects.push(...files.projects);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Cannot read project files.";
    const info = lstatSync(legacy, { throwIfNoEntry: false });
    if (
      message.startsWith(legacy) &&
      info?.isFile() &&
      !fileProblem(legacy, info) &&
      info.size <= 65536 &&
      !folderProblem(at.home)
    ) {
      const old = readProject(at);
      if (Array.isArray(old)) missing.push(...old);
      else {
        if (old.approvalCode && !existsSync(approvalCodeFile(at))) missing.push(codeAdvice(at, old));
        missing.push(...(await check(at, old, env)));
      }
    }
    if (!missing.length) missing.push(message);
  }
  return { projects, notices };
}

/** The local projects for the update and incident tools. A home with one file keeps the original, shorter check. */
export async function localProjects(at: Places, env: NodeJS.ProcessEnv) {
  if (!existsSync(join(at.home, "projects")) && existsSync(projectFile(at))) {
    const project = readProject(at);
    if (Array.isArray(project)) throw new Refused(project.join("\n"));
    return [project];
  }
  const defaults = await localProjectDefaults(at);
  return readProjects(at.home, defaults, env.FACTORY_ALLOWED_HOSTS).projects.map(
    ({ project: { projectId }, approvalCode }) => ({ projectId, approvalCode }),
  );
}

const codeAdvice = (at: Places, project: Project) =>
  `${enrolment(at)}\n     Or approve with a plain yes: write the line approvalCode: false into ${project.file}.`;

/** What stands in the way of these projects together. One that is archived doesn't count. */
export function setProblems(at: Places, projects: readonly LocalProject[], whole: boolean) {
  try {
    checkConflicts(projects);
  } catch (error) {
    if (!(error instanceof ProjectConflict)) throw error;
    return [error.message];
  }
  // Only a set of projects needs inventory to decide which codes are required.
  return whole || projects.length <= 1 ? projectProblems(at, projects) : [];
}

function projectProblems(at: Places, projects: readonly LocalProject[]) {
  const code = projects.find((p) => p.approvalCode);
  return listed(code && !existsSync(approvalCodeFile(at)) ? codeAdvice(at, code) : undefined);
}

export function providerRequirements(projects: readonly LocalProject[], env: NodeJS.ProcessEnv, checkClaude = true) {
  const entries = trackers(env);
  const names = new Set(
    projects.map(
      ({ project }) => project.configuration.connectors.find(({ port }) => port === "work-source")?.connector,
    ),
  );
  const requirements = new Set<string>();
  const apiEnv: Record<string, string> = {};
  for (const entry of entries) {
    try {
      const result = entry.requirements?.(env);
      if (!result) continue;
      if ("missing" in result) {
        if (names.has(entry.id)) for (const sentence of result.missing) requirements.add(sentence);
      } else Object.assign(apiEnv, result.env);
    } catch (error) {
      if (names.has(entry.id)) throw error;
    }
  }
  const needsClaude = projects.some((project) => needs(project, "claude"));
  // Setup may discover Claude on the first start or when it refreshes saved models.
  const mayDiscoverClaude = projects.some(({ profiles, fromModels }) => fromModels || !Object.keys(profiles).length);
  if ((needsClaude || mayDiscoverClaude) && !apiEnv.FACTORY_CLAUDE_PROGRAM) {
    const claudeProgram = installed(env, "claude");
    if (claudeProgram) apiEnv.FACTORY_CLAUDE_PROGRAM = claudeProgram;
    else if (needsClaude && checkClaude)
      requirements.add("The Claude program is not installed. Install Claude Code, run claude and enter /login");
  }
  return { requirements, apiEnv };
}
/**
 * Every version sends the same steps to the update that started it: before it touches the database, and once it runs,
 * with the projects whose new tickets stay closed. It sends those again when they can have changed.
 */
export type StartStep = "migrating" | { readonly closed: readonly string[] };

/** What this machine has for the projects, and in words that say what to do, everything that is missing. */
export interface StartSystem {
  startUpdate?: typeof startUpdate;
  execve?: (file: string, args: string[], env: NodeJS.ProcessEnv) => void;
  boardContractFile?: string;
  watch?: typeof watchPath;
  poll?: (check: () => void) => () => void;
  docker?: NonNullable<Parameters<typeof verifiedStorage>[4]>;
  processes?: Parameters<typeof leftOver>[2] & { stop?: typeof stopProcess };
  portFree?: typeof portFree;
  recovery?: Parameters<typeof recoveryReport>[1];
  project?: Parameters<typeof runProject>[5];
  inspect?: Parameters<typeof outsideWork>[3];
  run?: typeof ask;
  repository?: string;
  packs?: typeof loadPacks;
  nodeVersion?: string;
  image?: typeof imageProgram;
  checkProject?: typeof checkProject;
  firstProject?: typeof firstProject;
  previousStart?: typeof previousStart;
  supervisor?: SupervisorSystem;
  signal?: AbortSignal;
  output?: Pick<Console, "log" | "error">;
  storage?: Parameters<typeof installation>[8];
  inventory?: typeof inventory;
  directory?: typeof directory;
  writeReadiness?: typeof writeReadiness;
  refreshModels?: typeof refreshModels;
  tickets?: typeof startTickets;
  /** Tells the update that started this factory how far it is. Settles once that is sent. */
  progress?: (step: StartStep) => void | Promise<void>;
  ipc?: NodeJS.EventEmitter & { readonly connected: boolean };
  now?: () => number;
  platform?: NodeJS.Platform;
}

function stackCommand(run: typeof ask, env: NodeJS.ProcessEnv, ...args: string[]) {
  // Compose can use any exported variable to resolve the project name in .env.
  return run("docker", ["compose", ...args], pick(env, Object.keys(env)));
}

async function lookAtMachine(
  at: Places,
  env: NodeJS.ProcessEnv,
  docker: boolean,
  noProject = projectStep(at),
  system: StartSystem = {},
  verifiedBuild?: InstalledStart["build"],
): Promise<Found> {
  const { run = ask, repository = REPOSITORY } = system;
  const checkout = verifiedBuild ?? (await readBuild(env, repository, run));
  const missing: string[] = [];
  const diagnostics: string[] = [];
  const { projects, notices } = await configured(at, env, diagnostics, system.checkProject, system.packs);
  const needsFile = !projects.length && !diagnostics.length && !existsSync(join(at.home, "installation.json"));
  if (needsFile && !existsSync(projectFile(at))) missing.push(noProject);
  if (existsSync(accountFile(at))) missing.push(...listed(fileProblem(accountFile(at))));
  if (projects.length === 1 && projects[0]?.file === projectFile(at)) {
    const original = readProject(at);
    if (Array.isArray(original)) diagnostics.push(...original);
  }
  missing.push(...diagnostics);
  for (const project of projects) missing.push(...(await (system.checkProject ?? checkProject)(at, project, env)));

  const endpoint = ["context", "inspect", "--format", "{{.Endpoints.docker.Host}}"];
  const dockerSocket = /^unix:\/\/(\/.*)$/.exec((await run("docker", endpoint, forDocker(env))) ?? "")?.[1];
  if (docker && !dockerSocket) missing.push("Docker must run on this machine, behind a local socket.");
  // Setup checks the stored pins of an installed project even if Claude was removed from PATH.
  const checkClaude = !verifiedBuild || !existsSync(join(at.home, "installation.json"));
  const { requirements, apiEnv } = providerRequirements(projects, env, checkClaude);
  missing.push(...requirements);
  const needsGitHub =
    !projects.length ||
    projects.some(({ project }) =>
      project.configuration.connectors.some(({ connector }) => connector === "connector-github"),
    );
  if (needsGitHub && !installed(env, "gh"))
    missing.push("GitHub's program gh is not installed. Install it and run: gh auth login");
  const fetchScanner = join(repository, "packages/platform/scan/scripts/fetch-gitleaks.ts");
  const scannerEnv = { ...pick(env, PLAIN) };
  const cache = hasReleaseManifest(repository) ? join(at.home, "scan-cache") : undefined;
  if (cache) {
    const problem = folderProblem(at.home);
    if (problem) throw new Error(problem);
    privateFolder(cache);
    scannerEnv.PLATFORM_SCAN_CACHE = cache;
  }
  const scanner = await run(process.execPath, [fetchScanner], scannerEnv);
  if (!scanner)
    missing.push(
      cache
        ? `The secret scanner can't be fetched into ${cache}.`
        : `The secret scanner can't be fetched. Run: node ${relative(repository, fetchScanner)}`,
    );
  if (!checkout?.build) missing.push("The factory runs from its Git repository, and Git gives no commit here.");
  if (missing.length > 0) return { missing, projects };
  return dockerSocket && scanner && checkout?.build
    ? {
        commit: checkout.commit,
        projects,
        notices,
        machine: {
          build: checkout.build,
          commit: checkout.commit,
          ...(!cache && { checkout: repository }),
          dockerSocket,
          scanner,
          apiEnv,
          ...(system.platform && { platform: system.platform }),
        },
      }
    : { missing, projects };
}

type StartMode = "start" | "resume" | "update";

const TEST_VARIABLES = ["FACTORY_CLAUDE_PROGRAM", "FACTORY_TEST_STAND_INS"];
const testVariables = (env: NodeJS.ProcessEnv) =>
  TEST_VARIABLES.filter((name) => env[name] !== undefined).map(
    (name) => `Unset ${name}. It is only for tests: the factory uses the installed program.`,
  );

/** Everything that stands in the way of a start, whatever the project. */
async function problems(
  at: Places,
  env: NodeJS.ProcessEnv,
  docker: boolean,
  mode: StartMode,
  system: StartSystem,
  recover?: (line: string) => void,
  composeChecked = false,
): Promise<string[]> {
  const found = testVariables(env);
  if (Number((system.nodeVersion ?? process.versions.node).split(".")[0]) < 26)
    found.push(`Node ${process.version} is too old. Use Node 26.`);
  if (!docker) found.push("Docker does not answer. Start it (on a Mac: OrbStack) and try again.");
  else if (!composeChecked && (await stackCommand(system.run ?? ask, env, "version")) === undefined)
    found.push("Docker has no Compose plugin. Install it.");
  for (const path of [at.runner, at.data]) found.push(...listed(folderProblem(path)));
  for (const path of [at.secrets, at.logins]) found.push(...openEntries(path));
  // The first start makes it.
  if (lstatSync(apiSecrets(at), { throwIfNoEntry: false })) found.push(...openEntries(apiSecrets(at)));
  if (mode === "update" && !folderProblem(at.logins)) {
    // The candidate check still has the previous version running.
    const lock = join(at.logins, ".writer");
    const until = performance.now() + LOGIN_RETRY_MS;
    while (lstatSync(lock, { throwIfNoEntry: false })) {
      const left = until - performance.now();
      if (left <= 0) {
        found.push(
          `Login store locked by another command. Remove ${lock} only if no login command is running, then retry the update.`,
        );
        break;
      }
      await pause(Math.min(left, LOGIN_RETRY_PAUSE_MS));
    }
  }
  const prior =
    recover && !system.previousStart
      ? await checkPreviousStart(
          at,
          env,
          mode,
          docker,
          { ...priorSystem, ...system.processes, portFree: system.portFree ?? portFree, ask: system.run ?? ask },
          { say: recover, stop: system.processes?.stop ?? stopProcess },
        )
      : await (system.previousStart ?? previousStart)(at, env, mode, docker);
  return found.concat(prior);
}

function commandLeft(old: readonly Started[]) {
  const command = old.find(({ group }) => group);
  return (
    command &&
    `The command of an earlier ${command.name} still runs (process ${command.pid}). ` +
      `Wait until it has ended${command.since ? `, or stop it with: kill -- -${command.pid}` : `. See what is left of it with: pgrep -lg ${command.pid}`}`
  );
}
/** Names the command of a killed backup, if it still runs. */
export const runningCommand = async (at: Places, system?: Parameters<typeof leftOver>[2]) =>
  commandLeft(await leftOver(at, undefined, system));

function stopProcess(pid: number, signal: NodeJS.Signals) {
  try {
    // The earlier launcher recorded this PID. Its descendants have no recorded identity.
    process.kill(pid, signal);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ESRCH") throw error;
  }
}

const priorSystem = { startOf, commandStart, exists, portFree, ask };

async function stopPrevious(
  at: Places,
  { name, pid, since }: Started,
  system: typeof priorSystem,
  stop: typeof stopProcess,
) {
  const stillRuns = async () => {
    const now = await system.startOf(pid);
    if (now && since && now === since && Number.isSafeInteger(pid) && pid > 0) return true;
    if ((now && since && now !== since) || !system.exists(pid)) return false;
    throw new Refused(`Cannot identify a process of the previous start (PID ${pid} in ${at.running}).`);
  };
  if (!(await stillRuns())) return;
  stop(pid, "SIGTERM");
  const wait = async (ms: number) => {
    const until = performance.now() + ms;
    while (await stillRuns()) {
      if (performance.now() >= until) return false;
      await pause(100);
    }
    return true;
  };
  // The earlier API may have been finishing a tracker write.
  if (await wait(name === "API" ? TRACKER_STOP_WITHIN_MS : DEFAULT_STOP_WITHIN_MS)) return;
  if (!(await stillRuns())) return;
  stop(pid, "SIGKILL");
  if (!(await wait(5_000))) throw new Refused(`The earlier ${name} (process ${pid}) did not stop.`);
}

export function previousStart(
  at: Places,
  env: NodeJS.ProcessEnv,
  mode: StartMode | "stopped",
  docker = true,
  system = priorSystem,
) {
  return checkPreviousStart(at, env, mode, docker, system);
}

async function checkPreviousStart(
  at: Places,
  env: NodeJS.ProcessEnv,
  mode: StartMode | "stopped",
  docker: boolean,
  system: typeof priorSystem,
  recover?: { say: (line: string) => void; stop: typeof stopProcess },
) {
  const found: string[] = [];
  const own = addresses(env);
  // The installed build still owns its ports, processes and proxy during the update check.
  if (mode === "update") return found;
  const strict = !!recover || mode === "resume" || mode === "stopped";
  const old = await leftOver(at, strict ? found : undefined, system);
  const command = commandLeft(old);
  const first = old.filter(({ name }) => name === SELF);
  const clean = !command && first.length === 0 && found.length === 0 ? recover : undefined;
  if (command) found.push(command);
  else if (clean && old.length > 0) {
    for (const program of old.toReversed()) await stopPrevious(at, program, system, clean.stop);
    clean.say(`Stopped programs of an earlier start: ${old.map(({ name, pid }) => `${name} (${pid})`).join(", ")}.`);
  } else if (old.length > 0) {
    // The first of them stops the others in order, if it still runs.
    found.push(
      `An earlier start still runs: ${old.map(({ name, pid }) => `${name} (process ${pid})`).join(", ")}. ` +
        `Stop it with: kill ${(first.length > 0 ? first : old).map(({ pid }) => pid).join(" ")}`,
    );
  }
  const dockerEnv = forDocker(env);
  const findProxy = () =>
    system.ask("docker", ["ps", "-aq", "--no-trunc", "--filter", `name=^${own.proxy}$`], dockerEnv);
  // Capture the ID before checking ports so removal cannot target a replacement by name.
  const proxy = docker ? await findProxy() : "";
  // Not the board's port: without it only the board is off, and that is said when it can't start.
  for (const port of old.length > 0 && !clean ? [] : [own.api, own.tools, own.runner])
    if (!(await system.portFree(port)))
      found.push(`Another program uses port ${port}, which the factory needs. Stop it, or set FACTORY_PORT.`);
  if (strict && proxy === undefined) found.push("Docker cannot check for the proxy of an earlier start.");
  else if (
    proxy &&
    clean &&
    found.length === 0 &&
    proxy === (await readFile(proxyIdFile(at), "utf8").catch(() => "")).trim()
  ) {
    if ((await system.ask("docker", ["rm", "-f", proxy], dockerEnv)) !== undefined || (await findProxy()) === "")
      clean.say(`Removed the proxy container of an earlier start (${own.proxy}).`);
    else found.push(`Docker could not remove the proxy container of an earlier start (${own.proxy}).`);
  } else if (proxy)
    found.push(`The proxy's container of an earlier start is still there. Remove it with: docker rm -f ${own.proxy}`);
  return found;
}

/**
 * Holds the home for the life of this process, so two starts can't get past this line together. The system gives the
 * lock back when the process ends, however it ends. A file that is made and removed would stay after a crash.
 */
export function onlyStart({ home }: Places): DatabaseSync {
  // Two simultaneous opens can both hold a read lock. Give the loser time to release it.
  const lock = new DatabaseSync(join(home, "start.lock"), { timeout: 50 });
  try {
    // The lock stores no data. Keep SQLite's journal out of the first start's folder list.
    lock.exec("PRAGMA journal_mode=MEMORY; BEGIN EXCLUSIVE");
  } catch {
    lock.close();
    throw new Refused(`Another start of the factory runs, or ${join(home, "start.lock")} can't be used`);
  }
  return lock;
}

const LOGIN_RETRY_MS = 2_000;
const LOGIN_RETRY_PAUSE_MS = 200;
const safeLoginErrors = new Set([...Object.values(loginErrorMessages), loginCommandFailed]);

/** Issue this start's logins one at a time. Only one command may write to the store. */
export async function startLogins(
  { home, logins }: Places,
  env: NodeJS.ProcessEnv,
  say: (line: string) => void,
  setup = true,
  run: (...args: Parameters<typeof ask>) => Promise<CommandResult | string | undefined> = askResult,
  contractFile?: string,
) {
  const settings = { ...pick(env, PLAIN), FACTORY_LOGIN_ROOT: logins };
  const failed = (reason: string) => new Refused(`No login can be made in ${logins}. ${reason}`);
  async function login(...args: string[]) {
    const command = [join(REPOSITORY, "apps/api/src/main.ts"), "login", ...args];
    let retryUntil: number | undefined;
    while (true) {
      const result = await run(process.execPath, command, settings);
      const output =
        typeof result === "string" ? result.trim() : result?.kind === "ok" ? result.stdout.trim() : undefined;
      if (output !== undefined) {
        if (!output && args[0] !== "revoke")
          throw failed("The login command returned an empty answer. Check the local API installation.");
        return output;
      }
      if (typeof result === "object" && result.kind === "timeout")
        throw failed("The login command timed out. Check that the login store is accessible and try again.");

      const refusal = typeof result === "object" && result.kind === "refused" ? result : undefined;
      const stderr = refusal?.stderr.trim() ?? "";
      if (stderr !== loginErrorMessages.locked) {
        if (safeLoginErrors.has(stderr)) throw failed(`The login command was refused. ${stderr}`);
        // Only recognize fixed Node error codes. A loader error can include private paths or source text.
        const bootstrapError =
          /^Error \[(ERR_MODULE_NOT_FOUND|ERR_PACKAGE_PATH_NOT_EXPORTED|ERR_UNKNOWN_FILE_EXTENSION)\]:/m.exec(
            stderr,
          )?.[1];
        const detail = [bootstrapError, refusal?.detail].filter(Boolean).join(", ");
        const status = detail ? ` (${detail})` : "";
        throw failed(
          `The login command was refused${status}. Command output was withheld. Check the local API installation.`,
        );
      }
      retryUntil ??= performance.now() + LOGIN_RETRY_MS;
      const left = retryUntil - performance.now();
      if (left > 0) await pause(Math.min(left, LOGIN_RETRY_PAUSE_MS));
      if (performance.now() >= retryUntil) throw failed(stderr);
    }
  }

  const token = setup ? await login("create", "factory-up") : "";
  // Older starts used the default API channel. Renewal cannot change a device's channel.
  const list = await login("list");
  let devices: { device: string; channel?: string; revoked: boolean }[];
  try {
    devices = JSON.parse(list);
    if (!Array.isArray(devices) || devices.some((device) => !device || typeof device !== "object")) throw new Error();
  } catch {
    // A parse error can quote the command's output.
    throw failed("The login list returned an invalid answer. Check the local API installation.");
  }
  if (devices.some(({ device, channel, revoked }) => device === "web" && channel === "api" && !revoked)) {
    await login("revoke", "web");
    say("Revoked the old board login web on channel api.");
  }
  const board = await boardLogin(home, env, login, contractFile);
  await writeClientFile(home, `http://${LOOPBACK}:${addresses(env).api}`, login, writePrivate);
  return { token, ...board };
}

/** What the running stack's database says of each project. Undefined if it can't be asked. */
async function storedProjects(at: Places, env: NodeJS.ProcessEnv, system: StartSystem = {}) {
  const run = system.run ?? ask;
  const config = await stackCommand(run, env, "config", "--format", "json");
  if (!config || stackState(config, await stackCommand(run, env, "ps", "--format", "json")) !== "up") return undefined;
  return (system.directory ?? directory)(databaseEnv(at, readStack(config))).catch(() => undefined);
}

/** Check the machine and the project before preparing files or issuing logins. */
export function prerequisites(
  at: Places,
  env: NodeJS.ProcessEnv,
  mode: StartMode,
  homeProblem = folderProblem(at.home),
  system: StartSystem = {},
) {
  return checkPrerequisites(at, env, mode, homeProblem, mode === "update" ? "get" : "look", undefined, system);
}

const dockerInfo = (run: typeof ask, env: NodeJS.ProcessEnv) =>
  run("docker", ["info", "--format", "{{.ServerVersion}} {{.MemTotal}} {{.NCPU}}"], forDocker(env));

interface InstalledStart {
  build: { commit: string; build: string };
  dockerInfo: string;
}

async function checkInstalledStart(
  { repository, run = ask }: StartSystem,
  env: NodeJS.ProcessEnv,
): Promise<InstalledStart | undefined> {
  if (!hasReleaseManifest(repository)) return;
  const build = await readBuild(env, repository, run);
  if (!build) throw new Error("The release changed during startup. Check the installation and run factory up again.");
  const info = await dockerInfo(run, env);
  if (info === undefined || (await stackCommand(run, env, "version")) === undefined)
    throw new Error("Docker with Compose is required. Install or start Docker, then run factory up again.");
  return { build, dockerInfo: info };
}

async function checkPrerequisites(
  at: Places,
  env: NodeJS.ProcessEnv,
  mode: StartMode,
  homeProblem: string | undefined,
  imageMode: "look" | "get",
  noProject?: string,
  system: StartSystem = {},
  recover?: (line: string) => void,
  installedStart?: InstalledStart,
) {
  const run = system.run ?? ask;
  const image = (mode: "look" | "get") =>
    sandboxImage(
      env.FACTORY_SANDBOX_IMAGE,
      (system.image ?? imageProgram)(forDocker(env)),
      mode,
      undefined,
      system.output?.log,
    );
  const info = installedStart?.dockerInfo ?? (await dockerInfo(run, env));
  const docker = info !== undefined;
  const [, memory = 0, processors = 0] = (info ?? "").split(/\s+/).map(Number);
  const room = [memory, processors].every((n) => Number.isSafeInteger(n) && n > 0) ? { memory, processors } : undefined;
  const found = await lookAtMachine(at, env, docker, noProject, system, installedStart?.build);
  const looked = docker && imageMode === "look" ? await image("look") : undefined;
  const whole = !docker || mode === "update";
  let unsuitable = setProblems(at, found.projects, whole);
  if (unsuitable.length && mode === "resume") {
    const last = lastProjects(at.home);
    if (last)
      unsuitable = setProblems(
        at,
        found.projects.filter((p) => last.includes(p.projectId)),
        whole,
      );
  } else if (unsuitable.length && docker && existsSync(join(at.secrets, "postgres"))) {
    const states = await storedProjects(at, env, system);
    const current = found.projects.filter((p) => states?.get(p.projectId)?.lifecycle !== "archived");
    unsuitable = setProblems(at, current, whole);
    if (unsuitable.length && !states)
      unsuitable.push("If one of these projects is archived, run pnpm stack:up and try again, or remove its file.");
  }
  const missing = [
    ...listed(homeProblem),
    ...(await problems(
      at,
      env,
      docker,
      mode,
      system,
      "machine" in found ? recover : undefined,
      installedStart !== undefined,
    )),
    ...unsuitable,
    ...("missing" in found ? found.missing : []),
    ...listed(looked?.problem),
  ];
  if (missing.length > 0 || !("machine" in found))
    throw new Error(`The factory can't start yet:\n${missing.map((m) => `  - ${m}`).join("\n")}`);
  for (const notice of found.notices) (system.output ?? console).log(notice);
  const resume = mode === "resume";
  const settings = () => stackCommand(run, env, "config", "--format", "json");
  const config = await settings();
  if (config === undefined && installedStart)
    throw new Error(
      "Docker Compose could not read the local stack settings. Check the Docker configuration and run factory up again.",
    );
  if (config === undefined)
    throw new Error(`The local stack's settings are not valid.${resume ? "" : " Run: pnpm stack:up"}`);
  let running: string | undefined;
  const stackNow = async () => {
    running = await stackCommand(run, env, "ps", "--format", "json");
    return stackState(config, running, resume);
  };
  const state = await stackNow();
  if (mode === "update" && state !== "up") throw new Error("The running stack must be healthy to check an update.");
  if (state === "unclear" && installedStart)
    throw new Error(`Stop the incomplete factory stack in Docker, then run factory ${resume ? "resume" : "up"} again.`);
  if (state === "unclear")
    throw new Error(
      "The local stack runs only in part, or Docker doesn't say. Run: " +
        (resume ? "pnpm stack:down, then resume again." : "pnpm stack:up or pnpm stack:down"),
    );
  const stack = readStack(config, running);
  if (mode === "update") {
    for (const [role, password] of Object.entries(stack.passwords))
      checkPassword(join(at.secrets, "postgres", role), password);
  }
  // Only wait for an image once the owner has nothing else to put right.
  const result = looked ?? (await image(imageMode));
  if (!result.image) throw new Error(`The factory can't start yet:\n  - ${result.problem}`);
  // That took minutes. A stack that somebody started meanwhile isn't this start's own, and its stop must not end it.
  if (result.fetched && (await stackNow()) !== state)
    throw new Error(
      "The local stack changed while the sandbox image was prepared. The image is there now: start again.",
    );
  return { stack, state, ...found, machine: { ...found.machine, image: result.image }, config, settings, room };
}

/** Starts everything and stops it on a signal. A rehearsal changes how a program reaches the outside world. */
export async function up(
  at: Places,
  env: NodeJS.ProcessEnv,
  rehearse: (program: Program) => Program = (program) => program,
  kind: "start" | "resume" | "maintenance" = "start",
  newestBoard = false,
  system: StartSystem = {},
): Promise<number> {
  // Only the updater's IPC child can be a trial. Never carry its mark into another launch.
  const { FACTORY_HAND_BACK_TRIAL, ...original } = env;
  const mark = kind === "start" && system.progress && FACTORY_HAND_BACK_TRIAL;
  const trial = mark === "1" ? "candidate" : mark === "rollback" && mark;
  env = original;
  const say = (line: string) => (system.output ?? console).log(line);
  const installed = await checkInstalledStart(system, env);
  const own = addresses(env);
  const homeProblem = kind === "start" ? makeHome(at.home) : folderProblem(at.home);
  // Nothing below a file or a link can be checked. In a folder, everything that is wrong is said at once.
  if (kind === "start" && homeProblem && !lstatSync(at.home).isDirectory())
    throw new Error(`The factory can't start yet:\n  - ${homeProblem}`);
  using _held = homeProblem === undefined ? onlyStart(at) : undefined;
  // What is wrong with a folder is said with everything else that is missing.
  if (kind === "start" && _held && firstHome(at)) makeFolders(at);
  const choice = selected(at, env, undefined, system.docker);
  at = choice.at;
  env = choice.env;
  const temporary = kind === "maintenance";
  const continueStartup = () => {
    const requested = !temporary || (!!choice.pair && restartRequested(at, choice.pair));
    requireClear(at);
    return requested;
  };
  if (!continueStartup()) return 0;
  // A crash can leave a request behind after acknowledging a pause but before finishing teardown.
  // The command of a killed backup is no launcher that failed to stop. Whether it still runs is asked below.
  const stopped = () => JSON.parse(readFileSync(at.running, "utf8")).every(({ group }: Started) => group);
  if (temporary && (!existsSync(at.running) || !stopped()))
    throw new Refused("The last start did not stop cleanly. Check it before resuming manually.");
  const resume = kind === "resume" || temporary;
  const mode = resume ? "resume" : "start";
  // A folder that is gone from a used home is said first: setup must not make a new one in its place.
  const whole = homeProblem === undefined && !privateFolders(at).some(folderProblem);
  const first = kind === "start" && whole && !testVariables(env).length && !hasProject(at);
  const noProject = first
    ? await (system.firstProject ?? firstProject)(at, env, system.repository ?? REPOSITORY, undefined, {
        run: system.run ?? ask,
        terminal: process.stdin.isTTY && process.stdout.isTTY,
        say,
      })
    : undefined;
  const { stack, state, machine, projects, commit, config, settings, room } = await checkPrerequisites(
    at,
    env,
    mode,
    homeProblem,
    resume ? "look" : "get",
    noProject,
    system,
    kind === "start" && _held ? say : undefined,
    installed,
  );
  if (choice.config && config !== choice.config) throw new Refused("The selected stack changed.");
  const unchanged = async () => {
    const [same, resolved] = await Promise.all([
      sameBuild(env, { commit, build: machine.build }, system.repository, system.run),
      settings(),
    ]);
    return same && resolved === config;
  };
  const bind = (projects: readonly LocalProject[]) =>
    installation(
      at,
      config,
      env,
      { machine, projects, commit },
      own.host,
      PROXY_IMAGE,
      writePrivate,
      unchanged,
      system.storage,
      system.docker,
      system.output?.log,
    );
  const binding = bind(projects);
  const restored = resume ? await binding.check(state === "up") : undefined;
  if (installed && kind === "start") await binding.checkReplacement(state === "up");
  if (!resume && choice.pair) binding.checkStack(state === "up");
  const check = (selected: readonly LocalProject[]) => {
    const missing = projectProblems(at, selected);
    if (missing.length) throw new Error(`The factory can't start yet:\n${missing.map((m) => `  - ${m}`).join("\n")}`);
  };
  if (restored) {
    compatible(restored);
    check(restored);
  }
  if (!continueStartup()) return 0;
  prepare(at, stack);
  // Before the logins, which pin the board for this whole start.
  const boardLine = newestBoard ? await installNewestBoard(at.home, env, system.boardContractFile) : undefined;
  if (boardLine) say(boardLine);
  const logins = await startLogins(at, env, say, !resume, system.run, system.boardContractFile);
  const closesAt = Date.now() + SETUP_LOGIN_MS;

  const stop = new AbortController();
  const maintenance = choice.pair ? randomUUID() : undefined;
  let unwatch: (() => void) | undefined;
  let cancellationFailed = false;
  const ownerStop = () => {
    stop.abort();
    try {
      if (maintenance) cancelResume(at);
    } catch (error) {
      cancellationFailed = true;
      (system.output ?? console).error(error instanceof Error ? error.message : String(error));
    }
  };
  const jobs = programs(at, stack, machine, env, { stackRuns: state === "up", ...logins }, projects);
  const boot = launch(
    at.home,
    projects,
    jobs,
    binding,
    restored,
    rehearse,
    system.writeReadiness ?? writeReadiness,
    say,
    check,
    {
      room,
      trial,
      updating: !!system.progress,
      managed: !!choice.pair,
      installed: installed !== undefined,
      refresh: (open) => (system.refreshModels ?? refreshModels)(at.home, open, { env, signal: stop.signal }, say),
      // The launcher already checks discovered images. An explicit image can have been removed from Docker.
      checkImage:
        installed && env.FACTORY_SANDBOX_IMAGE
          ? async () =>
              (await (system.run ?? ask)("docker", ["image", "inspect", "--", machine.image], forDocker(env))) !==
              undefined
          : undefined,
      onReport: () => ready && tellClosed(),
      ...(system.now && { now: system.now }),
    },
    { inventory: system.inventory ?? inventory, directory: system.directory ?? directory },
  );
  const signals = ["SIGINT", "SIGTERM", "SIGHUP"] as const;
  let update: ReturnType<typeof startUpdate> | undefined;
  let interrupted = false;
  const interrupt = (signal: NodeJS.Signals) => {
    interrupted = true;
    update?.kill(signal);
    ownerStop();
  };
  const cancel = () => interrupt("SIGINT");
  if (system.signal) system.signal.addEventListener("abort", cancel, { once: true });
  else for (const signal of signals) process.on(signal, interrupt);
  const ipc = system.ipc ?? process;
  if (trial) {
    ipc.once("disconnect", ownerStop);
    if (!ipc.connected) ownerStop();
  }
  using _signals = {
    [Symbol.dispose]() {
      if (trial) ipc.off("disconnect", ownerStop);
      system.signal?.removeEventListener("abort", cancel);
      for (const signal of signals) process.off(signal, interrupt);
    },
  };
  if (system.signal?.aborted) cancel();
  const startedAt = (pid: number) =>
    system.run ? system.run("ps", ["-o", "lstart=", "-p", String(pid)], pick(env, ["PATH"])) : startOf(pid);
  // An update replaces only the version that runs, in the checkout that it runs from.
  const from = { root: system.repository ?? REPOSITORY, build: machine.build };
  const launcher = { name: SELF, pid: process.pid, since: await startedAt(process.pid), ...from };
  let known: Started[] = [];
  const publish = () =>
    writePrivate(
      at.running,
      JSON.stringify([{ ...launcher, maintenance: unwatch ? maintenance : undefined }, ...known]),
    );
  const save = async (programs: readonly Started[]) => {
    known = await Promise.all(programs.map(async (each) => ({ ...each, since: await startedAt(each.pid) })));
    publish();
    // No program begins before it is on record here, and no migration before the update knows of it.
    if (programs.some(({ name }) => name === jobs.migration.name)) await system.progress?.("migrating");
  };
  const hold = () => readAdditionHold(at);
  let unpublished = false;
  const show = (next: ProjectAdditions) => {
    try {
      boot.added.show(next);
      unpublished = false;
    } catch (error) {
      if (!unpublished) console.error(`Cannot publish readiness: ${error instanceof Error ? error.message : error}`);
      unpublished = true;
    }
  };
  const poll =
    system.poll ??
    ((look: () => void) => {
      const timer = setInterval(look, 250);
      return () => clearInterval(timer);
    });
  /** Without a queue nothing is ever busy, but maintenance goes on only once its own hold is acknowledged. */
  const refuseAdditions = () => {
    const look = () => {
      try {
        const current = hold();
        show(
          current
            ? { open: false, because: "maintenance", busy: false, holdSince: current.since }
            : { open: false, because: "restart_needed" },
        );
      } catch {
        show({ open: false, because: "maintenance" });
      }
    };
    const end = poll(look);
    stop.signal.addEventListener("abort", end, { once: true });
    look();
  };
  /** Takes projects that are asked for while the factory runs. Only a full start has the login for their setup. */
  const takeAdditions = async (programs: Projects) => {
    const { added } = boot;
    const owner = await deviceLogins(at.logins, fileSecretStore).owner();
    if (!owner) throw new Error("There is no login.");
    if (stop.signal.aborted) return;
    const queue = additions({
      folder: requestFolder(at),
      projectsFolder: join(at.home, "projects"),
      instanceId: owner.instanceId,
      signal: stop.signal,
      hold,
      until: closesAt,
      ...(system.now && { now: system.now }),
      report: say,
      effects: additionEffects({
        home: at.home,
        folder: requestFolder(at),
        ...(system.inventory && { lookup: system.inventory }),
        jobs,
        added,
        programs,
        read: async (draft) => (await readLocal(at, env, draft, system.packs)).projects,
        record: (all, selected) => bind(all).save(selected, boot.hasDependencyHold()),
        unchanged,
        rehearse,
        say,
      }),
    });
    const look = async () => {
      if (stop.signal.aborted) return;
      show(queue.status());
      await queue.poll();
      show(queue.status());
    };
    const timer = setInterval(() => {
      adding = look();
    }, 250);
    stop.signal.addEventListener("abort", () => clearInterval(timer), { once: true });
    await look();
  };
  let adding: Promise<void> | undefined;
  let restarting: ReturnType<typeof restarts> | undefined;
  let ready = false;
  const tellClosed = () => void system.progress?.({ closed: boot.closed() });
  // Under the start lock, after the previous API has ended and before the next one starts.
  const version = join(at.data, "new-version.json");
  rmSync(`${version}.writing`, { force: true });
  let pending: (() => boolean) | undefined;
  let retry: (() => void) | undefined;
  const saveResult = () => {
    // A changed choice also ends the retry. Only a write error leaves the result pending.
    pending?.();
    pending = undefined;
    retry?.();
    retry = undefined;
  };
  const checkVersion = async () => {
    if (update || stop.signal.aborted) return;
    if (pending) saveResult();
    const due = readVersion(version);
    if (due?.state !== "due") return;
    const updating = transition(due, { type: "began" });
    if (!replaceVersion(version, due, updating)) return;
    const args = ["deploy/local/factory.ts", "update", due.available, "--hand-back"];
    let result: Ended;
    try {
      update = (system.startUpdate ?? startUpdate)(args, from.root, original, ownerStop);
      result = await update.ended;
    } catch (error) {
      result = { code: 1, said: error instanceof Error ? error.message : String(error) };
    }
    // Once stopped, the next start decides from the version it finds.
    if (stop.signal.aborted) return;
    update = undefined;
    const reason = result.said || `The update ended with exit code ${result.code}.`;
    const next = transition(updating, result.code ? { type: "refused", reason } : { type: "included" });
    pending = () => replaceVersion(version, updating, next);
    saveResult();
    // The choice can have become due again before the command ended.
    look();
  };
  const look = () =>
    void checkVersion().catch((error: unknown) => {
      if (retry || stop.signal.aborted) return;
      if (pending) retry = poll(() => look());
      say(`Could not save the factory version choice. Check the data folder. ${String(error)}`);
    });
  const endWatch = watchIncident(at, ownerStop, system.watch);
  try {
    publish();
    await supervise(
      {
        programs: boot.programs,
        onProjectFailure: trial === "candidate" ? () => false : boot.onProjectFailure,
        signal: stop.signal,
        report: say,
        running: save,
        continueStartup,
        onStopping: async () => {
          unwatch?.();
          if (!ready && !stop.signal.aborted) ownerStop();
          else stop.abort();
          try {
            boot.clear();
          } finally {
            // The step under way ends with its program. What it writes on this machine is written whole.
            await adding;
            await restarting?.settled();
          }
        },
        onReady: (without, off, programs) => {
          if (maintenance) cancelResume(at);
          if (maintenance && !off.includes("recovery check")) {
            unwatch = acceptPause(at, maintenance, stop, system.watch);
            publish();
          }
          ready = true;
          // Apart from the queue, so that a slow start of one project holds up nothing that is asked for another.
          // An update has to see that its trial fails.
          if (!trial) {
            boot.added.restart();
            restarting = restarts({
              added: boot.added,
              programs,
              unchanged,
              awaitsCommand: (id) => existsSync(join(requestFolder(at), `${id}.control.json`)),
              signal: stop.signal,
              say,
            });
            stop.signal.addEventListener("abort", poll(restarting.look), { once: true });
          }
          if (trial || resume || boot.apiOnly()) refuseAdditions();
          else
            adding = takeAdditions(programs).catch((error) => {
              say(`This start takes no new projects. ${error instanceof Error ? error.message : ""}`);
              if (!stop.signal.aborted) refuseAdditions();
            });
          tellClosed();
          if (machine.checkout && !trial) {
            const end = (system.watch ?? watchPath)(version, look);
            stop.signal.addEventListener("abort", end, { once: true });
            stop.signal.addEventListener("abort", () => retry?.(), { once: true });
            look();
          }
          if (boot.apiOnly()) {
            say(
              `\nThe factory runs for reads and recovery. API: http://${LOOPBACK}:${own.api}. Stop it with Ctrl-C.\n`,
            );
            return;
          }
          if (off.includes("recovery check")) without = "proxy, runner and worker";
          else if (off.includes("runner")) without = without ? `runner and ${without}` : "runner";
          say(
            `\n${without ? `The factory runs without its ${without}, for the reason above` : boot.status()}. ` +
              `API: http://${LOOPBACK}:${own.api}. Stop it with Ctrl-C.\n` +
              `${boardStatus(logins.board, own.board, off)}\n`,
          );
          if (kind === "start" && !trial) {
            const canAsk = process.stdin.isTTY && process.stdout.isTTY && !boot.added.missing().length;
            const answer = canAsk ? (question: string) => askLine(question, stop.signal) : undefined;
            void (system.tickets ?? startTickets)(at, env, REPOSITORY, system.run, answer, say).then(
              (problem) => problem && say(problem),
            );
          }
        },
      },
      system.supervisor,
    );
    say("The factory is stopped.");
    requireClear(at);
  } finally {
    endWatch();
    // A restart request that could not be removed must never count as a clean pause.
    if (!cancellationFailed) writePrivate(at.running, "[]");
  }
  if (!update) return 0;
  _held?.close();
  const { code } = await update.ended;
  if (code || interrupted) return code || 1;
  const execve = system.execve ?? process.execve;
  if (!execve) throw new Refused("Restarting the factory needs Node.js with process.execve support.");
  // The PID survives execve, the manual update's IPC channel does not.
  const clean = { ...original };
  delete clean[FILTERED];
  delete clean.NODE_CHANNEL_FD;
  delete clean.NODE_CHANNEL_SERIALIZATION_MODE;
  const args = [process.execPath, join(from.root, "deploy/local/factory.ts"), "up"];
  if (newestBoard) args.push("--newest-board");
  execve(process.execPath, args, clean);
  return 0;
}

/** Ends the board of a running factory. Its supervisor then starts it again. */
export async function endBoard(
  at: Places,
  system = { startOf, commandStart, exists },
  stop = (pid: number) => {
    process.kill(pid, "SIGTERM");
  },
) {
  const running = await leftOver(at, undefined, system);
  const board = running.find(({ name }) => name === "board");
  if (!board || !(await Promise.all(running.map((entry) => liveLauncher(entry, system.startOf)))).includes(true))
    return false;
  stop(board.pid);
  return true;
}

/** The board's own program makes the code, whether the factory runs or not. */
export async function boardCommand(
  at: Places,
  env: NodeJS.ProcessEnv,
  args: string[],
  end = endBoard,
  run = ask,
  system?: Parameters<typeof leftOver>[2],
  contractFile?: string,
): Promise<string> {
  const problem = folderProblem(at.home);
  if (problem !== undefined) throw new Error(problem);
  if (args[0] === "install" && args.length <= 2)
    return installBoard(at.home, args[1], env.FACTORY_BOARD_APP ? undefined : () => end(at), contractFile);
  if (args.length) throw new Error("Usage: pnpm factory:board [install [version]]");
  const board = findBoard(at.home, env, contractFile);
  if ("problem" in board) throw new Error(board.problem);
  const settings = { ...pick(env, PLAIN), ...forBoard(at, addresses(env)) };
  const said = await run(process.execPath, [board.program, "code"], settings);
  if (!said)
    throw new Error(`No code can be made in ${join(at.home, "board")}. Only you may be able to open that folder.`);
  // Another program can hold the board's address in the meantime, and would get the code.
  return (await leftOver(at, undefined, system)).some(({ name }) => name === "board")
    ? said
    : `${said}\nThe board doesn't run now. Enter the code only once pnpm factory:up has named the board's address.`;
}

/**
 * A setting must not change between a backup and a rollback to it. The launcher holds the lock while the factory runs,
 * and no backup can begin before it gives the lock back. Its API starts only after the migrations and the setup.
 */
async function lockSettings(at: Places, system?: Parameters<typeof leftOver>[2]) {
  try {
    const lock = onlyStart(at);
    if (!(await leftOver(at, undefined, system)).some(({ group }) => group)) return lock;
    lock.close();
    throw new Error("The command of a killed backup still runs");
  } catch {
    if ((await leftOver(at, undefined, system)).some(({ name }) => name === "API")) return undefined;
    throw new Refused(
      "The factory is being started, updated or backed up. Nothing was changed. Try again when that has ended.",
    );
  }
}

export async function outsideWork(
  at: Places,
  stack: Stack,
  projects: { projectId: ProjectId }[],
  inspect?: typeof import("../../packages/platform/temporal/src/inspection.ts").inspectTemporal,
  neverStarted: (projectId: ProjectId) => boolean = () => false,
) {
  const found: string[] = [];
  for (const { projectId } of projects) {
    if (!(await hostClean(join(at.data, projectId, "host")))) found.push(`${projectId} host cleanup`);
  }
  if (found.length || !projects.length) return found;
  inspect ??= (await import("../../packages/platform/temporal/src/inspection.ts")).inspectTemporal;
  const signal = AbortSignal.timeout(30_000);
  const inspected = await inspect(`127.0.0.1:${stack.temporalPort}`, projects, {
    limit: { signal, deadline: Date.now() + 30_000 },
  });
  if (inspected.length !== projects.length) throw new Refused("Cannot inspect workflows.");
  for (const project of inspected) {
    if (project.state === "missing_namespace" && neverStarted(project.projectId)) continue;
    if (project.state !== "registered") throw new Refused(`Cannot inspect workflows for ${project.projectId}.`);
    if (project.running.length) found.push(`${project.projectId} running workflows: ${project.running.length}`);
  }
  return found;
}

/** The operator needs the database even while the services are stopped or a project file is missing. */
export async function runProject(
  args: readonly string[],
  at: Places,
  env: NodeJS.ProcessEnv,
  program = join(import.meta.dirname, "../../apps/api/src/main.ts"),
  inspect?: typeof import("../../packages/platform/temporal/src/inspection.ts").inspectTemporal,
  system: {
    run?: typeof ask;
    launch?: (
      file: string,
      args: string[],
      options: { stdio: "inherit"; env: NodeJS.ProcessEnv },
    ) => { status: number | null };
    image?: typeof imageFor;
    processes?: Parameters<typeof leftOver>[2];
    docker?: StartSystem["docker"];
    previousStart?: typeof previousStart;
    archive?: typeof import("../../apps/api/src/bindings/project-archive.ts").archiveCommand;
    say?: (line: string) => void;
  } = {},
) {
  const recheck =
    args[0] === "recheck" &&
    (args.length === 3 || (args.length === 5 && (args[3] === "accept" || args[3] === "by-hand")));
  const abandon = args[0] === "abandon" && args.length === 2;
  const settings = args[0] === "settings" && (args[1] === "explain" || args[1] === "history") && args.length === 4;
  const length = args.at(-2) === "--yes" ? args.length - 2 : args.length;
  const add =
    args[0] === "settings" && args[1] === "add" && (length === 5 || (length === 7 && args[5] === "--command-id"));
  const questions =
    args[0] === "settings" &&
    args[1] === "allow-questions" &&
    (length === 4 || (length === 6 && args[4] === "--command-id"));
  const archive = args[0] === "archive";
  // Reading the place takes only the project. The command itself checks the words of a move.
  const place = args[0] === "place" && args.length >= 2;
  const moves = place && args.length > 2;
  if (
    !recheck &&
    !abandon &&
    !settings &&
    !add &&
    !questions &&
    !archive &&
    !place &&
    (args.length !== 1 || (args[0] !== "inventory" && args[0] !== "idle"))
  )
    throw new Error(
      "Use factory.ts project inventory, idle, abandon <project UUID>, archive <project UUID> [--command-id <id>] [--yes <digest>], recheck <project UUID> <operation> [accept|by-hand <commit>], place <project UUID> [sandbox|mac [--readable <path>]... [--install|--build|--test <command>]...] [--command-id <id>] [--yes <digest>], settings explain|history <project UUID> <settings key> or settings add <project UUID> policy.protected_paths <path> [--command-id <id>] [--yes <digest>] or settings allow-questions <project UUID> <revision> [--command-id <id>] [--yes <digest>].",
    );
  const problem = folderProblem(at.home);
  if (problem) throw new Error(problem);
  const { FACTORY_TOKEN, ...stackEnv } = env;
  if (!FACTORY_TOKEN) throw new Error("Set FACTORY_TOKEN to the owner's terminal login.");
  using _held = archive
    ? onlyStart(at)
    : add || questions || moves
      ? await lockSettings(at, system.processes)
      : undefined;
  if (archive) {
    const found = await (system.previousStart ?? previousStart)(at, stackEnv, "stopped");
    if (found.length) throw new Refused(`Stop the factory before archiving. ${found.join("\n")}`);
  }
  const choice = selected(at, stackEnv, undefined, system.docker);
  at = choice.at;
  const config = choice.config ?? (await stackCommand(system.run ?? ask, choice.env, "config", "--format", "json"));
  if (!config) throw new Error("Could not read the local stack's settings.");
  const stack = readStack(config);
  // An unreadable project file must not hide a setting, but nothing is allowed without it.
  const local =
    archive || add || questions || place || args[1] === "explain"
      ? await readLocal(at, stackEnv).catch((error: unknown) => {
          if (archive || add || questions || place) throw error;
        })
      : undefined;
  const file = local?.projects.find(({ projectId }) => projectId === args[archive || place ? 1 : 2])?.file;
  if (questions && !file) throw new Refused(`No project file names ${args[2]}.`);
  if (place && !file) throw new Refused(`No project file names ${args[1]}.`);
  if (archive) {
    const projectId = args[1];
    if (!validateProjectId(projectId) || !uuid(projectId)) throw new Refused("Use project archive <project UUID>.");
    if (choice.pair) {
      if (restartRequested(at, choice.pair)) throw new Refused("Resume the previous maintenance stop first.");
      const running =
        stackState(config, await stackCommand(system.run ?? ask, choice.env, "ps", "--format", "json")) === "up";
      verifiedStorage(at, config, choice.env, running ? "running" : "inspection", system.docker);
    }
    const pending = await outsideWork(at, stack, [{ projectId }], inspect);
    if (pending.length) throw new Refused(`Cannot archive with ${pending.join(", ")}.`);
    // The process that writes the archive also holds the lock, even if the terminal disconnects.
    const archiveCommand =
      system.archive ?? (await import("../../apps/api/src/bindings/project-archive.ts")).archiveCommand;
    const { setupMessage } = await import("../../apps/api/src/bindings/projects.ts");
    try {
      (system.say ?? console.log)(
        await archiveCommand(args.slice(1), {
          ...(file && { FACTORY_PROJECT_FILE: file }),
          ...databaseEnv(at, stack),
          FACTORY_LOGIN_ROOT: at.logins,
          FACTORY_TOKEN,
        }),
      );
      return 0;
    } catch (error) {
      throw new Refused(setupMessage(error));
    }
  }
  if (recheck) {
    requireClear(at);
    if (choice.config) verifiedStorage(at, config, choice.env, "recheck", system.docker);
  }
  const command = recheck ? [join(import.meta.dirname, "recheck.ts"), ...args.slice(1)] : [program, "project", ...args];
  const defaults =
    args[1] === "explain" || add || questions
      ? {
          FACTORY_DATA_ROOT: at.data,
          FACTORY_SANDBOX_IMAGE: (await (system.image ?? imageFor)(stackEnv, "look")).image,
        }
      : {};
  const result = (system.launch ?? spawnSync)(process.execPath, command, {
    stdio: "inherit",
    env: {
      ...pick(env, PLAIN),
      ...databaseEnv(at, stack),
      ...defaults,
      ...(recheck && ownEnv(at)),
      ...(file && { FACTORY_PROJECT_FILE: file }),
      ...(abandon && { FACTORY_INSTANCE_ID: INSTANCE_ID }),
      ...(place && {
        FACTORY_OWN_ROOT: ownEnv(at).FACTORY_OWN_ROOT,
        ...openPort(testPortOf(factoryPorts(addresses(stackEnv), stack))),
      }),
      FACTORY_LOGIN_ROOT: at.logins,
      FACTORY_TOKEN,
    },
  });
  return result.status ?? 1;
}

async function localOwnerWork(
  [itemId, commandId, project, ...extra]: readonly string[],
  env: NodeJS.ProcessEnv,
  system: StartSystem,
  returning?: "done" | { folder: string },
  mcpToken?: string,
) {
  const at = places(undefined, env);
  if (
    !itemId ||
    !commandId ||
    extra.length ||
    (!mcpToken && (!env.FACTORY_TOKEN || env.FACTORY_TOKEN_FILE !== undefined))
  )
    throw new Refused("Use this command with the owner's terminal login.");
  const problem = folderProblem(at.home);
  if (problem) throw new Refused(problem);
  const own = addresses(env);
  if (env.FACTORY_API_URL && env.FACTORY_API_URL !== `http://${LOOPBACK}:${own.api}`)
    throw new Refused("Use this command on the machine that runs the local factory.");
  const { ownerLogin, SetupProblem } = await import("../../apps/api/src/bindings/project-operator.ts");
  const login = { FACTORY_TOKEN: mcpToken ?? env.FACTORY_TOKEN, FACTORY_LOGIN_ROOT: at.logins };
  if (mcpToken) {
    const { mcpReturnLogin } = await import("../../apps/api/src/bindings/return-work.ts");
    await mcpReturnLogin(login);
  } else {
    const owner = await ownerLogin(login).catch(() => undefined);
    if (owner?.channel !== "api" && owner?.channel !== "cli") throw new Refused("Use the owner's terminal login.");
  }
  using _held = returning ? undefined : onlyStart(at);
  if (
    !returning &&
    (await previousStart(at, env, "stopped", true, system.processes && { ...priorSystem, ...system.processes })).length
  )
    throw new Refused("Cannot verify that the factory and its previous programs have stopped.");
  const choice = selected(at, forStack(env), undefined, system.docker);
  const run = system.run ?? ask;
  const compose = (...args: string[]) => stackCommand(run, choice.env, ...args);
  const config = await compose("config", "--format", "json");
  if (!config) throw new Refused("Cannot read the local stack settings. Check Docker Compose.");
  const state = stackState(config, await compose("ps", "--format", "json"));
  const temporary = state === "down";
  if (returning && state !== "up") throw new Refused("Start the local factory before returning the item.");
  let saved: ReturnType<typeof verifiedStorage>;
  try {
    const storage = state === "up" ? "running" : state === "down" ? "down" : "inspection";
    saved = verifiedStorage(choice.at, config, choice.env, storage, system.docker);
  } catch {
    throw new Refused(
      "Cannot verify the data and stack from the last successful setup. Check their disks and settings.",
    );
  }
  const projects = saved.projectId.split(",");
  const chosen = project ?? (projects.length === 1 ? projects[0] : undefined);
  if (!chosen || !projects.includes(chosen))
    throw new Refused(
      returning
        ? "Pass the project ID as the last argument to return-work."
        : "Select a project from the last successful start with --project.",
    );
  const stack = readStack(config);
  if (choice.pair && restartRequested(at, choice.pair))
    throw new Refused("Resume the previous maintenance stop before using this command.");
  if (!returning) {
    const sandboxes = await run(
      "docker",
      ["ps", "-q", "--filter", "label=factory.run_id", "--filter", `label=factory.project_id=${chosen}`],
      forDocker(env),
    );
    if (sandboxes !== "") throw new Refused("Cannot verify that the previous sandboxes have stopped. Check Docker.");
  }
  try {
    if (temporary) {
      if (
        (await compose("up", "-d", "--wait", "--wait-timeout", "20", "--no-deps", "postgres", "temporal")) === undefined
      )
        throw new Refused("Cannot open the local storage services. Check PostgreSQL and Temporal.");
      verifiedStorage(choice.at, config, choice.env, "inspection", system.docker);
    }
    const local = {
      ...login,
      ...ownEnv(choice.at),
      ...databaseEnv(choice.at, stack),
      FACTORY_DATA_ROOT: choice.at.data,
      TEMPORAL_ADDRESS: `${LOOPBACK}:${stack.temporalPort}`,
    };
    if (returning) {
      const { returnWork } = await import("../../apps/api/src/bindings/return-work.ts");
      return await returnWork(
        { itemId, commandId, project: chosen, source: returning },
        local,
        (args, env) => run("git", args, env, true),
        mcpToken !== undefined,
      );
    }
    const { offlineTakeover } = await import("../../apps/api/src/bindings/offline-takeover.ts");
    return await offlineTakeover({ itemId, commandId, project: chosen }, at.home, local);
  } catch (error) {
    if (error instanceof SetupProblem || error instanceof Refused) throw error;
    if (returning) throw new Refused("Could not confirm the return. Check the item status and local factory storage.");
    throw new Refused(
      "Could not confirm the takeover. Check local storage and the takeovers directory, then repeat the command while the factory is stopped.",
    );
  } finally {
    if (temporary && (await compose("stop", "temporal", "postgres")) === undefined)
      (system.output ?? console).error("Could not stop the temporary storage services. Check Docker Compose.");
  }
}

async function connectMcp(args: string[], env: NodeJS.ProcessEnv, system: StartSystem, say: (line: string) => void) {
  const [client, name, grant, ...extra] = args;
  if (
    (client !== "claude" && client !== "codex" && client !== "config") ||
    !name ||
    !/^[A-Za-z0-9][A-Za-z0-9_-]{0,39}$/.test(name) ||
    (grant !== undefined && grant !== "--takeover") ||
    extra.length
  )
    throw new Refused("Use factory mcp connect <claude|codex|config> <name> [--takeover].");

  const at = places(undefined, env);
  const problem = folderProblem(at.home);
  if (problem) throw new Refused(problem);
  const command = installed(env, "factory");
  if (!command) throw new Refused("Put the installed factory on PATH and retry.");
  const program = client === "config" ? undefined : installed(env, client);
  if (client !== "config" && !program)
    throw new Refused(`Put ${client} on PATH and retry, or use factory mcp connect config to print the configuration.`);

  const port = String(addresses(env).api);
  const file = join(at.home, `mcp-${name}.login`);
  const settings = { FACTORY_HOME: at.home, FACTORY_PORT: port, FACTORY_TOKEN_FILE: file };
  const { environmentBinding } = await import("../../apps/cli/src/index.ts");
  const { operator, operatorError } = await import("../../apps/api/src/bindings/logins.ts");
  let token: string;
  try {
    token = environmentBinding({
      ...env,
      FACTORY_HOME: at.home,
      ...(env.FACTORY_TOKEN !== undefined || env.FACTORY_TOKEN_FILE !== undefined
        ? { FACTORY_API_URL: `http://${LOOPBACK}:${port}` }
        : {}),
    }).token;
  } catch {
    throw new Refused("Start the local factory or set FACTORY_TOKEN to the owner's terminal login, then retry.");
  }
  let credential = "";
  try {
    await operator(["login", "create", name, grant === "--takeover" ? "--mcp-takeover" : "--mcp"], {
      env: { FACTORY_LOGIN_ROOT: at.logins },
      token,
      write: (text) => {
        credential = text;
      },
    });
  } catch (error) {
    throw new Refused(operatorError(error));
  }
  try {
    writePrivate(file, credential);
  } catch {
    throw new Refused("Could not save the MCP login file. Check local factory storage and rerun the same command.");
  }

  if (!program) {
    say(JSON.stringify({ mcpServers: { [name]: { command, args: ["mcp"], env: settings } } }, null, 2));
    return;
  }
  const flags = Object.entries(settings).flatMap(([key, value]) => ["--env", `${key}=${value}`]);
  const registration =
    client === "claude"
      ? ["mcp", "add", "--scope", "user", "--transport", "stdio", name, ...flags]
      : ["mcp", "add", name, ...flags];
  const result = await (system.run ?? ask)(program, [...registration, "--", command, "mcp"], {
    ...forProgram(env),
    ...pick(env, ["CLAUDE_CONFIG_DIR", "CODEX_HOME", "XDG_CONFIG_HOME"]),
  });
  const retry = `factory mcp connect config ${name}${grant ? " --takeover" : ""}`;
  if (result === undefined)
    throw new Refused(`Could not register ${name} with ${client}. Check its MCP settings or run ${retry}.`);
  say(`Connected ${name} to ${client} with ${grant ? "takeover" : "read-only"} access.`);
}

export async function factoryCommand(
  args: string[],
  env: NodeJS.ProcessEnv,
  system: StartSystem = {},
): Promise<number> {
  const output = system.output ?? console;
  const [command, ...rest] = args;
  const options =
    command === "up" && new Set(rest).size === rest.length && rest.every((option) => option === "--newest-board");
  const newestBoard = options && rest.includes("--newest-board");
  const resume = command === "resume";
  const temporary = resume && rest.length === 1 && rest[0] === "--maintenance";
  try {
    if (command === "project")
      return await runProject(rest, places(undefined, env), env, undefined, system.inspect, {
        ...system.project,
        say: output.log,
      });
    else if (command === "take-over") output.log(JSON.stringify(await localOwnerWork(rest, env, system)));
    else if (command === "return-work") {
      const [item, mode, project, ...extra] = rest;
      if (!item || !mode || extra.length)
        throw new Refused("Use return-work <item> <absolute-folder> [project] or return-work <item> --done [project].");
      const source = mode === "--done" ? "done" : { folder: mode };
      output.log(
        JSON.stringify(await localOwnerWork([item, randomUUID(), ...(project ? [project] : [])], env, system, source)),
      );
    } else if (command === "mcp" && rest[0] === "connect") {
      await connectMcp(rest.slice(1), env, system, output.log);
    } else if (command === "mcp" && rest.length === 0) {
      const { serveTicketTools } = await import("../../apps/cli/src/mcp.ts");
      const local = { ...env, FACTORY_API_URL: `http://${LOOPBACK}:${addresses(env).api}` };
      serveTicketTools(local, {
        async returnWork({ itemId, project, folder }, token) {
          const { SetupProblem } = await import("../../apps/api/src/bindings/project-operator.ts");
          try {
            return await localOwnerWork(
              [itemId, randomUUID(), ...(project ? [project] : [])],
              local,
              system,
              { folder },
              token,
            );
          } catch (error) {
            if (error instanceof SetupProblem || error instanceof Refused)
              return { code: "return_refused", message: error.message };
            throw error;
          }
        },
      });
    } else if (command === "update") return await updateCommand(rest, env);
    else if (command === "own") output.log(await ownCommand(rest, places(undefined, env).home));
    else if (command === "board")
      output.log(
        await boardCommand(
          places(undefined, env),
          env,
          rest,
          undefined,
          system.run,
          system.processes,
          system.boardContractFile,
        ),
      );
    else if (command === "connector") {
      const refused = testVariables(env);
      if (refused.length > 0) throw new Error(refused.join("\n"));
      output.log(await connectorCommand(rest, env, await machineConnectors(places(undefined, env).home, output.error)));
    } else if (
      (!options && !temporary && rest.length > 0) ||
      !["up", "resume", "recovery", "secrets"].includes(command ?? "")
    )
      throw new Error(
        "Usage: factory.ts up [--newest-board]|update|resume|recovery|secrets|board [install [version]]|connector list [--json]|project|mcp|return-work <item> <absolute-folder>|--done [project]",
      );
    else if (command === "secrets") output.log(makeSecrets(places(undefined, env)));
    else if (command === "recovery") {
      const at = places(undefined, env);
      const problem = folderProblem(at.home);
      if (problem) throw new Error(problem);
      const running = await leftOver(at, undefined, system.processes);
      output.log("Local programs:", running.map(({ name }) => name).join(", ") || "none confirmed");
      const { env: selectedEnv } = selected(at, env, undefined, system.docker);
      const config = await stackCommand(system.run ?? ask, selectedEnv, "config", "--format", "json");
      if (!config) throw new Error("Cannot read the stack settings.");
      const result = await localReport(at, config, readStack(config), selectedEnv, {
        ...system.recovery,
        ...(system.docker && { docker: system.docker }),
        say: output.log,
      });
      if (result.state !== "consistent") return 1;
    } else
      return await up(
        places(undefined, env),
        env,
        undefined,
        temporary ? "maintenance" : resume ? "resume" : "start",
        newestBoard,
        system,
      );
  } catch (error) {
    if (command === "recovery") output.error("Recovery check: incomplete.");
    output.error(error instanceof Error ? error.message : String(error));
    return 1;
  }
  return 0;
}

// Replace the process before taking locks. Deleting variables in place can leave the original environment visible.
/** Says that this process has restarted itself already: it holds its ID, which a restart keeps and no parent shares.
 * Whoever forges it on purpose only keeps their own variables: the list is not a guard against the person who starts the factory. */
export const FILTERED = "FACTORY_ENV_FILTERED";

export async function restartEnvironment(command: string | undefined, env: NodeJS.ProcessEnv, run = ask) {
  // Once only, and by the mark alone: a system adds variables of its own to every new process, so comparing what is
  // there with what was kept would restart it forever.
  if ((command !== "up" && command !== "resume") || env[FILTERED] === String(process.pid)) return;
  const stack = forStack(env);
  const clean: Record<string, string> = {
    ...stack,
    ...pick(env, [
      "HTTP_PROXY",
      "HTTPS_PROXY",
      "NO_PROXY",
      "http_proxy",
      "https_proxy",
      "no_proxy",
      "NODE_USE_ENV_PROXY",
      "NODE_EXTRA_CA_CERTS",
      "NODE_USE_SYSTEM_CA",
      "GH_CONFIG_DIR",
      "XDG_CONFIG_HOME",
      "SSH_AUTH_SOCK",
      "FACTORY_PORT",
      "FACTORY_ALLOWED_HOSTS",
      "FACTORY_BOARD_APP",
      "FACTORY_CODEX_PROGRAM",
      "FACTORY_AGY_PROGRAM",
      "FACTORY_LINEAR_PLUGIN",
      "FACTORY_SANDBOX_IMAGE",
      "FACTORY_TELEMETRY",
    ]),
  };
  // Keep the startup refusal for test switches without carrying their values.
  for (const name of TEST_VARIABLES) if (env[name] !== undefined) clean[name] = "";
  clean[FILTERED] = String(process.pid);
  if (env.COMPOSE_PROJECT_NAME === undefined) {
    const config = await stackCommand(run, env, "config", "--format", "json");
    const name = config && JSON.parse(config).name;
    if (typeof name !== "string" || !name) throw new Error("Cannot determine the local Compose project.");
    clean.COMPOSE_PROJECT_NAME = name;
  }
  return clean;
}

if (import.meta.main) {
  // Only an update starts the factory with a channel. It gives a clean environment itself, because the channel doesn't
  // outlive a replaced process. Only a trial stops when the update disconnects.
  const send = process.send?.bind(process);
  const clean = send
    ? undefined
    : await restartEnvironment(process.argv[2], process.env).catch(() => {
        console.error("Cannot determine the local Compose project. Check Docker Compose and the stack settings.");
        process.exit(1);
      });
  if (clean) {
    if (!process.execve) throw new Error("Starting the factory needs Node.js with process.execve support.");
    process.execve(process.execPath, process.argv, clean);
  }
  delete process.env[FILTERED];
  process.exitCode = await factoryCommand(
    process.argv.slice(2),
    process.env,
    send ? { progress: (step) => new Promise((sent) => void send(step, () => sent())) } : {},
  );
}
