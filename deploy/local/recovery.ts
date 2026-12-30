// A restart uses only what a successful setup left behind. Inspection never dispatches work.
import { execFile, execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, lstatSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { readRequest, readState } from "../../apps/api/src/bindings/project-requests.ts";
import type { ProjectId } from "../../packages/contracts/src/index.ts";
import { CONTROL_QUEUE } from "../../packages/contracts/src/temporal.ts";
import { EFFECT_OPERATION_FINAL } from "../../packages/domain/effects/src/machines/effect_operation.generated.ts";
import { EFFECT_STEP_STATES } from "../../packages/domain/effects/src/machines/effect_step.generated.ts";
import { APPROVAL_STATES } from "../../packages/domain/policy/src/machines/approval.generated.ts";
import { RUN_STATES } from "../../packages/domain/runs/src/machines/run.generated.ts";
import { buildRoute, WORKFLOW_TYPE } from "../../packages/platform/temporal/src/routes.ts";
import type { migrationPlan } from "../../packages/platform-db/src/migrate.ts";
import type { LocalProject, Machine, Places, Programs, Stack } from "./factory.ts";
import type { Program, ProgramStage } from "./supervisor.ts";

const digest = (data: string | Buffer) => createHash("sha256").update(data).digest("hex");
const directory = import.meta.dirname;
const repository = join(directory, "../..");

export const inspectionPhases = [["postgres"], ["temporal"]];
const phases = [...inspectionPhases, ["temporal-ui", "nats", "jaeger"], ["trace-gate"]];

interface Compose {
  name: string;
  services: Record<
    string,
    {
      image: string;
      network_mode?: string;
      networks?: Record<string, unknown>;
      ports?: { host_ip: string; target: number; protocol: string; published: string }[];
    }
  >;
  networks: Record<string, { name: string }>;
  volumes: Record<string, { name: string }>;
}

interface Container {
  Id: string;
  Config: { Image: string; Labels: Record<string, string> };
  State: { Running: boolean; Health?: { Status: string } };
  HostConfig: { NetworkMode: string };
  NetworkSettings: { Ports: Record<string, { HostIp: string; HostPort: string }[] | null> | null };
  Mounts: { Destination: string; Name: string }[];
}

const pinned = (image: string) => /@sha256:[a-f0-9]{64}$/.test(image);

function checkContainers(
  config: Compose,
  containers: Container[],
  postgres: string,
  mountedBy: string,
  state: "running" | "inspection" | "postgres",
) {
  const services = new Map(containers.map((c) => [c.Config.Labels["com.docker.compose.service"], c]));
  const lasting =
    state === "postgres" ? ["postgres"] : state === "inspection" ? inspectionPhases.flat() : phases.flat();
  for (const name of lasting) {
    const spec = config.services[name];
    const c = services.get(name);
    if (
      !spec ||
      !c?.State.Running ||
      c.State.Health?.Status !== "healthy" ||
      c.Config.Labels["com.docker.compose.project"] !== config.name
    )
      throw new Error(`${name} is missing or unhealthy in the local stack.`);
    if (!c.Config.Image.endsWith(spec.image.slice(spec.image.lastIndexOf("@"))))
      throw new Error(`${name} has a different image digest.`);
    const mode = c.HostConfig.NetworkMode;
    const modes =
      spec.network_mode === "service:jaeger"
        ? [`container:${services.get("jaeger")?.Id}`]
        : Object.keys(spec.networks ?? {}).map((key) => config.networks[key]?.name);
    if (mode === "host" || !modes.includes(mode)) throw new Error(`${name} has a different network mode.`);
    const expected = (spec.ports ?? []).map((p) => `${p.target}/${p.protocol} 127.0.0.1:${p.published}`);
    const actual = Object.entries(c.NetworkSettings.Ports ?? {}).flatMap(([target, ports]) =>
      (ports ?? []).map((p) => `${target} ${p.HostIp}:${p.HostPort}`),
    );
    if (!isDeepStrictEqual(expected.sort(), actual.sort())) throw new Error(`${name} has different published ports.`);
    if (name === "postgres") {
      if (c.Id !== mountedBy) throw new Error("Another container may be using the database volume.");
      if (!c.Mounts.some((m) => m.Destination === "/var/lib/postgresql" && m.Name === postgres))
        throw new Error("Postgres is using another volume.");
    }
  }
  if (containers.length !== lasting.length) throw new Error("Unexpected containers in the local stack.");
}

type StorageState = "save" | "running" | "down" | "inspection" | "postgres" | "recheck";

const unverified = () => new Error("Cannot verify the local stack.");
const dockerOptions = (env: NodeJS.ProcessEnv, cwd: string) =>
  ({ cwd, env, encoding: "utf8", timeout: 30_000, killSignal: "SIGKILL" }) as const;

function dockerOutput(cwd: string, env: NodeJS.ProcessEnv, ...args: string[]) {
  try {
    return execFileSync("docker", args, { ...dockerOptions(env, cwd), stdio: ["ignore", "pipe", "ignore"] });
  } catch {
    throw unverified();
  }
}

/** For commands that do nothing else meanwhile. */
function volumes(config: Compose, env: NodeJS.ProcessEnv, state: StorageState, cwd = directory, run = dockerOutput) {
  const checks = storageChecks(config, state);
  let step = checks.next();
  while (!step.done) {
    step = checks.next(run(cwd, env, ...step.value).trim());
  }
  return step.value;
}

/** For the launcher, which has to look after its programs even while Docker is slow. */
async function volumesMeanwhile(config: Compose, env: NodeJS.ProcessEnv, state: StorageState) {
  const checks = storageChecks(config, state);
  let step = checks.next();
  while (!step.done) {
    const args = step.value;
    const answer = await new Promise<string>((resolve, reject) => {
      execFile("docker", args, dockerOptions(env, directory), (error, out) =>
        error ? reject(unverified()) : resolve(out),
      );
    });
    step = checks.next(answer.trim());
  }
  return step.value;
}

/**
 * Asks for one Docker command after the other and gets their output.
 * Docker's volume name alone survives removal and recreation. Keep the creation time and ownership as well.
 */
export function* storageChecks(
  config: Compose,
  state: StorageState,
): Generator<string[], { name: string; created: string }[], string> {
  const postgres = config.volumes["postgres-data"]?.name;
  if (!postgres) throw new Error("No database volume in the local stack.");
  const names = state === "recheck" ? [postgres] : Object.values(config.volumes).map(({ name }) => name);
  const found: { Name: string; CreatedAt: string; Labels: Record<string, string> }[] = JSON.parse(
    yield ["volume", "inspect", ...names],
  );
  // A different Compose project can have the volume mounted even when our own stack is down.
  const mountedBy = yield ["ps", "-q", "--no-trunc", "--filter", `volume=${postgres}`];
  if (state === "recheck") {
    const id = yield ["compose", "ps", "-q", "postgres"];
    if (!id) throw new Error("Postgres is down.");
    const db: Container[] = JSON.parse(yield ["inspect", "--type", "container", id]);
    const selected = db.filter((c) => c.Id === id);
    checkContainers(config, selected, postgres, mountedBy, "postgres");
  } else if (state === "running" || state === "inspection" || state === "postgres") {
    const ids = (yield ["compose", "ps", "-q"]).split(/\s+/).filter(Boolean);
    if (!ids.length) throw new Error("The local stack is down.");
    checkContainers(config, JSON.parse(yield ["inspect", "--type", "container", ...ids]), postgres, mountedBy, state);
  } else {
    const id = state === "save" ? yield ["compose", "ps", "-q", "postgres"] : "";
    if (mountedBy !== id) throw new Error("Another container may be using the database volume.");
    if (state === "save") {
      const mount = '{{range .Mounts}}{{if eq .Destination "/var/lib/postgresql"}}{{.Name}}{{end}}{{end}}';
      if (!id || (yield ["inspect", "--format", mount, id]) !== postgres)
        throw new Error("Cannot verify the database mount.");
    }
  }
  return names.map((name) => {
    const volume = found.find((v) => v.Name === name);
    if (!volume?.CreatedAt || volume.Labels?.["com.docker.compose.project"] !== config.name)
      throw new Error("Missing or foreign volume in the local stack.");
    return { name, created: volume.CreatedAt };
  });
}

function readRecord(path: string): {
  settings: string;
  volumes: { name: string; created: string }[];
  projectId: string;
  commit: string;
  build: string;
  projectDigest: string;
  projectFiles?: ProjectFiles;
  waitingForDependencies?: true;
} {
  try {
    return JSON.parse(readFileSync(path, "utf8"));
  } catch {
    throw new Error("No readable record of a successful setup.");
  }
}

function checkSettings(config: Compose) {
  for (const spec of Object.values(config.services)) {
    if (spec.network_mode === "host" || spec.ports?.some(({ host_ip }) => host_ip !== "127.0.0.1"))
      throw new Error("Local services must stay on loopback.");
    if (!pinned(spec.image)) throw new Error("Recovery needs images pinned by digest.");
  }
}

type ProjectFiles = readonly { readonly file: string; readonly projectId: string }[];

const digestFiles = (files: ProjectFiles) =>
  digest(JSON.stringify(files.map(({ file, projectId }) => [file, projectId, digest(readFileSync(file))])));

/** Capture the file before setup reads it. Publish the binding only once setup has succeeded. */
export function installation(
  at: Places,
  config: string,
  env: NodeJS.ProcessEnv,
  {
    machine,
    projects,
    commit,
  }: { machine: Omit<Machine, "project">; projects: readonly LocalProject[]; commit: string },
  hostId: string,
  proxyImage: string,
  write: (path: string, text: string) => void,
  unchanged: () => Promise<boolean>,
  inspectVolumes: typeof volumesMeanwhile = volumesMeanwhile,
  docker?: typeof dockerOutput,
  warn = console.warn,
) {
  const resolved: Compose = JSON.parse(config);
  const path = join(at.home, "installation.json");
  const { build, image } = machine;
  const projectFiles = projects.map(({ file, projectId }) => ({ file, projectId }));
  const files = () => digestFiles(projectFiles);
  let projectDigest: string | undefined;
  try {
    projectDigest = files();
  } catch {
    // Setup can still succeed. Defer the warning until it finishes.
  }
  const images = Object.fromEntries(Object.entries(resolved.services).map(([name, spec]) => [name, spec.image]));
  const record = async (state: "save" | "running" | "down", selected: readonly LocalProject[]) => {
    const storage = await inspectVolumes(resolved, env, state);
    if (!(await unchanged()) || !projectDigest || files() !== projectDigest)
      throw new Error("The checkout, project file or stack settings changed during startup.");
    return {
      commit,
      build,
      projectDigest,
      projectFiles,
      projectId: selected.map((p) => p.projectId).join(","),
      hostId,
      image,
      proxyImage,
      images,
      allowedHosts: digest(env.FACTORY_ALLOWED_HOSTS ?? ""),
      compose: resolved.name,
      settings: digest(config),
      volumes: storage,
    };
  };
  return {
    async checkReplacement(running: boolean) {
      if (!existsSync(path)) return;
      const saved = readRecord(path);
      if (saved.build === build) return;
      checkSettings(resolved);
      const current = await inspectVolumes(resolved, env, running ? "running" : "down");
      const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name);
      if (!isDeepStrictEqual([...saved.volumes].sort(byName), current.sort(byName)))
        throw new Error(
          "The Docker volumes differ from the last successful setup. Restore the original volumes and run factory up again.",
        );
    },
    checkStack(running: boolean) {
      checkSettings(resolved);
      volumes(resolved, env, running ? "running" : "down", directory, docker);
    },
    async save(selected: readonly LocalProject[], waitingForDependencies = false) {
      try {
        const saved = await record("save", selected);
        write(path, JSON.stringify({ ...saved, ...(waitingForDependencies && { waitingForDependencies: true }) }));
      } catch {
        let warning = "Warning: Setup was not recorded. Run up successfully again before using resume.";
        try {
          rmSync(path, { force: true });
        } catch {
          warning += " The old record could not be removed.";
        }
        warn(warning);
      }
    },
    async check(running: boolean) {
      const saved = readRecord(path);
      if (saved.waitingForDependencies)
        throw new Error("The last start held open work. Run factory up to check pinned dependencies again.");
      checkSettings(resolved);
      if (![image, proxyImage].every(pinned)) throw new Error("Recovery needs images pinned by digest.");
      const selected = projects.filter((p) => saved.projectId.split(",").includes(p.projectId));
      if (!isDeepStrictEqual(saved, await record(running ? "running" : "down", selected)))
        throw new Error("The build, project, stack or volumes differ from the last successful setup.");
      return selected;
    },
  };
}

