// The selection and the incident register stay outside the data being replaced.
import { type ChildProcess, execFileSync, spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { lstatSync, mkdirSync, readFileSync, renameSync, rmSync, unwatchFile, watchFile, writeFileSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { setTimeout as pause } from "node:timers/promises";
import { isDeepStrictEqual } from "node:util";
import { checkRegister, type Register } from "../../apps/api/src/bindings/incident-case.ts";
import { type ProjectRequestHold, readHold } from "../../apps/api/src/bindings/project-requests.ts";
import { validateProjectId } from "../../packages/contracts/src/index.ts";
import {
  fileProblem,
  folderProblem,
  liveLauncher,
  localProjects,
  onlyStart,
  type Places,
  places,
  previousStart,
  Refused,
  readBuild,
  readStack,
  stackState,
  writePrivate,
} from "./factory.ts";
import { inspectionPhases, resumeCommand, verifiedStorage } from "./recovery.ts";

const directory = (at: Places) => join(at.home, "maintenance");
const present = (path: string) => lstatSync(path, { throwIfNoEntry: false }) !== undefined;
const pending = (at: Places) => join(directory(at), "resume");
const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/;
const holdFile = (at: Places) => join(at.home, "project-requests", "hold.json");
const holdLifetime = 2 * 60 * 60 * 1000;
type Launcher = Parameters<typeof liveLauncher>[0] & { readonly maintenance?: string };
const recordedLauncher = (at: Places) => (present(at.running) ? read<readonly Launcher[]>(at.running)[0] : undefined);

/** A crashed command cannot keep admission closed indefinitely. Keep its file for the stopped check. */
export function readAdditionHold(file: string) {
  const hold = readHold(file);
  if (!hold) return;
  const age = Date.now() - Date.parse(hold.since);
  return age >= 0 && age < holdLifetime ? hold : undefined;
}

function editHold<T>(at: Places, edit: (file: string) => T): T {
  const problem = folderProblem(at.home);
  if (problem) throw new Refused(problem);
  using lock = new DatabaseSync(join(at.home, "additions.lock"), { timeout: 1000 });
  lock.exec("BEGIN EXCLUSIVE");
  return edit(holdFile(at));
}

export function beginAdditionHold(at: Places, kind: ProjectRequestHold["kind"]) {
  const since = new Date().toISOString();
  editHold(at, (file) => {
    if (kind === "backup" && readHold(file)?.kind === "update")
      throw new Refused("An update holds the project set. Abort the update before taking a running backup.");
    if (readAdditionHold(file)) throw new Refused("Project additions are already held for maintenance.");
    mkdirSync(join(at.home, "project-requests"), { mode: 0o700, recursive: true });
    writePrivate(file, JSON.stringify({ kind, since }));
  });
  const check = () => {
    requireClear(at);
    if (readAdditionHold(holdFile(at))?.since !== since) throw new Refused("The project additions hold ended.");
  };
  return {
    check,
    async wait(until: number) {
      const readiness = join(at.home, "readiness.json");
      const additions = () => (present(readiness) ? read<{ additions?: unknown }>(readiness).additions : undefined);
      const launcher = recordedLauncher(at);
      if (!launcher || additions() === undefined) return; // A launcher from before project additions.
      if (!(await liveLauncher(launcher))) {
        try {
          process.kill(launcher.pid, 0);
        } catch (error) {
          if ((error as NodeJS.ErrnoException).code === "ESRCH") return;
        }
        throw new Refused("Cannot identify the running launcher.");
      }
      for (;;) {
        check();
        if (!isDeepStrictEqual(launcher, recordedLauncher(at))) throw new Refused("The running launcher changed.");
        const status = additions();
        if (status === undefined) throw new Refused("The launcher stopped reporting project additions.");
        if (
          status &&
          typeof status === "object" &&
          "open" in status &&
          status.open === false &&
          "holdSince" in status &&
          status.holdSince === since
        ) {
          if (!("busy" in status) || status.busy === false) return;
          if (kind === "backup" && status.busy === true)
            throw new Refused("Backup deferred: a project addition is running.");
        }
        const remaining = until - Date.now();
        if (remaining <= 0) throw new Refused("Timed out waiting for the project additions queue.");
        await pause(Math.min(250, remaining));
      }
    },
    freeze(projects: readonly string[]) {
      editHold(at, (file) => {
        check();
        if (!projects.every(validateProjectId) || new Set(projects).size !== projects.length)
          throw new Refused("Invalid project IDs in the maintenance set.");
        writePrivate(file, JSON.stringify({ kind, since, projects }));
      });
    },
    [Symbol.dispose]() {
      clearAdditionHold(at, kind, since);
    },
  };
}

export function clearAdditionHold(at: Places, kind: ProjectRequestHold["kind"], since?: string) {
  if (!present(holdFile(at))) return;
  editHold(at, (file) => {
    const hold = readHold(file);
    if (hold?.kind === kind && (since === undefined || hold.since === since)) rmSync(file);
  });
}

export async function stoppedProjectFiles(at: Places, env: NodeJS.ProcessEnv) {
  const projects = (await localProjects(at, env)).map(({ projectId }) => projectId);
  const hold = readHold(holdFile(at));
  if (hold?.kind === "update") {
    if (!isDeepStrictEqual(hold.projects?.toSorted(), projects.toSorted()))
      throw new Refused("The project files differ from the frozen update set. Run drain again before updating.");
    if (!readAdditionHold(holdFile(at))) throw new Refused("The update hold expired. Run drain again before updating.");
  }
  return projects;
}

type Pair = {
  installation: string;
  generation: number;
  project: string;
  data: string;
  created: string;
};

// The record itself is the Compose override. Never pass an unchecked service or mount to Compose.
function override(pair: Pair, name: string) {
  return { "x-factory": pair, volumes: { "postgres-data": { external: true, name } } };
}

function dockerAt(cwd: string, env: NodeJS.ProcessEnv, ...args: string[]) {
  try {
    return execFileSync("docker", args, {
      cwd,
      env,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
      timeout: args[1] === "up" ? 330_000 : 30_000,
      killSignal: "SIGKILL",
      maxBuffer: 1 << 24,
    }).trim();
  } catch {
    throw new Refused("Could not verify or change the maintenance stack.");
  }
}

function docker(env: NodeJS.ProcessEnv, ...args: string[]) {
  return dockerAt("deploy/local", env, ...args);
}

function read<T>(path: string): T {
  try {
    if (!fileProblem(path)) return JSON.parse(readFileSync(path, "utf8"));
  } catch {
    // Don't print private contents on a parse error.
  }
  throw new Refused(`Missing or unreadable private record: ${path}`);
}

// An emergency stop must be able to publish while the supervisor owns start.lock.
export function lockRegister(at: Places) {
  const lock = new DatabaseSync(join(at.home, "incident.lock"), { timeout: 5000 });
  try {
    lock.exec("BEGIN EXCLUSIVE");
    return lock;
  } catch (error) {
    lock.close();
    throw error;
  }
}

export function registerPath(at: Places) {
  const root = directory(at);
  if (!present(root)) return join(at.home, "incident.json");
  if (folderProblem(root)) throw new Refused("Cannot read the incident register.");
  return join(root, "register.json");
}

export function incidentClear(at: Places) {
  try {
    const path = registerPath(at);
    if (!present(directory(at)) && !present(path)) return true;
    const register = read<Register>(path);
    checkRegister(register);
    return register.incident === "clear";
  } catch {
    return false;
  }
}

export function requireClear(at: Places) {
  if (!incidentClear(at)) throw new Refused("Check the incident register.");
}

export function watchIncident(at: Places, stop: () => void) {
  const path = registerPath(at);
  const check = () => {
    if (!incidentClear(at)) stop();
  };
  watchFile(path, { interval: 250, persistent: false }, check);
  check();
  return () => unwatchFile(path, check);
}

export function selected(at: Places, env: NodeJS.ProcessEnv, cwd = import.meta.dirname) {
  return selection(at, env, cwd, "clear");
}

function selection(at: Places, env: NodeJS.ProcessEnv, cwd: string, action: "clear" | "confirm" | "stop") {
  const required = action === "clear" ? "clear" : "open";
  const root = directory(at);
  if (!present(root)) {
    if (incidentClear(at) !== (required === "clear")) throw new Refused("Check the incident register.");
    return { at, env };
  }
  const problem = folderProblem(at.home) ?? folderProblem(root);
  if (problem) throw new Refused(problem);
  if (present(join(root, "switch.json"))) throw new Refused("An installation switch is unfinished.");
  const path = join(root, "selection.json");
  const record = read<ReturnType<typeof override>>(path);
  const pair: Pair = record?.["x-factory"];
  const volume = record?.volumes?.["postgres-data"]?.name;
  if (
    !pair ||
    typeof volume !== "string" ||
    !/^[a-zA-Z0-9][a-zA-Z0-9_.-]+$/.test(volume) ||
    typeof pair.data !== "string" ||
    !/^data(-[a-zA-Z0-9_-]+)?$/.test(pair.data) ||
    typeof pair.installation !== "string" ||
    !uuid.test(pair.installation) ||
    !Number.isSafeInteger(pair.generation) ||
    pair.generation < 0 ||
    !isDeepStrictEqual(record, override(pair, volume))
  )
    throw new Refused("Invalid installation selection.");
  const register = read<{ installation: string; generation: number; incident: string }>(join(root, "register.json"));
  if (
    register?.installation !== pair.installation ||
    register.generation !== pair.generation ||
    register.incident !== required ||
    (required === "clear" && !incidentClear(at))
  )
    throw new Refused("The incident register does not clear this installation.");
  // Compose may have read COMPOSE_FILE from .env. Keep those overlays, in order.
  const { FACTORY_TOKEN: _token, ...settings } = env;
  const variables = dockerAt(cwd, settings, "compose", "config", "--environment");
  const files = env.COMPOSE_FILE ?? /^COMPOSE_FILE=(.+)$/m.exec(variables)?.[1] ?? "compose.yaml";
  if (path.includes(":") || (env.COMPOSE_PATH_SEPARATOR && env.COMPOSE_PATH_SEPARATOR !== ":"))
    throw new Refused("Maintenance needs colon-separated Compose files.");
  const chosen = { ...settings, COMPOSE_FILE: files.endsWith(`:${path}`) ? files : `${files}:${path}` };
  const config = dockerAt(cwd, chosen, "compose", "config", "--format", "json");
  const resolved = JSON.parse(config);
  if (!isDeepStrictEqual(resolved["x-factory"], pair) || resolved.name !== pair.project)
    throw new Refused("Cannot identify the selected stack.");
  const managed: NodeJS.ProcessEnv = { ...env, COMPOSE_FILE: chosen.COMPOSE_FILE };
  // Taking the identified project down must work even if its volume is gone.
  if (action === "stop") return { at, env: managed, config };
  const data = join(at.home, pair.data);
  const invalid = folderProblem(data);
  if (invalid) throw new Refused(invalid);
  const db = resolved.volumes?.["postgres-data"];
  const mount = resolved.services.postgres.volumes.find((v: { target: string }) => v.target === "/var/lib/postgresql");
  if (db?.name !== volume || !db.external || mount?.type !== "volume" || mount.source !== "postgres-data")
    throw new Refused("Compose does not use the selected database.");
  const [found] = JSON.parse(dockerAt(cwd, settings, "volume", "inspect", volume));
  if (
    !pair.created ||
    found?.Name !== volume ||
    found.CreatedAt !== pair.created ||
    found.Labels?.["com.docker.compose.project"] !== pair.project
  )
    throw new Refused("The selected database is missing or has changed.");
  return { at: { ...at, data }, env: managed, config, volume, pair: { ...pair, volume } };
}

async function stopped(at: Places, env: NodeJS.ProcessEnv) {
  const problems = await previousStart(at, env, "stopped");
  if (problems.length) throw new Refused(problems.join("\n"));
}

// Explicit adoption only. A missing register must never be recreated by a start.
async function adopt(at: Places, env: NodeJS.ProcessEnv) {
  using _lock = onlyStart(at);
  await stopped(at, env);
  const config = docker(env, "compose", "config", "--format", "json");
  const resolved = JSON.parse(config);
  const saved = verifiedStorage(at, config, env, "down");
  const volume = resolved.volumes["postgres-data"].name;
  const created = saved.volumes.find((v) => v.name === volume)?.created;
  if (!created) throw new Refused("The database is missing.");
  const root = directory(at);
  using _register = lockRegister(at);
  requireClear(at);
  mkdirSync(root, { mode: 0o700 });
  const identity = { installation: randomUUID(), generation: 0 };
  writePrivate(join(root, "register.json"), JSON.stringify({ ...identity, incident: "clear" }));
  writePrivate(
    join(root, "selection.json"),
    JSON.stringify(override({ ...identity, data: "data", project: resolved.name, created }, volume)),
  );
  console.log("Run up once to record the managed stack before using resume or backup.");
}

export function cancelResume(at: Places) {
  const root = directory(at);
  if (!present(root)) return;
  const problem = folderProblem(root);
  if (problem) throw new Refused(problem);
  rmSync(pending(at), { force: true });
}

// Only the ready supervisor can acknowledge a temporary stop. A stale request cannot stop its successor.
export function acceptPause(at: Places, id: string, stop: AbortController) {
  const request = join(directory(at), id);
  const accept = () => {
    try {
      if (stop.signal.aborted || !present(request)) return;
      renameSync(request, pending(at));
      stop.abort();
    } catch {
      console.error("Could not record a maintenance stop.");
    }
  };
  watchFile(request, { interval: 250, persistent: false }, accept);
  accept();
  return () => unwatchFile(request, accept);
}

export function restartRequested(at: Places, pair: Pair) {
  if (!present(pending(at))) return false;
  if (!isDeepStrictEqual(read(pending(at)), pair))
    throw new Refused("The pending restart belongs to another installation.");
  return true;
}

async function pauseRunning(at: Places, pair: Pair, id: string | undefined) {
  if (!id || !uuid.test(id)) throw new Refused("Cannot identify the running launcher.");
  const request = join(directory(at), id);
  if (present(pending(at))) throw new Refused("A maintenance stop is already pending.");
  writeFileSync(request, JSON.stringify(pair), { flag: "wx", mode: 0o600, flush: true });
  try {
    const until = Date.now() + 360_000;
    while (Date.now() < until) {
      const current = JSON.parse(readFileSync(at.running, "utf8"))[0];
      if (!current && restartRequested(at, pair)) {
        // The launcher clears running.json just before releasing the lock.
        try {
          return onlyStart(at);
        } catch (error) {
          if (!(error instanceof Refused)) throw error;
        }
      } else if (current?.maintenance !== id || (!present(request) && !present(pending(at)))) break;
      await pause(250);
    }
    throw new Refused("The maintenance stop was cancelled or timed out.");
  } finally {
    rmSync(request, { force: true });
  }
}

// Keep the lock through inspection, shutdown and the last process in the command's group.
async function runLocked(
  at: Places,
  env: NodeJS.ProcessEnv,
  command: string[],
  volume: string,
  prepare: () => Promise<void>,
) {
  const signals = ["SIGINT", "SIGTERM", "SIGHUP"] as const;
  let pid: number | undefined;
  let interrupted = false;
  let timer: NodeJS.Timeout | undefined;
  const group = (signal: NodeJS.Signals | 0) => {
    if (!pid) return false;
    try {
      return process.kill(-pid, signal);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ESRCH") return false;
      throw error;
    }
  };
  const stop = () => {
    interrupted = true;
    if (!timer && group("SIGTERM")) timer = setTimeout(() => group("SIGKILL"), 5000);
  };
  const unwatch = watchIncident(at, stop);
  for (const signal of signals) process.on(signal, stop);
  try {
    await prepare();
    const [file, ...args] = command;
    if (interrupted || !file || !incidentClear(at)) throw new Refused("Maintenance interrupted.");
    const child = spawn(file, args, {
      env: { ...env, FACTORY_DATA_ROOT: at.data, FACTORY_POSTGRES_VOLUME: volume },
      stdio: "inherit",
      detached: true,
    });
    pid = child.pid;
    const [code] = await once(child, "exit").catch(() => [null]);
    // The foreground command can exit while a helper is still writing.
    if (group(0)) stop();
    while (group(0)) await pause(50);
    if (interrupted || code !== 0 || !incidentClear(at)) throw new Refused("Maintenance command failed.");
  } finally {
    unwatch();
    clearTimeout(timer);
    for (const signal of signals) process.off(signal, stop);
  }
}

export async function offline(home: Places, input: NodeJS.ProcessEnv, command: string[], kind: "backup" | "update") {
  const { FACTORY_TOKEN: _token, ...settings } = input;
  const backup = kind === "backup";
  const { at, env, config, volume, pair } = selected(home, settings, "deploy/local");
  if (!pair || !config || !volume) throw new Refused("No managed installation.");
  if (backup && present(pending(at))) throw new Refused("Resume the previous maintenance stop first.");
  const launcher = backup ? recordedLauncher(at) : undefined;
  if (launcher && !(await liveLauncher(launcher))) throw new Refused("Cannot identify the running launcher.");
  using _offline = launcher ? undefined : onlyStart(at);
  using hold = launcher ? beginAdditionHold(at, "backup") : undefined;
  await hold?.wait(Date.now() + 5000);
  const { blockers, servedProjects, waitForUpdate } = await import("./update.ts");
  const files = backup
    ? (await localProjects(at, env)).map(({ projectId }) => projectId)
    : await stoppedProjectFiles(at, env);
  hold?.freeze(files);
  const projects = await servedProjects(at, env, files);
  const stack = readStack(config);
  const idle = async () => {
    const found = await blockers(at, stack, projects);
    if (found.length) throw new Refused(`Backup deferred: ${found.join(", ")}.`);
  };
  const verify = async (saved: ReturnType<typeof verifiedStorage>) => {
    const build = await readBuild(env);
    if (
      !build ||
      build.build !== build.commit.slice(0, 12) ||
      saved.commit !== build.commit ||
      saved.build !== build.build
    )
      throw new Refused("Backup requires the clean checkout of the last successful setup.");
  };
  if (launcher) {
    await verify(verifiedStorage(at, config, env, "running"));
    await idle();
    hold?.check();
  }
  using _lock = launcher ? await pauseRunning(at, pair, launcher.maintenance) : undefined;
  await runLocked(at, env, command, volume, async () => {
    await stopped(at, env);
    if (selected(home, settings, "deploy/local").config !== config) throw new Refused("The installation changed.");
    const inspect = backup ? idle : () => waitForUpdate(undefined, projects, () => blockers(at, stack, projects), 0);
    await inspectOffline(at, env, config, inspect, backup ? verify : undefined);
  });
}

async function inspectOffline(
  at: Places,
  env: NodeJS.ProcessEnv,
  config: string,
  inspect: () => Promise<void>,
  verify?: (saved: ReturnType<typeof verifiedStorage>) => Promise<void>,
) {
  const state = stackState(config, docker(env, "compose", "ps", "--format", "json"), true);
  if (state === "unclear") throw new Refused("Cannot verify the maintenance stack.");
  const before = verifiedStorage(at, config, env, state === "up" ? "running" : "down");
  await verify?.(before);
  if (state === "up") docker(env, "compose", "down");
  try {
    // No bootstrap, namespace, migration, API or worker during the final inspection.
    for (const phase of inspectionPhases) {
      requireClear(at);
      docker(env, ...resumeCommand(phase).slice(1));
    }
    verifiedStorage(at, config, env, "inspection");
    await inspect();
  } finally {
    docker(env, "compose", "down");
  }
  const after = verifiedStorage(at, config, env, "down");
  await verify?.(after);
}

// The supervisor leaves a stack that was already running alone. Stop that stack too.
// Only the owner check may run Postgres during an incident, against the last setup.
export async function incidentStack(
  home: Places,
  settings: NodeJS.ProcessEnv,
  confirm?: (stack: ReturnType<typeof readStack>) => ChildProcess,
) {
  const { at, env, config: managed } = selection(home, settings, "deploy/local", confirm ? "confirm" : "stop");
  const config = managed ?? docker(env, "compose", "config", "--format", "json");
  if (!managed && read<{ compose: string }>(join(at.home, "installation.json")).compose !== JSON.parse(config).name)
    throw new Refused("Cannot identify the stack.");
  docker(env, "compose", "down");
  await stopped(at, env);
  if (!confirm) return;
  verifiedStorage(at, config, env, "down");
  // Wait for the interrupted command to exit before taking Postgres down. Never interrupt cleanup.
  const signals = ["SIGINT", "SIGTERM", "SIGHUP"] as const;
  let interrupted = false;
  let child: ChildProcess | undefined;
  let timer: NodeJS.Timeout | undefined;
  const stop = () => {
    interrupted = true;
    if (!timer && child?.kill("SIGTERM")) timer = setTimeout(() => child?.kill("SIGKILL"), 5000);
  };
  const wait = async (command: ChildProcess, cleanup = false) => {
    if (!cleanup) child = command;
    const [code] = await once(command, "close");
    child = undefined;
    if (interrupted || code !== 0) throw new Refused("Incident confirmation failed.");
  };
  const compose = (args: string[], timeout: number) =>
    spawn("docker", args, {
      cwd: "deploy/local",
      env,
      stdio: "ignore",
      detached: true,
      timeout,
      killSignal: "SIGKILL",
    });
  for (const signal of signals) process.on(signal, stop);
  try {
    await wait(compose(resumeCommand(["postgres"]).slice(1), 330_000));
    verifiedStorage(at, config, env, "postgres");
    await wait(confirm(readStack(config)));
  } finally {
    clearTimeout(timer);
    try {
      await wait(compose(["compose", "down"], 30_000), true);
    } finally {
      for (const signal of signals) process.off(signal, stop);
    }
  }
}

async function main() {
  try {
    const at = places();
    const [action, ...command] = process.argv.slice(2);
    if (action === "check-incident" && !command.length) {
      if ((present(at.home) && folderProblem(at.home)) || !incidentClear(at)) process.exitCode = 1;
      return;
    }
    const problem = folderProblem(at.home);
    if (problem) throw new Refused(problem);
    const { FACTORY_TOKEN: _token, ...env } = process.env;
    if (action === "init" && !command.length) await adopt(at, env);
    else if (action === "stop" && !command.length) cancelResume(at);
    else if (action === "backup" && command.length) await offline(at, env, command, "backup");
    else throw new Refused("Usage: maintenance.ts init|stop|backup COMMAND [ARG...]");
  } catch (error) {
    console.error(error instanceof Error ? error.message : "Maintenance failed.");
    process.exitCode = 1;
  }
}

if (import.meta.main) void main();
