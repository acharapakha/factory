// `pnpm factory:up` starts the whole factory on this machine and stops it on Ctrl-C.
// `pnpm factory:secrets` makes the private folder for its passwords and keys.

import { execFile } from "node:child_process";
import { randomBytes } from "node:crypto";
import {
  chmodSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { createServer } from "node:net";
import { homedir } from "node:os";
import { isAbsolute, join, relative } from "node:path";
import { type Program, supervise } from "./supervisor.ts";

const REPOSITORY = realpathSync(join(import.meta.dirname, "../.."));
const LOOPBACK = "127.0.0.1";
/** Not 8080: the local stack has its Temporal page there. */
const API_PORT = 8090;
/** The factory's tools for agents, and the answers for the runner. */
const TOOLS_PORT = 8091;
const RUNNER_PORT = 8092;
/** Scheduling and the runner must name this machine alike, or a run waits for a host that never answers. */
const HOST_ID = "local";
const INSTANCE_ID = "local";
const SELF = "factory:up";
const PROXY = "factory-proxy";
const PROXY_IMAGE = "node:26-trixie-slim@sha256:a74d637856659a6f5bb7e8e815a0c9c0be1901711ae0d0279c1e8a53e8d0c27e";

type Env = Readonly<Record<string, string>>;
/** Where the factory keeps what must outlive a start. Everything is under one folder outside the repository. */
export interface Places {
  readonly home: string;
  readonly secrets: string;
  readonly logins: string;
  readonly proxy: string;
  /** What the runner reads: its key for the API and the address of the Claude account. */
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
  readonly passwords: Readonly<Record<string, string>>;
}

export function places(home = join(realpathSync(homedir()), ".factory")): Places {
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
const accountFile = ({ runner }: Places) => join(runner, "account");
const proxyIdFile = ({ home }: Places) => join(home, "proxy.id");

/** What a project needs on this machine. */
export interface Machine {
  readonly project: string;
  readonly dockerSocket: string;
  readonly image: string;
  readonly scanner: string;
  readonly claudeProgram: string;
}
/** What only the owner can say about a project's runs. It must be what the project was set up with. */
const CHOICES = ["FACTORY_PROFILE_ID", "FACTORY_CLAUDE_MODEL", "FACTORY_CLAUDE_EFFORT"];

const pick = (env: NodeJS.ProcessEnv, names: readonly string[]): Env =>
  Object.fromEntries(names.flatMap((name) => (env[name] === undefined ? [] : [[name, env[name]]])));
/** What every program gets of the caller's environment. */
const PLAIN = ["HOME", "LANG", "LOGNAME", "PATH", "TMPDIR", "TZ", "USER"];
const forDocker = (env: NodeJS.ProcessEnv): Env =>
  pick(env, [...PLAIN, ...Object.keys(env).filter((name) => name.startsWith("DOCKER_"))]);
/** The stack takes its settings from the caller's variables, as `pnpm stack:up` does. */
const forStack = (env: NodeJS.ProcessEnv): Env => pick(env, Object.keys(env));

/** Everything the factory consists of, in the order in which it starts. */
export function plan(
  at: Places,
  stack: Stack,
  machine: Machine | undefined,
  env: NodeJS.ProcessEnv,
  stackRuns: boolean,
): Program[] {
  const { secrets, logins, proxy, runner, data } = at;
  const cwd = REPOSITORY;
  const plain = pick(env, PLAIN);
  const node = process.execPath;
  const database = {
    PGHOST: LOOPBACK,
    PGPORT: String(stack.postgresPort),
    PGDATABASE: stack.database,
    FACTORY_SECRETS_ROOT: secrets,
  };
  const script = join(REPOSITORY, "deploy/local/stack.sh");
  const mount = (from: string, to: string) => ["--mount", `type=bind,src=${from},dst=${to},readonly`];
  const base: Program[] = [
    {
      name: "local stack",
      command: [script, "up"],
      // A stack that ran before the factory keeps running after it.
      ...(stackRuns ? {} : { undo: [script, "down"] as const }),
      cwd,
      env: forStack(env),
      withinMs: 600_000,
    },
    {
      name: "database migration",
      command: [node, "apps/migrate/src/main.ts"],
      cwd,
      env: { ...plain, ...database },
    },
    {
      name: "API",
      command: [node, "apps/api/src/main.ts"],
      cwd,
      env: {
        ...plain,
        FACTORY_API_HOST: LOOPBACK,
        FACTORY_API_PORT: String(API_PORT),
        FACTORY_LOGIN_ROOT: logins,
        FACTORY_SECRETS_ROOT: secrets,
        ...(machine && {
          ...database,
          FACTORY_INSTANCE_ID: INSTANCE_ID,
          FACTORY_PROJECTS: machine.project,
          FACTORY_MCP_PORT: String(TOOLS_PORT),
          FACTORY_RUNNER_PORT: String(RUNNER_PORT),
          FACTORY_SCANNER: machine.scanner,
        }),
      },
      ready: /^Listening on /,
    },
  ];
  if (!machine) return base;
  const temporal = { TEMPORAL_ADDRESS: `${LOOPBACK}:${stack.temporalPort}`, FACTORY_PROJECTS: machine.project };
  return [
    ...base,
    {
      name: "proxy",
      // The charter of the proxy gives these switches. It publishes no port: only containers reach it.
      command: [
        ...[
          "docker",
          "run",
          "--rm",
          "--name",
          PROXY,
          "--cidfile",
          proxyIdFile(at),
          "--user",
          "10001:10001",
          "--read-only",
          "--cap-drop",
          "ALL",
        ],
        ...["--security-opt", "no-new-privileges", "--sysctl", "net.ipv4.ip_forward=0"],
        ...["--memory", "256m", "--pids-limit", "64"],
        ...mount(join(REPOSITORY, "apps/proxy"), "/app"),
        ...mount(proxy, "/settings"),
        ...["--env", "FACTORY_PROXY_SETTINGS=/settings/settings.json", PROXY_IMAGE, "node", "/app/src/main.ts"],
      ] as [string, ...string[]],
      cwd,
      env: forDocker(env),
      ready: /"runs":/,
      withinMs: 300_000,
    },
    {
      name: "worker",
      command: [node, "apps/worker/src/main.ts"],
      cwd,
      env: { ...plain, ...temporal },
      ready: /^Worker ready /,
    },
    {
      name: "runner",
      command: [node, "apps/runner/src/main.ts"],
      cwd,
      env: {
        ...plain,
        ...temporal,
        ...pick(env, [...CHOICES, "FACTORY_ALLOWED_HOSTS"]),
        FACTORY_HOST_ID: HOST_ID,
        FACTORY_ACCOUNT_FILE: accountFile(at),
        FACTORY_DATA_ROOT: data,
        FACTORY_DOCKER_SOCKET: machine.dockerSocket,
        FACTORY_MCP_URL: `http://${LOOPBACK}:${TOOLS_PORT}/mcp/v1`,
        FACTORY_PROXY_ID_FILE: proxyIdFile(at),
        FACTORY_PROXY_SETTINGS: join(proxy, "settings.json"),
        FACTORY_RUNNER_KEY_FILE: join(runner, "key"),
        FACTORY_RUNNER_URL: `http://${LOOPBACK}:${RUNNER_PORT}`,
        FACTORY_SANDBOX_IMAGE: machine.image,
        FACTORY_SCANNER: machine.scanner,
      },
      ready: /^Runner ready /,
      // It first checks the Claude program, which can take three minutes.
      withinMs: 300_000,
    },
  ];
}

/** Why this isn't a private folder of this user, or undefined. */
function folderProblem(path: string): string | undefined {
  if (!existsSync(path)) return `there is no folder ${path}. Run: pnpm factory:secrets`;
  const info = lstatSync(path);
  if (!info.isDirectory() || realpathSync(path) !== path) return `${path} must be a real folder, not a link or a file`;
  if (info.uid !== process.getuid?.()) return `${path} belongs to another user`;
  if ((info.mode & 0o7777) !== 0o700) return `other users can open ${path}. Run: chmod 700 '${path}'`;
  return undefined;
}

/** Makes the private folders. It repairs nothing: a folder that exists in another form is a reason to look. */
export function makeSecrets(at: Places): string {
  const { home, secrets, logins, runner, data } = at;
  if (!relative(REPOSITORY, home).startsWith("..")) throw new Error(`${home} is inside the repository`);
  for (const path of [home, secrets, logins, runner, data])
    if (!existsSync(path)) {
      mkdirSync(path, { mode: 0o700 });
      chmodSync(path, 0o700);
    }
  for (const path of [secrets, logins, runner, data]) {
    const problem = folderProblem(path);
    if (problem !== undefined) throw new Error(problem);
  }
  return [
    `The secrets folder is ${secrets}`,
    "",
    "Before the first run, write the e-mail address of the Claude account that this machine is logged in with into",
    `${accountFile(at)} (mode 0600). No output of an agent may contain it.`,
    "",
    "To set up your approval code, run this once in your own terminal, from the repository's folder.",
    "Its output is secret: don't let an agent run it or read it.",
    "",
    `  FACTORY_SECRETS_ROOT='${secrets}' node apps/api/src/main.ts stepup enroll`,
  ].join("\n");
}

/** Writes a file for this user only, whole or not at all. */
function writePrivate(path: string, text: string, mode = 0o600): void {
  if (existsSync(path) && readFileSync(path, "utf8") === text) return;
  writeFileSync(`${path}.new`, text, { mode });
  chmodSync(`${path}.new`, mode);
  renameSync(`${path}.new`, path);
}

/**
 * Puts what the programs read into place: the stack's database passwords, a new key between the runner and the API,
 * and the proxy's empty settings.
 */
export function prepare(at: Places, { passwords }: Pick<Stack, "passwords">): void {
  const { secrets, proxy, runner, data } = at;
  const folder = join(secrets, "postgres");
  for (const path of [folder, join(secrets, "runner"), join(data, "artifacts")])
    if (!existsSync(path)) mkdirSync(path, { mode: 0o700 });
  for (const [role, password] of Object.entries(passwords)) writePrivate(join(folder, role), password);
  const key = randomBytes(32).toString("base64url");
  for (const path of [join(secrets, "runner/key"), join(runner, "key")]) writePrivate(path, key);
  // Docker refuses to start a container over the name file of an earlier one.
  rmSync(proxyIdFile(at), { force: true });
  // The proxy runs as another user in its container and must read this. It holds no secret.
  if (!existsSync(proxy)) mkdirSync(proxy);
  chmodSync(proxy, 0o755);
  writePrivate(join(proxy, "settings.json"), JSON.stringify({ version: 1, runs: [] }), 0o644);
}

function ask(file: string, args: readonly string[], env: Env): Promise<string | undefined> {
  return new Promise((done) => {
    const options = { env, cwd: join(REPOSITORY, "deploy/local"), timeout: 30_000, maxBuffer: 1 << 24 };
    execFile(file, args, options, (error, out) => done(error ? undefined : out.trim()));
  });
}
const compose = (env: NodeJS.ProcessEnv, ...args: string[]) => ask("docker", ["compose", ...args], forStack(env));

const ROLE = /^FACTORY_(\w+)_PASSWORD$/;
/** Reads the stack's resolved settings from Compose, which holds the defaults and applies `.env`. */
export function readStack(config: string): Stack {
  const { services } = JSON.parse(config);
  const port = (service: string) => Number(services[service].ports[0].published);
  const roles: Env = services["postgres-bootstrap"].environment;
  return {
    database: services.postgres.environment.POSTGRES_DB,
    postgresPort: port("postgres"),
    temporalPort: port("temporal"),
    passwords: Object.fromEntries(
      Object.entries(roles).flatMap(([name, password]) => {
        const role = ROLE.exec(name)?.[1]?.toLowerCase();
        return role === undefined ? [] : [[`factory_${role}`, password]];
      }),
    ),
  };
}

const portFree = (port: number) =>
  new Promise<boolean>((done) => {
    const server = createServer();
    server.once("error", () => done(false));
    server.listen(port, LOOPBACK, () => server.close(() => done(true)));
  });

/** A process ID is used again after a while, so the start time belongs to it. */
const startOf = (pid: number) => ask("ps", ["-o", "lstart=", "-p", String(pid)], pick(process.env, ["PATH"]));

type Started = { readonly name: string; readonly pid: number; readonly since?: string | undefined };
async function leftOver({ running }: Places): Promise<Started[]> {
  if (!existsSync(running)) return [];
  const known: Started[] = JSON.parse(readFileSync(running, "utf8"));
  const now = await Promise.all(known.map(({ pid }) => startOf(pid)));
  return known.filter(({ since }, index) => since !== undefined && now[index] === since);
}

/** What this machine has for the runs of a project, or what is missing. */
async function lookAtMachine(at: Places, project: string, env: NodeJS.ProcessEnv): Promise<Machine | string[]> {
  const missing = CHOICES.filter((name) => !env[name]?.trim());
  const found = missing.length > 0 ? [`Set ${missing.join(", ")} to what the project was set up with.`] : [];
  if (!existsSync(accountFile(at)))
    found.push(
      `Write the e-mail address of the Claude account of this machine into ${accountFile(at)}, with mode 0600.`,
    );
  const inspect = ["image", "inspect", "sandbox-base:local", "--format", "{{.Id}}"];
  const built = env.FACTORY_SANDBOX_IMAGE ? undefined : await ask("docker", inspect, forDocker(env));
  const image = env.FACTORY_SANDBOX_IMAGE ?? (built && `sandbox-base@${built}`);
  if (!image) found.push("There is no image sandbox-base:local. Run: images/build.sh");
  const endpoint = await ask(
    "docker",
    ["context", "inspect", "--format", "{{.Endpoints.docker.Host}}"],
    forDocker(env),
  );
  const dockerSocket = /^unix:\/\/(\/.*)$/.exec(endpoint ?? "")?.[1];
  if (!dockerSocket) found.push("Docker must run on this machine, behind a local socket.");
  const programs = (env.PATH ?? "").split(":").map((folder) => join(folder, "claude"));
  const claudeProgram = programs.find((path) => isAbsolute(path) && existsSync(path));
  if (!claudeProgram) found.push("The Claude program is not installed.");
  const fetchScanner = join(REPOSITORY, "packages/platform/scan/scripts/fetch-gitleaks.ts");
  const scanner = await ask(process.execPath, [fetchScanner], pick(env, PLAIN));
  if (!scanner) found.push(`The secret scanner can't be fetched. Run: node ${relative(REPOSITORY, fetchScanner)}`);
  return found.length === 0 && image && dockerSocket && claudeProgram && scanner
    ? { project, dockerSocket, image, scanner, claudeProgram }
    : found;
}

/** Everything that stands in the way of a start, in words that say what to do. */
async function problems(at: Places, projects: readonly string[], env: NodeJS.ProcessEnv): Promise<string[]> {
  const found: string[] = [];
  for (const name of ["FACTORY_CLAUDE_PROGRAM", "FACTORY_TEST_STAND_INS"])
    if (env[name] !== undefined)
      found.push(`Unset ${name}. It is only for tests: the factory uses the installed program.`);
  if (projects.length > 1)
    found.push("FACTORY_PROJECTS names more than one project. This version runs one: name only that one.");
  if (Number(process.versions.node.split(".")[0]) < 26) found.push(`Node ${process.version} is too old. Use Node 26.`);
  const docker = (await ask("docker", ["info", "--format", "{{.ServerVersion}}"], forDocker(env))) !== undefined;
  if (!docker) found.push("Docker does not answer. Start it (on a Mac: OrbStack) and try again.");
  else if ((await compose(env, "version")) === undefined) found.push("Docker has no Compose plugin. Install it.");
  for (const path of [at.secrets, at.logins, at.runner, at.data]) {
    const problem = folderProblem(path);
    if (problem !== undefined) found.push(problem);
  }
  const old = await leftOver(at);
  if (old.length > 0) {
    // The first of them stops the others in order, if it still runs.
    const first = old.filter(({ name }) => name === SELF);
    found.push(
      `An earlier start still runs: ${old.map(({ name, pid }) => `${name} (process ${pid})`).join(", ")}. ` +
        `Stop it with: kill ${(first.length > 0 ? first : old).map(({ pid }) => pid).join(" ")}`,
    );
  }
  for (const port of old.length > 0 ? [] : [API_PORT, ...(projects.length > 0 ? [TOOLS_PORT, RUNNER_PORT] : [])])
    if (!(await portFree(port))) found.push(`Another program uses port ${port}, which the API needs.`);
  if (docker && (await ask("docker", ["ps", "-aq", "--filter", `name=^${PROXY}$`], forDocker(env))))
    found.push(`The proxy's container of an earlier start is still there. Remove it with: docker rm -f ${PROXY}`);
  return found;
}

/** What is not set up yet, but does not stop a start. */
function notes({ secrets, logins }: Places, projects: readonly string[]): string[] {
  const empty = !existsSync(join(logins, "logins"));
  return [
    ...(existsSync(join(secrets, "stepup/owner"))
      ? []
      : ["You have no approval code yet, so nothing can be approved. pnpm factory:secrets says how to make one."]),
    ...(empty
      ? [`No device has a login yet. Run: FACTORY_LOGIN_ROOT='${logins}' node apps/api/src/main.ts login create <name>`]
      : []),
    ...(projects.length > 0
      ? []
      : ["No project is named in FACTORY_PROJECTS, so the proxy, the worker and the runner are not started."]),
  ];
}

async function up(at: Places, env: NodeJS.ProcessEnv): Promise<void> {
  const say = (line: string) => console.log(line);
  const projects = (env.FACTORY_PROJECTS ?? "").split(",").flatMap((id) => id.trim() || []);
  const missing = await problems(at, projects, env);
  const [project] = projects;
  const machine = project && missing.length === 0 ? await lookAtMachine(at, project, env) : undefined;
  if (Array.isArray(machine)) missing.push(...machine);
  if (missing.length > 0) throw new Error(`The factory can't start yet:\n${missing.map((m) => `  - ${m}`).join("\n")}`);
  const config = await compose(env, "config", "--format", "json");
  if (config === undefined) throw new Error("The local stack's settings are not valid. Run: pnpm stack:up");
  const stack = readStack(config);
  const stackRuns = Boolean(await compose(env, "ps", "-q", "--status", "running"));
  prepare(at, stack);
  for (const note of notes(at, projects)) say(`Note: ${note}`);

  const stop = new AbortController();
  for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"] as const) process.on(signal, () => stop.abort());
  let saved = Promise.resolve();
  const save = (programs: readonly Started[]) => {
    saved = saved.then(async () => {
      const all = [{ name: SELF, pid: process.pid }, ...programs];
      const known = await Promise.all(all.map(async (each) => ({ ...each, since: await startOf(each.pid) })));
      writePrivate(at.running, JSON.stringify(known));
    });
  };
  save([]);
  try {
    await supervise({
      programs: plan(at, stack, Array.isArray(machine) ? undefined : machine, env, stackRuns),
      signal: stop.signal,
      report: say,
      running: save,
      onReady: () => say(`\nThe factory runs. API: http://${LOOPBACK}:${API_PORT}. Stop it with Ctrl-C.\n`),
    });
    say("The factory is stopped.");
  } finally {
    await saved;
    writePrivate(at.running, "[]");
  }
}

if (import.meta.main) {
  const [command, ...rest] = process.argv.slice(2);
  try {
    if (rest.length > 0 || (command !== "up" && command !== "secrets")) throw new Error("Usage: factory.ts up|secrets");
    if (command === "secrets") console.log(makeSecrets(places()));
    else await up(places(), process.env);
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  }
}