/** The projects that the last start set up. An archived one is not among them. */
export function lastProjects(home: string): readonly string[] | undefined {
  try {
    return readRecord(join(home, "installation.json")).projectId.split(",");
  } catch {
    return undefined;
  }
}

type Inventory = Extract<Awaited<ReturnType<ReturnType<typeof migrationPlan>["inventory"]>>, { state: string }>;
type Project = Inventory["projects"][number];

export const finishAddition = "Start the factory once so it can finish or refuse the project request.";

/** `stopped`: nobody goes on with a request, and the next full start puts the earlier settings in force by itself. */
export function additionProblem(home: string, stopped = false) {
  const folder = join(home, "project-requests");
  try {
    const info = lstatSync(folder, { throwIfNoEntry: false });
    if (!info) return;
    if (!info.isDirectory()) return `Cannot read project requests. ${finishAddition}`;
    for (const name of readdirSync(folder)) {
      if (!name.endsWith(".state.json")) continue;
      const request = readState(join(folder, name));
      if (request?.restoring) {
        if (stopped) continue;
        const project = readRequest(join(folder, name.replace(".state.", ".request.")))?.name ?? request.projectId;
        const { code, step } = request.problem ?? {};
        return (
          `Project ${project} is going back to its earlier settings, because its change failed (${code}, ${step}). ` +
          "This is tried again every minute. To go on without it, stop the factory first."
        );
      }
      if (!request || request.state === "setting_up" || request.state === "starting")
        return `Unfinished project addition in ${name}. ${finishAddition}`;
    }
  } catch {
    return `Cannot read project requests. ${finishAddition}`;
  }
}

