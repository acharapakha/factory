// The selection and the incident register stay outside the data being replaced.
import { execFileSync, spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { lstatSync, mkdirSync, readFileSync, renameSync, rmSync, unwatchFile, watchFile, writeFileSync } from "node:fs";
import { join } from "node:path";
import { setTimeout as pause } from "node:timers/promises";
import { isDeepStrictEqual } from "node:util";
import {
  fileProblem,
  folderProblem,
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

export function selected(at: Places, env: NodeJS.ProcessEnv, cwd = import.meta.dirname) {
  const root = directory(at);
  if (!present(root)) return { at, env };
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
    register.incident !== "clear"
  )
    throw new Refused("The incident register does not clear this installation.");
  const data = join(at.home, pair.data);
  const invalid = folderProblem(data);
  if (invalid) throw new Refused(invalid);
  // Compose may have read COMPOSE_FILE from .env. Keep those overlays, in order.
  const { FACTORY_TOKEN: _token, ...settings } = env;
  const variables = dockerAt(cwd, settings, "compose", "config", "--environment");
  const files = env.COMPOSE_FILE ?? /^COMPOSE_FILE=(.+)$/m.exec(variables)?.[1] ?? "compose.yaml";
  if (path.includes(":") || (env.COMPOSE_PATH_SEPARATOR && env.COMPOSE_PATH_SEPARATOR !== ":"))
    throw new Refused("Maintenance needs colon-separated Compose files.");
  const chosen = { ...settings, COMPOSE_FILE: files.endsWith(`:${path}`) ? files : `${files}:${path}` };
  const config = dockerAt(cwd, chosen, "compose", "config", "--format", "json");
  const resolved = JSON.parse(config);
  const db = resolved.volumes?.["postgres-data"];
  const mount = resolved.services.postgres.volumes.find((v: { target: string }) => v.target === "/var/lib/postgresql");
  if (
    !isDeepStrictEqual(resolved["x-factory"], pair) ||
    resolved.name !== pair.project ||
    db?.name !== volume ||
    !db.external ||
    mount?.type !== "volume" ||
    mount.source !== "postgres-data"
  )
    throw new Refused("Compose does not use the selected database.");
  const [found] = JSON.parse(dockerAt(cwd, settings, "volume", "inspect", volume));
  if (
    !pair.created ||
    found?.Name !== volume ||
    found.CreatedAt !== pair.created ||
    found.Labels?.["com.docker.compose.project"] !== pair.project
  )
    throw new Refused("The selected database is missing or has changed.");
  const managed: NodeJS.ProcessEnv = { ...env, COMPOSE_FILE: chosen.COMPOSE_FILE };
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
    if (stop.signal.aborted || !present(request)) return;
    try {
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

async function pauseRunning(at: Places, pair: Pair, id: string) {
  if (!uuid.test(id)) throw new Refused("Cannot identify the running launcher.");
  const request = join(directory(at), id);
  if (present(pending(at))) throw new Refused("A maintenance stop is already pending.");
  writeFileSync(request, JSON.stringify(pair), { flag: "wx", mode: 0o600, flush: true });
  try {
    const until = Date.now() + 360_000;
    while (Date.now() < until) {
      const current = JSON.parse(readFileSync(at.running, "utf8"))[0];
      if (!current && restartRequested(at, pair)) return;
      if (current?.maintenance !== id || (!present(request) && !present(pending(at)))) break;
      await pause(250);
    }
    throw new Refused("The maintenance stop was cancelled or timed out.");
  } finally {
    rmSync(request, { force: true });
  }
}

export function runLocked(at: Places, env: NodeJS.ProcessEnv, command: string[], volume?: string) {
  const [file, ...args] = command;
  if (!file) return;
  const result = spawnSync(file, args, {
    env: { ...env, FACTORY_DATA_ROOT: at.data, FACTORY_POSTGRES_VOLUME: volume },
    stdio: "inherit",
  });
  if (result.status !== 0) throw new Refused("Maintenance command failed.");
}

async function backup(home: Places, settings: NodeJS.ProcessEnv, command: string[]) {
  const { at, env, config, volume, pair } = selected(home, settings, "deploy/local");
  if (!pair || !config || !volume) throw new Refused("No managed installation.");
  if (present(pending(at))) throw new Refused("Resume the previous maintenance stop first.");
  const { blockers, servedProjects } = await import("./update.ts");
  const projects = servedProjects(at, env);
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
  const known = present(at.running) ? JSON.parse(readFileSync(at.running, "utf8")) : [];
  if (known.length) {
    await verify(verifiedStorage(at, config, env, "running"));
    await idle();
    await pauseRunning(at, pair, known[0].maintenance);
  }
  using _lock = onlyStart(at);
  await stopped(at, env);
  if (selected(home, settings, "deploy/local").config !== config) throw new Refused("The installation changed.");
  await offline(at, env, config, idle, verify);
  runLocked(at, env, command, volume);
}

export async function offline(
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
    for (const phase of inspectionPhases) docker(env, ...resumeCommand(phase).slice(1));
    verifiedStorage(at, config, env, "inspection");
    await inspect();
  } finally {
    docker(env, "compose", "down");
  }
  const after = verifiedStorage(at, config, env, "down");
  await verify?.(after);
}

async function main() {
  try {
    const at = places();
    const [action, ...command] = process.argv.slice(2);
    const problem = folderProblem(at.home);
    if (problem) throw new Refused(problem);
    const { FACTORY_TOKEN: _token, ...env } = process.env;
    if (action === "init" && !command.length) await adopt(at, env);
    else if (action === "stop" && !command.length) cancelResume(at);
    else if (action === "backup" && command.length) await backup(at, env, command);
    else throw new Refused("Usage: maintenance.ts init|stop|backup COMMAND [ARG...]");
  } catch (error) {
    console.error(error instanceof Error ? error.message : "Maintenance failed.");
    process.exitCode = 1;
  }
}

if (import.meta.main) void main();
