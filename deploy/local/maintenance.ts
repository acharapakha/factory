// The selection and the incident register stay outside the data being replaced.
import { execFile, execFileSync, spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { type EventEmitter, once } from "node:events";
import { lstatSync, mkdirSync, readFileSync, renameSync, rmSync, unwatchFile, watchFile, writeFileSync } from "node:fs";
import { Socket } from "node:net";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { setTimeout as pause } from "node:timers/promises";
import { isDeepStrictEqual, promisify } from "node:util";
import { checkRegister, type Register } from "../../apps/api/src/bindings/incident-case.ts";
import { isProjectAdditions, type ProjectRequestHold } from "../../apps/api/src/bindings/project-requests.ts";
import { type ProjectId, validateProjectId } from "../../packages/contracts/src/index.ts";
import { readBuild } from "./build.ts";
import {
  commandStart,
  databaseEnv,
  fileProblem,
  folderProblem,
  liveLauncher,
  localProjects,
  onlyStart,
  outsideWork,
  type Places,
  places,
  previousStart,
  Refused,
  readStack,
  runningCommand,
  type Stack,
  stackState,
  writePrivate,
} from "./factory.ts";
import { directory as projectDirectory } from "./launch.ts";
import {
  additionProblem,
  failedWithoutWork,
  finishAddition,
  inspectionPhases,
  resumeCommand,
  verifiedStorage,
} from "./recovery.ts";

const directory = (at: Places) => join(at.home, "maintenance");
const present = (path: string) => lstatSync(path, { throwIfNoEntry: false }) !== undefined;
const pending = (at: Places) => join(directory(at), "resume");
const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/;
const run = promisify(execFile);
type Launcher = Parameters<typeof liveLauncher>[0] & {
  readonly maintenance?: string;
  readonly root?: string;
  readonly build?: string;
};
export interface MaintenanceSystem {
  docker?: typeof dockerAt;
  previousStart?: typeof previousStart;
  checkLauncher?: typeof checkLauncher;
  sleep?: (ms: number) => Promise<void>;
  watch?: typeof watchPath;
  now?: () => number;
  build?: typeof readBuild;
  inventory?: InventoryRun;
  inspect?: Parameters<typeof outsideWork>[3];
  directory?: typeof projectDirectory;
  spawn?: typeof maintenanceChild;
  commandStart?: typeof commandStart;
  openLock?: typeof openMaintenanceLock;
  incidentChild?: (args: string[], env: NodeJS.ProcessEnv) => IncidentChild;
  signal?: AbortSignal;
  output?: Pick<Console, "log" | "error">;
}

type IncidentChild = EventEmitter & { kill(signal?: NodeJS.Signals): boolean };

/** The command of a killed backup is no launcher. The check of earlier programs names it. */
export function recordedLauncher(at: Places) {
  const [first] = present(at.running) ? read<readonly Launcher[]>(at.running) : [];
  return first?.group ? undefined : first;
}
/** Holds the command back until it is on record. If this process dies before that, the command never starts. */
const HELD = 'read -r go <&3 && [ "$go" = go ] || exit 1\nexec 3<&-\nexec "$@"';

// The command owns the lock until exit.
function openMaintenanceLock(path: string, timeout: number) {
  return new DatabaseSync(path, { timeout });
}

export function onlyMaintenance(at: Places, open = openMaintenanceLock) {
  const problem = folderProblem(at.home);
  if (problem) throw new Refused(problem);
  // The launcher's look at the lock takes it for a moment. That is no other command.
  const lock = open(join(at.home, "additions.lock"), 1000);
  try {
    lock.exec("BEGIN EXCLUSIVE");
    return lock;
  } catch {
    lock.close();
    throw new Refused("Another maintenance command is running or the lock is unavailable.");
  }
}

/** The launcher echoes the command's unique token only while the system lock is held. */
export function readAdditionHold({ home }: Pick<Places, "home">) {
  const lock = join(home, "additions.lock");
  const command = join(home, "additions.json");
  if (present(lock) && present(command)) {
    try {
      using probe = new DatabaseSync(lock, { readOnly: true });
      probe.exec("PRAGMA schema_version");
    } catch (error) {
      // SQLITE_BUSY means the exclusive transaction still owns the file.
      if (!(error instanceof Error && "errcode" in error && error.errcode === 5)) throw error;
      return read<ProjectRequestHold>(command);
    }
  }
}

export async function checkLauncher(at: Places, launcher: Launcher, processes?: Parameters<typeof runningCommand>[1]) {
  if (!isDeepStrictEqual(launcher, recordedLauncher(at))) throw new Refused("The running launcher changed.");
  if (!(await liveLauncher(launcher, processes?.startOf)))
    throw new Refused(
      (await runningCommand(at, processes)) ??
        "Cannot identify the running launcher. Start or stop the factory cleanly before maintenance.",
    );
}

export async function waitForAdditions(at: Places, until: number, system: MaintenanceSystem = {}) {
  const launcher = recordedLauncher(at);
  if (!launcher) return;
  const since = randomUUID();
  writePrivate(join(at.home, "additions.json"), JSON.stringify({ kind: "backup", since } satisfies ProjectRequestHold));
  const readiness = join(at.home, "readiness.json");
  let first = true;
  for (;;) {
    if (system.signal?.aborted) throw new Refused("Maintenance interrupted.");
    requireClear(at);
    await (system.checkLauncher ?? checkLauncher)(at, launcher);
    const { additions, ready } = read<{ additions?: unknown; ready?: unknown }>(readiness);
    if (first && additions === undefined && Array.isArray(ready)) return launcher; // A launcher from before project additions.
    first = false;
    if (!isProjectAdditions(additions)) throw new Refused("Invalid project additions in launcher readiness.");
    // Anything else can be from before this command, and the queue may have taken a request since.
    if (!additions.open && additions.because === "maintenance" && additions.holdSince === since) {
      if (additions.busy === false) return launcher;
      if (additions.busy) throw new Refused("A project is being added or changed. Try again when that has ended.");
    }
    const remaining = until - (system.now ?? Date.now)();
    if (remaining <= 0) throw new Refused("Timed out waiting for the project additions queue.");
    await (system.sleep ?? pause)(Math.min(250, remaining));
  }
}

export async function projectFiles(at: Places, env: NodeJS.ProcessEnv, offline = false) {
  const problem = additionProblem(at.home, offline);
  if (problem) throw new Refused(problem);
  const projects = (await localProjects(at, env)).map(({ projectId }) => projectId);
  if (!projects.every((id) => uuid.test(id)) || new Set(projects).size !== projects.length)
    throw new Refused("Invalid project IDs in the maintenance set.");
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

export function read<T>(path: string): T {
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

function incidentClear(at: Places) {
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

export function watchPath(path: string, check: () => void) {
  watchFile(path, { interval: 250, persistent: false }, check);
  return () => unwatchFile(path, check);
}

export function watchIncident(at: Places, stop: () => void, watch = watchPath) {
  const check = () => {
    if (!incidentClear(at)) stop();
  };
  const end = watch(registerPath(at), check);
  check();
  return end;
}

export function selected(at: Places, env: NodeJS.ProcessEnv, cwd = import.meta.dirname, run = dockerAt) {
  return selection(at, env, cwd, "clear", run);
}

export function selection(
  at: Places,
  env: NodeJS.ProcessEnv,
  cwd: string,
  action: "clear" | "confirm" | "stop",
  run: typeof dockerAt = dockerAt,
) {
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
  const variables = run(cwd, settings, "compose", "config", "--environment");
  const files = env.COMPOSE_FILE ?? /^COMPOSE_FILE=(.+)$/m.exec(variables)?.[1] ?? "compose.yaml";
  if (path.includes(":") || (env.COMPOSE_PATH_SEPARATOR && env.COMPOSE_PATH_SEPARATOR !== ":"))
    throw new Refused("Maintenance needs colon-separated Compose files.");
  const chosen = { ...settings, COMPOSE_FILE: files.endsWith(`:${path}`) ? files : `${files}:${path}` };
  const config = run(cwd, chosen, "compose", "config", "--format", "json");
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
  const [found] = JSON.parse(run(cwd, settings, "volume", "inspect", volume));
  if (
    !pair.created ||
    found?.Name !== volume ||
    found.CreatedAt !== pair.created ||
    found.Labels?.["com.docker.compose.project"] !== pair.project
  )
    throw new Refused("The selected database is missing or has changed.");
  return { at: { ...at, data }, env: managed, config, volume, pair: { ...pair, volume } };
}

type InventoryRun = (
  file: string,
  args: string[],
  options: { env: NodeJS.ProcessEnv; cwd?: string; timeout: number; maxBuffer: number },
) => Promise<{ stdout: string }>;

const outstanding = ["intakes", "items", "runs", "deliveries", "turns", "approvals", "effects"] as const;
type Project = { projectId: ProjectId; lifecycle: string; effects: { state: string; stepTags: unknown[] }[] } & Record<
  (typeof outstanding)[number] | "stepIds" | "endedItemIds" | "endedRunIds" | "endedStepIds",
  unknown[]
>;

/** The work that a backup would cut in two. */
export async function blockers(
  at: Places,
  stack: Stack,
  served: readonly string[],
  execute: InventoryRun = run,
  inspect?: MaintenanceSystem["inspect"],
) {
  const { stdout } = await execute(process.execPath, ["apps/migrate/src/main.ts", "inventory"], {
    env: databaseEnv(at, stack),
    timeout: 30_000,
    maxBuffer: 1 << 24,
  }).catch(() => {
    throw new Refused("The inventory command failed.");
  });
  const { found, current } = inventoryBlockers(stdout, served);
  if (found.length) return found;
  const failed = new Set(current.filter(failedWithoutWork).map((p) => p.projectId));
  return outsideWork(at, stack, current, inspect, (id) => failed.has(id));
}

export function inventoryBlockers(stdout: string, served: readonly string[]) {
  const { state, projects }: { state: string; projects: Project[] } = JSON.parse(stdout);
  if (state !== "complete" || !served.every((id) => projects.some((p) => p.projectId === id)))
    throw new Refused("The installed inventory is incomplete.");
  const current = projects.filter((p) => p.lifecycle !== "archived");
  const found: string[] = [];
  for (const project of current) {
    const { projectId } = project;
    if (!validateProjectId(projectId)) throw new Refused("Invalid project in the inventory.");
    if (project.lifecycle === "provisioning") throw new Refused(`${projectId} provisioning. ${finishAddition}`);
    for (const name of outstanding) {
      const rows = project[name];
      if (!Array.isArray(rows)) throw new Refused("The installed inventory is incomplete.");
      // Send-back leaves the earlier plan in storage. With no pending step or invocation it holds no claim.
      const count =
        name === "effects"
          ? project.effects.filter((effect) => effect.state !== "planned" || effect.stepTags.length !== 0).length
          : rows.length;
      // No worker runs to finish it.
      if (count && project.lifecycle === "suspended")
        throw new Refused(
          `Project ${projectId} is stopped and still has ${name}: ${count}. Start it: project start ${projectId}.`,
        );
      if (count) found.push(`${projectId} ${name}: ${count}`);
    }
  }
  return { found, current };
}

/** The installed API can serve fewer projects than have files. Name them in FACTORY_PROJECTS then. */
export function servedProjects(at: Places, env: NodeJS.ProcessEnv, local: readonly string[]) {
  const projects = env.FACTORY_PROJECTS?.split(",").map((id) => id.trim()) ?? [...local];
  if (
    !(local.length
      ? projects.some((id) => local.includes(id))
      : lstatSync(join(at.home, "installation.json"), { throwIfNoEntry: false })) ||
    !projects.every(validateProjectId) ||
    new Set(projects).size !== projects.length
  )
    throw new Refused("Check FACTORY_PROJECTS and the project files.");
  return projects;
}

async function stopped(at: Places, env: NodeJS.ProcessEnv, system: MaintenanceSystem) {
  const problems = await (system.previousStart ?? previousStart)(at, env, "stopped");
  if (problems.length) throw new Refused(problems.join("\n"));
}

// Explicit adoption only. A missing register must never be recreated by a start.
async function adopt(at: Places, env: NodeJS.ProcessEnv, system: MaintenanceSystem) {
  using _lock = onlyStart(at);
  await stopped(at, env, system);
  const config = (system.docker ?? dockerAt)("deploy/local", env, "compose", "config", "--format", "json");
  const resolved = JSON.parse(config);
  const saved = verifiedStorage(at, config, env, "down", system.docker);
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
  (system.output ?? console).log("Run up once to record the managed stack before using resume or backup.");
}

export function cancelResume(at: Places) {
  const root = directory(at);
  if (!present(root)) return;
  const problem = folderProblem(root);
  if (problem) throw new Refused(problem);
  rmSync(pending(at), { force: true });
}

// Only the ready supervisor can acknowledge a temporary stop. A stale request cannot stop its successor.
export function acceptPause(at: Places, id: string, stop: AbortController, watch = watchPath) {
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
  const end = watch(request, accept);
  accept();
  return end;
}

export function restartRequested(at: Places, pair: Pair) {
  if (!present(pending(at))) return false;
  if (!isDeepStrictEqual(read(pending(at)), pair))
    throw new Refused("The pending restart belongs to another installation.");
  return true;
}

async function pauseRunning(at: Places, pair: Pair, id: string | undefined, system: MaintenanceSystem) {
  if (!id || !uuid.test(id)) throw new Refused("Cannot identify the running launcher.");
  const request = join(directory(at), id);
  if (present(pending(at))) throw new Refused("A maintenance stop is already pending.");
  writeFileSync(request, JSON.stringify(pair), { flag: "wx", mode: 0o600, flush: true });
  try {
    const now = system.now ?? Date.now;
    const until = now() + 360_000;
    while (now() < until) {
      const current = JSON.parse(readFileSync(at.running, "utf8"))[0];
      if (!current && restartRequested(at, pair)) {
        // The launcher clears running.json just before releasing the lock.
        try {
          return onlyStart(at);
        } catch (error) {
          if (!(error instanceof Refused)) throw error;
        }
      } else if (current?.maintenance !== id || (!present(request) && !present(pending(at)))) break;
      await (system.sleep ?? pause)(250);
    }
    throw new Refused("The maintenance stop was cancelled or timed out.");
  } finally {
    rmSync(request, { force: true });
  }
}

interface MaintenanceChild {
  pid: number | undefined;
  done: Promise<number | null>;
  release?: (go: string) => void;
  group: (signal: NodeJS.Signals | 0) => boolean;
}

function maintenanceChild(command: string[], env: NodeJS.ProcessEnv): MaintenanceChild {
  const child = spawn("/bin/sh", ["-c", HELD, "held", ...command], {
    env,
    stdio: ["inherit", "inherit", "inherit", "pipe"],
    detached: true,
  });
  const { pid } = child;
  const gate = child.stdio[3];
  const release =
    gate instanceof Socket
      ? (go: string) => {
          gate.end(go);
        }
      : undefined;
  if (gate instanceof Socket) gate.on("error", () => {});
  return {
    pid,
    done: once(child, "exit").then(
      ([code]) => code,
      () => null,
    ),
    ...(release && { release }),
    group(signal) {
      if (!pid) return false;
      try {
        return process.kill(-pid, signal);
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === "ESRCH") return false;
        throw error;
      }
    },
  };
}

// Keep the lock through inspection, shutdown and the last process in the command's group.
async function runLocked(
  at: Places,
  env: NodeJS.ProcessEnv,
  command: string[],
  volume: string,
  prepare: () => Promise<void>,
  system: MaintenanceSystem,
) {
  const signals = ["SIGINT", "SIGTERM", "SIGHUP"] as const;
  let child: MaintenanceChild | undefined;
  let interrupted = false;
  let timer: NodeJS.Timeout | undefined;
  const group = (signal: NodeJS.Signals | 0) => child?.group(signal) ?? false;
  const stop = () => {
    interrupted = true;
    if (!timer && group("SIGTERM")) timer = setTimeout(() => group("SIGKILL"), 5000);
  };
  const unwatch = watchIncident(at, stop, system.watch);
  if (system.signal) system.signal.addEventListener("abort", stop);
  else for (const signal of signals) process.on(signal, stop);
  try {
    await prepare();
    if (interrupted || !incidentClear(at)) throw new Refused("Maintenance interrupted.");
    // A launcher that didn't stop cleanly stays on record, so nothing resumes by itself after it.
    const before = present(at.running) ? read<readonly Launcher[]>(at.running).filter(({ group }) => !group) : [];
    const commandEnv = { ...env, FACTORY_DATA_ROOT: at.data, FACTORY_POSTGRES_VOLUME: volume };
    child = (system.spawn ?? maintenanceChild)(command, commandEnv);
    const { pid, release } = child;
    if (pid && release) {
      // A stop can end it before it is let go.
      let go = "";
      try {
        const since = await (system.commandStart ?? commandStart)(pid);
        if (!since) throw new Refused("Cannot identify the maintenance command, so it was not started.");
        writePrivate(at.running, JSON.stringify([...before, { name: "backup", pid, since, group: true }]));
        go = "go\n";
      } finally {
        release(go);
      }
    }
    const code = await child.done;
    // The foreground command can exit while a helper is still writing.
    if (group(0)) stop();
    while (group(0)) await (system.sleep ?? pause)(50);
    writePrivate(at.running, JSON.stringify(before));
    if (interrupted || code !== 0 || !incidentClear(at)) throw new Refused("Maintenance command failed.");
  } finally {
    unwatch();
    clearTimeout(timer);
    system.signal?.removeEventListener("abort", stop);
    for (const signal of signals) process.off(signal, stop);
  }
}

async function backup(home: Places, input: NodeJS.ProcessEnv, command: string[], system: MaintenanceSystem = {}) {
  const { FACTORY_TOKEN: _token, ...settings } = input;
  // The shell that holds the command back would take it for an option of its own.
  if (!command[0] || command[0].startsWith("-")) throw new Refused("Name a program as the maintenance command.");
  using _command = onlyMaintenance(home, system.openLock);
  const { at, env, config, volume, pair } = selected(home, settings, "deploy/local", system.docker);
  if (!pair || !config || !volume) throw new Refused("No managed installation.");
  if (present(pending(at))) throw new Refused("Resume the previous maintenance stop first.");
  const launcher = await waitForAdditions(at, (system.now ?? Date.now)() + 5000, system);
  using _offline = launcher ? undefined : onlyStart(at);
  const files = await projectFiles(at, env, !launcher);
  const projects = servedProjects(at, env, files);
  const stack = readStack(config);
  const idle = async () => {
    const found = await blockers(at, stack, projects, system.inventory, system.inspect);
    if (found.length) throw new Refused(`Backup deferred: ${found.join(", ")}.`);
  };
  const running = launcher && verifiedStorage(at, config, env, "running", system.docker);
  const verify = async (saved: ReturnType<typeof verifiedStorage>) => {
    if (running && (running.projectId !== saved.projectId || running.projectDigest !== saved.projectDigest))
      throw new Refused("The project selection changed during backup.");
    const build = await (system.build ?? readBuild)(env);
    if (
      !build ||
      build.build !== build.commit.slice(0, 12) ||
      saved.commit !== build.commit ||
      saved.build !== build.build
    )
      throw new Refused("Backup requires the clean checkout of the last successful setup.");
  };
  if (running) {
    await verify(running);
    await idle();
    requireClear(at);
  }
  using _lock = launcher ? await pauseRunning(at, pair, launcher.maintenance, system) : undefined;
  await runLocked(
    at,
    env,
    command,
    volume,
    async () => {
      await stopped(at, env, system);
      if (launcher && !isDeepStrictEqual(files.toSorted(), (await projectFiles(at, env)).toSorted()))
        throw new Refused("The project files changed during backup.");
      if (selected(home, settings, "deploy/local", system.docker).config !== config)
        throw new Refused("The installation changed.");
      await inspectOffline(at, env, config, idle, verify, system);
    },
    system,
  );
}

async function inspectOffline(
  at: Places,
  env: NodeJS.ProcessEnv,
  config: string,
  inspect: () => Promise<void>,
  verify: (saved: ReturnType<typeof verifiedStorage>) => Promise<void>,
  system: MaintenanceSystem,
) {
  const docker = (env: NodeJS.ProcessEnv, ...args: string[]) =>
    (system.docker ?? dockerAt)("deploy/local", env, ...args);
  const state = stackState(config, docker(env, "compose", "ps", "--format", "json"), true);
  if (state === "unclear") throw new Refused("Cannot verify the maintenance stack.");
  const before = verifiedStorage(at, config, env, state === "up" ? "running" : "down", system.docker);
  await verify(before);
  if (state === "up") docker(env, "compose", "down");
  try {
    // No bootstrap, namespace, migration, API or worker during the final inspection.
    for (const phase of inspectionPhases) {
      requireClear(at);
      docker(env, ...resumeCommand(phase).slice(1));
    }
    verifiedStorage(at, config, env, "inspection", system.docker);
    await inspect();
  } finally {
    docker(env, "compose", "down");
  }
  const after = verifiedStorage(at, config, env, "down", system.docker);
  await verify(after);
}

// The supervisor leaves a stack that was already running alone. Stop that stack too.
// Only the owner check may run Postgres during an incident, against the last setup.
export async function incidentStack(
  home: Places,
  settings: NodeJS.ProcessEnv,
  confirm?: (
    stack: ReturnType<typeof readStack>,
    states: Awaited<ReturnType<typeof projectDirectory>>,
  ) => IncidentChild,
  system: MaintenanceSystem = {},
) {
  const docker = (env: NodeJS.ProcessEnv, ...args: string[]) =>
    (system.docker ?? dockerAt)("deploy/local", env, ...args);
  const {
    at,
    env,
    config: managed,
  } = selection(home, settings, "deploy/local", confirm ? "confirm" : "stop", system.docker);
  const config = managed ?? docker(env, "compose", "config", "--format", "json");
  if (!managed && read<{ compose: string }>(join(at.home, "installation.json")).compose !== JSON.parse(config).name)
    throw new Refused("Cannot identify the stack.");
  docker(env, "compose", "down");
  await stopped(at, env, system);
  if (!confirm) return;
  verifiedStorage(at, config, env, "down", system.docker);
  // Wait for the interrupted command to exit before taking Postgres down. Never interrupt cleanup.
  const signals = ["SIGINT", "SIGTERM", "SIGHUP"] as const;
  let interrupted = false;
  let child: IncidentChild | undefined;
  let timer: NodeJS.Timeout | undefined;
  const stop = () => {
    interrupted = true;
    if (!timer && child?.kill("SIGTERM")) timer = setTimeout(() => child?.kill("SIGKILL"), 5000);
  };
  const wait = async (command: IncidentChild, cleanup = false) => {
    if (!cleanup) child = command;
    const [code] = await once(command, "close");
    child = undefined;
    if (interrupted || code !== 0) throw new Refused("Incident confirmation failed.");
  };
  const compose = (args: string[], timeout: number) =>
    system.incidentChild?.(args, env) ??
    spawn("docker", args, {
      cwd: "deploy/local",
      env,
      stdio: "ignore",
      detached: true,
      timeout,
      killSignal: "SIGKILL",
    });
  if (system.signal) system.signal.addEventListener("abort", stop);
  else for (const signal of signals) process.on(signal, stop);
  try {
    await wait(compose(resumeCommand(["postgres"]).slice(1), 330_000));
    verifiedStorage(at, config, env, "postgres", system.docker);
    const stack = readStack(config);
    const states = await (system.directory ?? projectDirectory)(databaseEnv(at, stack));
    if (interrupted) throw new Refused("Incident confirmation failed.");
    await wait(confirm(stack, states));
  } finally {
    clearTimeout(timer);
    try {
      await wait(compose(["compose", "down"], 30_000), true);
    } finally {
      system.signal?.removeEventListener("abort", stop);
      for (const signal of signals) process.off(signal, stop);
    }
  }
}

export function checkIncident(at: Places) {
  return !(present(at.home) && folderProblem(at.home)) && incidentClear(at);
}

export async function maintenanceCommand(args: string[], input: NodeJS.ProcessEnv, system: MaintenanceSystem = {}) {
  try {
    const at = places(undefined, input);
    const [action, ...command] = args;
    if (action === "check-incident" && !command.length) return checkIncident(at) ? 0 : 1;
    const problem = folderProblem(at.home);
    if (problem) throw new Refused(problem);
    const { FACTORY_TOKEN: _token, ...env } = input;
    if (action === "init" && !command.length) await adopt(at, env, system);
    else if (action === "stop" && !command.length) cancelResume(at);
    else if (action === "backup" && command.length) await backup(at, env, command, system);
    else throw new Refused("Usage: maintenance.ts init|stop|backup COMMAND [ARG...]");
    return 0;
  } catch (error) {
    (system.output ?? console).error(error instanceof Error ? error.message : "Maintenance failed.");
    return 1;
  }
}

if (import.meta.main) process.exitCode = await maintenanceCommand(process.argv.slice(2), process.env);