const workLists = [
  "intakes",
  "items",
  "stepIds",
  "runs",
  "deliveries",
  "turns",
  "approvals",
  "effects",
  "endedItemIds",
  "endedRunIds",
  "endedStepIds",
] as const;

export function failedWithoutWork(
  project: { lifecycle: string } & Partial<Record<(typeof workLists)[number], unknown>>,
) {
  return (
    project.lifecycle === "provisioning_failed" &&
    workLists.every((key) => {
      const rows = project[key];
      return Array.isArray(rows) && rows.length === 0;
    })
  );
}

function inventory(env: NodeJS.ProcessEnv): Promise<Inventory | string> {
  return new Promise((resolve) => {
    const options = { cwd: repository, env, timeout: 30_000, killSignal: "SIGKILL" as const, maxBuffer: 1 << 24 };
    execFile(process.execPath, ["apps/migrate/src/main.ts", "inventory"], options, (error, out, stderr) => {
      try {
        // A failed scope still gives the earlier whole projects. Never treat a failing command as complete.
        const result: Inventory = JSON.parse(out);
        if (result.state === "incomplete" || (!error && result.state === "complete")) return resolve(result);
      } catch {
        // Before it can list projects the inventory prints only its reason.
      }
      const reason = stderr
        .trim()
        .split("\n")
        .find((line) => line.startsWith("Database inventory stopped."));
      resolve(reason ?? "Could not verify the database inventory.");
    });
  });
}

const itemStart = "urn:factory:pipeline:BoundIntakeSignal:1";
const runStart = "urn:factory:session:RunStart:1";
const approvalStates = new Set<string>(APPROVAL_STATES);
const finalOperations = new Set<string>(EFFECT_OPERATION_FINAL);
const stepStates = new Set<string>(EFFECT_STEP_STATES);
const runPhases = new Set<string>(RUN_STATES);

function request({ projectId: id, intakes, items, runs, stepIds }: Project) {
  // Inventory validates every directory ID before returning a project.
  const projectId = id as ProjectId;
  return {
    projectId,
    routes: [
      ...[...intakes, ...items].map(({ itemId }) => buildRoute({ kind: "work_item", projectId, itemId })),
      ...runs.map(({ runId }) => buildRoute({ kind: "run", projectId, runId })),
      ...stepIds.map((stepId) => buildRoute({ kind: "human_step", projectId, stepId })),
    ],
  };
}

async function inspect(address: string, requests: ReturnType<typeof request>[]) {
  const { inspectTemporal } = await import("../../packages/platform/temporal/src/inspection.ts");
  return inspectTemporal(address, requests, {
    limit: { deadline: Date.now() + 30_000, signal: AbortSignal.timeout(30_000) },
  });
}
async function compare(snapshot: Inventory, address: string, projectId: string, lookup: typeof inspect) {
  const waiting: string[] = [];
  const owner: string[] = [];
  const work: string[] = [];
  const blocked: string[] = [];
  if (snapshot.state === "incomplete") {
    waiting.push("Database inventory incomplete.");
    for (const unread of snapshot.unread) waiting.push(`${unread.projectId} database ${unread.reason}`);
  }
  const current = snapshot.projects.filter((p) => p.lifecycle !== "archived");
  const requests = current.map(request);
  const configured = projectId.split(",").filter(Boolean);
  for (const id of configured)
    if (snapshot.state === "complete" && !snapshot.projects.some((r) => r.projectId === id))
      blocked.push(`${id} is absent from the database`);
  const results = await lookup(address, requests).catch(() => []);
  for (const [index, project] of current.entries()) {
    const routes = requests[index]?.routes ?? [];
    const { projectId: id, deliveries } = project;
    if (project.lifecycle === "provisioning") blocked.push(`${id} provisioning. ${finishAddition}`);
    else if (configured.includes(id) && project.lifecycle !== "active") blocked.push(`${id} is ${project.lifecycle}`);
    for (const row of deliveries) {
      const delivery = `${id} ${row.kind} ${row.id} for ${row.target ?? "a wake"}`;
      if (row.state === "dead") owner.push(`${delivery} is dead`);
      else work.push(`${delivery} awaits the relay`);
    }
    const endedItems = new Set(project.endedItemIds);
    for (const row of project.approvals) {
      const approval = `${id} approval ${row.approvalId} is ${row.state}`;
      if (!approvalStates.has(row.state)) blocked.push(approval);
      else if (endedItems.has(row.itemId)) owner.push(`${approval} on ended item ${row.itemId}`);
      else work.push(approval);
    }
    // Inventory includes a final operation only for an unsettled step or an unreleased reservation.
    for (const { operationId, itemId, state, stepTags } of project.effects) {
      if (state === "planned" && stepTags.length === 0) continue;
      const tags = stepTags.map((tag) => tag ?? "missing tag").join(", ");
      const pending = tags ? ` (pending steps or reservations: ${tags})` : "";
      const operation = `${id} operation ${operationId} is ${state}${pending}`;
      if (stepTags.some((tag) => tag === null || !stepStates.has(tag))) blocked.push(operation);
      else if (itemId !== null && endedItems.has(itemId)) owner.push(`${operation} on ended item ${itemId}`);
      else if (finalOperations.has(state) || state === "needs_owner" || stepTags.includes("needs_owner"))
        owner.push(operation);
      else work.push(operation);
    }
    for (const { runId, phase } of project.runs)
      if (!runPhases.has(phase)) blocked.push(`${id} run/${runId} has unknown phase ${phase}`);
    const endedRuns = new Set(project.endedRunIds);
    const endedSteps = new Set(project.endedStepIds);
    for (const row of project.turns) {
      const turn = `${id} run/${row.runId} (${row.phase}) reserves turn ${row.logicalTurnSeq}`;
      if (!runPhases.has(row.phase)) blocked.push(turn);
      else if (endedRuns.has(row.runId)) owner.push(turn);
      else work.push(turn);
    }
    const result = results.find((r) => r.projectId === id);
    if (!result || result.state === "incomplete") {
      waiting.push(`${id} Temporal inspection failed`);
      const seen = new Set(result?.workflows.map((w) => w.route.workflowId));
      for (const route of routes)
        if (!seen.has(route.workflowId)) waiting.push(`${id} ${route.workflowId} needs Temporal`);
    }
    if (!result) continue;
    if (result.state === "missing_namespace") {
      if (!failedWithoutWork(project)) blocked.push(`${id} namespace ${result.namespace} is missing`);
      continue;
    }
    for (const { route, target, presence } of result.workflows) {
      const name = `${id} ${route.workflowId}`;
      const start = target.kind === "run" ? runStart : target.kind === "work_item" ? itemStart : undefined;
      const pending = deliveries.some(
        (d) => d.kind === "dispatch" && d.state === "pending" && d.target === target.id && d.contract === start,
      );
      if (
        presence.state !== "missing" &&
        (presence.type !== WORKFLOW_TYPE[target.kind] || presence.taskQueue !== route.taskQueue)
      )
        blocked.push(`${name} has a different workflow type or queue`);
      else if (presence.state === "open") {
        const status = `${name} is ${presence.status}`;
        if (presence.status === "RUNNING") work.push(`${name} is open`);
        else if (presence.status === "PAUSED") owner.push(status);
        else if (presence.status === "CONTINUED_AS_NEW") waiting.push(status);
        else blocked.push(status);
      } else if (presence.state === "missing" && pending) work.push(`${name} awaits its start from the relay`);
      else owner.push(`${name} is ${presence.state}`);
    }
    // A workflow can still be cleaning up after storing its end. Only a recorded end explains an extra workflow.
    const expected = new Set(routes.map((r) => r.workflowId));
    for (const { workflowId, target, type, taskQueue } of result.running) {
      const name = `${id} running workflow ${JSON.stringify(workflowId)}`;
      if (!target || type !== WORKFLOW_TYPE[target.kind] || taskQueue !== CONTROL_QUEUE)
        blocked.push(`${name} has an unexpected ID, type or queue`);
      else if (!expected.has(workflowId)) {
        if (
          (target.kind === "work_item" && endedItems.has(target.id)) ||
          (target.kind === "run" && endedRuns.has(target.id)) ||
          (target.kind === "human_step" && endedSteps.has(target.id))
        )
          work.push(`${name} is finishing`);
        else blocked.push(`${name} is unknown to the database`);
      }
    }
  }
  return { waiting, owner, work, blocked };
}

/** A moving item can close between the two systems' answers. Retry one changed snapshot, never a failed read. */
export async function inspectWork(
  projectId: string,
  address: string,
  read: () => Promise<Inventory | string>,
  lookup: typeof inspect = inspect,
) {
  let snapshot = await read();
  if (typeof snapshot === "string") return { state: "incomplete", serve: false, lines: [`Waiting: ${snapshot}`] };
  let report = await compare(snapshot, address, projectId, lookup);
  for (let attempt = 0; !report.waiting.length; attempt++) {
    const next = await read();
    if (isDeepStrictEqual(snapshot, next)) break;
    if (typeof next === "string" || next.state !== "complete" || attempt > 0) {
      report.waiting.push(typeof next === "string" ? next : "Could not confirm a stable database inventory.");
      break;
    }
    snapshot = next;
    const again = await compare(snapshot, address, projectId, lookup);
    if (again.waiting.length)
      for (const finding of [...report.owner, ...report.blocked])
        if (!again.owner.includes(finding) && !again.blocked.includes(finding))
          again.owner.push(`Earlier check: ${finding}`);
    report = again;
  }
  const { waiting, blocked, owner, work } = report;
  return {
    state: waiting.length ? "incomplete" : blocked.length || owner.length ? "divergent" : "consistent",
    // A guarded cancellation of lost work itself needs the worker's relay.
    serve: !waiting.length && !blocked.length,
    lines: [
      ...snapshot.projects.filter((p) => p.lifecycle === "suspended").map((p) => `Suspended project ${p.projectId}`),
      ...waiting.map((line) => `Waiting: ${line}`),
      ...[...blocked, ...owner].map((line) => `Needs owner: ${line}`),
      ...work,
    ],
  };
}

export async function recoveryReport(
  env: NodeJS.ProcessEnv,
  {
    read = inventory,
    lookup = inspect,
    say = console.log,
  }: {
    read?: typeof inventory;
    lookup?: typeof inspect;
    say?: (line: string) => void;
  } = {},
) {
  if (!env.FACTORY_SECRETS_ROOT) throw new Error("Missing factory secrets folder.");
  const problem = additionProblem(dirname(env.FACTORY_SECRETS_ROOT));
  if (problem) {
    say(`Needs owner: ${problem}\nRecovery check: divergent.`);
    return { state: "divergent", serve: false };
  }
  say("Checking the database and Temporal.");
  const result = await inspectWork(env.FACTORY_PROJECTS ?? "", env.TEMPORAL_ADDRESS ?? "", () => read(env), lookup);
  for (const line of result.lines) say(line);
  say(`Recovery check: ${result.state}.`);
  return result;
}

/** Usable without the API or a provider login. Never let a different stack answer for this installation. */
export function verifiedStorage(
  at: Places,
  config: string,
  env: NodeJS.ProcessEnv,
  state: "running" | "down" | "inspection" | "postgres" | "report" | "recheck",
  docker?: typeof dockerOutput,
) {
  const saved = readRecord(join(at.home, "installation.json"));
  const resolved: Compose = JSON.parse(config);
  checkSettings(resolved);
  if (
    saved.settings !== digest(config) ||
    !isDeepStrictEqual(
      state === "recheck"
        ? saved.volumes.filter((v) => v.name === resolved.volumes["postgres-data"]?.name)
        : saved.volumes,
      volumes(
        resolved,
        env,
        state === "report" ? "running" : state,
        state === "report" ? directory : "deploy/local",
        docker,
      ),
    )
  )
    throw new Error("The stack differs from the last successful setup.");
  const checkFile = state !== "report" && state !== "recheck";
  if (checkFile && (!saved.projectFiles || saved.projectDigest !== digestFiles(saved.projectFiles)))
    throw new Error("The project differs from the last successful setup.");
  return saved;
}

export async function localReport(
  at: Places,
  config: string,
  stack: Stack,
  env: NodeJS.ProcessEnv,
  system: Parameters<typeof recoveryReport>[1] & { docker?: typeof dockerOutput } = {},
) {
  const saved = verifiedStorage(at, config, env, "report", system.docker);
  return recoveryReport(
    {
      PGHOST: "127.0.0.1",
      PGPORT: String(stack.postgresPort),
      PGDATABASE: stack.database,
      FACTORY_SECRETS_ROOT: at.secrets,
      TEMPORAL_ADDRESS: `127.0.0.1:${stack.temporalPort}`,
      FACTORY_PROJECTS: saved.projectId,
    },
    system,
  );
}

/** Bring up the existing services in dependency order. The ordinary dependency graph includes setup jobs. */
export function resumeCommand(services: string[]) {
  return [
    "docker",
    "compose",
    "up",
    "-d",
    "--no-deps",
    "--no-build",
    "--pull",
    "never",
    "--wait",
    "--wait-timeout",
    "300",
    ...services,
  ] as const;
}

function resumeStack(stack: Program): Program[] {
  return phases.map(
    (services): Program => ({
      name: `resume ${services.join(", ")}`,
      command: resumeCommand(services),
      undo: ["docker", "compose", "stop", ...services],
      env: stack.env,
      cwd: directory,
      withinMs: 330_000,
    }),
  );
}

export function resumeChecks(
  programs: Programs,
  projects: readonly LocalProject[],
  binding: ReturnType<typeof installation>,
  rehearse: (program: Program) => Program,
  paused: Set<string>,
): (Program | ProgramStage)[] {
  const [stack] = programs.stack;
  const check: Program = {
    name: "recovery check",
    command: [process.execPath, import.meta.filename],
    cwd: repository,
    env: {
      ...programs.migration.env,
      ...programs.temporal(projects),
    },
    maySitOut: "continue",
    withinMs: 180_000,
  };
  return [
    ...(stack ? resumeStack(stack).map(rehearse) : []),
    async () => {
      if (stack) await binding.check(true);
      return [
        {
          ...rehearse(check),
          onLine(line: string) {
            const id = /^Suspended project ([a-f0-9-]+)$/.exec(line)?.[1];
            if (id) paused.add(id);
          },
        },
      ];
    },
  ];
}

if (import.meta.main) {
  const result = await recoveryReport(process.env).catch(() => {
    console.error("Recovery check: incomplete.");
    return { serve: false };
  });
  if (!result.serve) {
    console.log("The worker and runner will stay off. Stop and resume again after repair.");
    process.exitCode = 75;
  }
}
