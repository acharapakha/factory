// A restart uses only what a successful setup left behind. Inspection never dispatches work.
import { execFile, execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import type { ProjectId } from "../../packages/contracts/src/index.ts";
import { buildRoute, WORKFLOW_TYPE } from "../../packages/platform/temporal/src/routes.ts";
import type { migrationPlan } from "../../packages/platform-db/src/migrate.ts";
import type { Machine, Places, Stack } from "./factory.ts";
import type { Program, ProgramStage } from "./supervisor.ts";

const digest = (data: string | Buffer) => createHash("sha256").update(data).digest("hex");
const directory = import.meta.dirname;
const repository = join(directory, "../..");

interface Compose {
  name: string;
  services: Record<string, { image: string; network_mode?: string; ports?: { host_ip: string }[] }>;
  volumes: Record<string, { name: string }>;
}

/** Docker's volume name alone survives removal and recreation. Keep the creation time and ownership as well. */
function volumes(config: Compose, env: NodeJS.ProcessEnv, running: boolean) {
  function docker(...args: string[]) {
    try {
      return execFileSync("docker", args, {
        cwd: directory,
        env,
        encoding: "utf8",
        stdio: ["ignore", "pipe", "ignore"],
        timeout: 30_000,
        killSignal: "SIGKILL",
      }).trim();
    } catch {
      throw new Error("Cannot verify the local stack's volumes.");
    }
  }
  const names = Object.values(config.volumes).map(({ name }) => name);
  const postgres = config.volumes["postgres-data"]?.name;
  if (!postgres) throw new Error("No database volume in the local stack.");
  const found: { Name: string; CreatedAt: string; Labels: Record<string, string> }[] = JSON.parse(
    docker("volume", "inspect", ...names),
  );
  // A different Compose project can have the volume mounted even when our own stack is down.
  const mountedBy = docker("ps", "-q", "--no-trunc", "--filter", `volume=${postgres}`);
  const id = running ? docker("compose", "ps", "-q", "postgres") : "";
  if (mountedBy !== id) throw new Error("Another container may be using the database volume.");
  if (running) {
    const mount = '{{range .Mounts}}{{if eq .Destination "/var/lib/postgresql"}}{{.Name}}{{end}}{{end}}';
    if (!id) throw new Error("Waiting for Postgres to start.");
    if (docker("inspect", "--format", mount, id) !== postgres) throw new Error("Postgres is using another volume.");
  }
  return names.map((name) => {
    const volume = found.find((v) => v.Name === name);
    if (!volume?.CreatedAt || volume.Labels?.["com.docker.compose.project"] !== config.name)
      throw new Error("Missing or foreign volume in the local stack.");
    return { name, created: volume.CreatedAt };
  });
}

/** Capture the file before setup reads it. Publish the binding only once setup has succeeded. */
export function installation(
  at: Places,
  config: string,
  env: NodeJS.ProcessEnv,
  machine: Machine,
  commit: string | undefined,
  hostId: string,
  proxyImage: string,
  write: (path: string, text: string) => void,
) {
  const resolved: Compose = JSON.parse(config);
  const path = join(at.home, "installation.json");
  const { build, project, image } = machine;
  const projectDigest = digest(readFileSync(project.file));
  const images = Object.fromEntries(Object.entries(resolved.services).map(([name, spec]) => [name, spec.image]));
  const record = (running: boolean) => {
    if (!commit || !build.startsWith(commit.slice(0, 12)) || digest(readFileSync(project.file)) !== projectDigest)
      throw new Error("The checkout or project file changed during startup.");
    return {
      commit,
      build,
      projectDigest,
      projectId: project.projectId,
      hostId,
      image,
      proxyImage,
      images,
      allowedHosts: digest(env.FACTORY_ALLOWED_HOSTS ?? ""),
      compose: resolved.name,
      settings: digest(config),
      volumes: volumes(resolved, env, running),
    };
  };
  return {
    save() {
      write(path, JSON.stringify(record(true)));
    },
    check(running: boolean) {
      let saved: unknown;
      try {
        saved = JSON.parse(readFileSync(path, "utf8"));
      } catch {
        throw new Error("No readable record of a successful setup.");
      }
      if (!isDeepStrictEqual(saved, record(running)))
        throw new Error("The build, project, stack or volumes differ from the last successful setup.");
      for (const spec of Object.values(resolved.services)) {
        if (spec.network_mode === "host" || spec.ports?.some(({ host_ip }) => host_ip !== "127.0.0.1"))
          throw new Error("Local services must stay on loopback.");
      }
      if (![image, proxyImage, ...Object.values(images)].every((ref) => /@sha256:[a-f0-9]{64}$/.test(ref)))
        throw new Error("Recovery needs images pinned by digest.");
    },
  };
}

type Inventory = Extract<Awaited<ReturnType<ReturnType<typeof migrationPlan>["inventory"]>>, { state: string }>;
type Project = Inventory["projects"][number];

function inventory(env: NodeJS.ProcessEnv): Promise<Inventory | undefined> {
  return new Promise((resolve) => {
    const options = { cwd: repository, env, timeout: 30_000, killSignal: "SIGKILL" as const, maxBuffer: 1 << 24 };
    execFile(process.execPath, ["apps/migrate/src/main.ts", "inventory"], options, (error, out) => {
      try {
        // A failed scope still gives the earlier whole projects. Never treat a failing command as complete.
        const result: Inventory = JSON.parse(out);
        resolve(result.state === "incomplete" || (!error && result.state === "complete") ? result : undefined);
      } catch {
        resolve(undefined);
      }
    });
  });
}

const itemStart = "urn:factory:pipeline:BoundIntakeSignal:1";
const runStart = "urn:factory:session:RunStart:1";

function request({ projectId: id, intakes, items, runs }: Project) {
  // Inventory validates every directory ID before returning a project.
  const projectId = id as ProjectId;
  return {
    projectId,
    routes: [
      ...[...intakes, ...items].map(({ itemId }) => buildRoute({ kind: "work_item", projectId, itemId })),
      ...runs.map(({ runId }) => buildRoute({ kind: "run", projectId, runId })),
    ],
  };
}

async function compare(snapshot: Inventory, address: string, projectId: string) {
  const { inspectTemporal } = await import("../../packages/platform/temporal/src/inspection.ts");
  const waiting: string[] = [];
  const owner: string[] = [];
  const work: string[] = [];
  const blocked: string[] = [];
  if (snapshot.state === "incomplete") {
    waiting.push("Database inventory incomplete.");
    for (const unread of snapshot.unread) waiting.push(`${unread.projectId} database ${unread.reason}`);
  }
  const requests = snapshot.projects.map(request);
  if (snapshot.state === "complete" && !requests.some((r) => r.projectId === projectId))
    blocked.push(`${projectId} is absent from the database`);
  const results = await inspectTemporal(address, requests, {
    limit: { deadline: Date.now() + 30_000, signal: AbortSignal.timeout(30_000) },
  }).catch(() => []);
  for (const project of snapshot.projects) {
    const { projectId: id, deliveries } = project;
    for (const row of deliveries) {
      const delivery = `${id} ${row.kind} ${row.id} for ${row.target ?? "a wake"}`;
      if (row.state === "dead") owner.push(`${delivery} is dead`);
      else work.push(`${delivery} awaits the relay`);
    }
    for (const row of project.approvals) work.push(`${id} approval ${row.approvalId} is ${row.state}`);
    for (const row of project.effects) work.push(`${id} operation ${row.operationId} is ${row.state}`);
    for (const row of project.turns) work.push(`${id} run/${row.runId} reserves turn ${row.logicalTurnSeq}`);
    const result = results.find((r) => r.projectId === id);
    if (!result || result.state === "incomplete") {
      waiting.push(`${id} Temporal inspection failed`);
      const seen = new Set(result?.workflows.map((w) => w.route.workflowId));
      for (const route of request(project).routes)
        if (!seen.has(route.workflowId)) waiting.push(`${id} ${route.workflowId} needs Temporal`);
    }
    if (!result) continue;
    if (result.state === "missing_namespace") {
      blocked.push(`${id} namespace ${result.namespace} is missing`);
      continue;
    }
    for (const { route, target, presence } of result.workflows) {
      const name = `${id} ${route.workflowId}`;
      const start = target.kind === "run" ? runStart : itemStart;
      const pending = deliveries.some(
        (d) => d.kind === "dispatch" && d.state === "pending" && d.target === target.id && d.contract === start,
      );
      if (
        presence.state !== "missing" &&
        (presence.type !== WORKFLOW_TYPE[target.kind] || presence.taskQueue !== route.taskQueue)
      )
        blocked.push(`${name} has a different workflow type or queue`);
      else if (presence.state === "open") work.push(`${name} is open`);
      else if (presence.state === "missing" && pending) work.push(`${name} awaits its start from the relay`);
      else owner.push(`${name} is ${presence.state}`);
    }
    // A workflow can still be cleaning up after storing its end.
    for (const live of result.running)
      if (!result.workflows.some((w) => w.route.workflowId === live.workflowId))
        work.push(`${id} also has running workflow ${JSON.stringify(live.workflowId)}`);
  }
  return { waiting, owner, work, blocked };
}

/** A moving item can close between the two systems' answers. Retry one changed snapshot, never a failed read. */
async function inspectWork(projectId: string, address: string, read: () => Promise<Inventory | undefined>) {
  let snapshot = await read();
  if (!snapshot) return { state: "incomplete", serve: false, lines: ["Waiting for a verified database inventory."] };
  let report = await compare(snapshot, address, projectId);
  for (let attempt = 0; !report.waiting.length; attempt++) {
    const next = await read();
    if (isDeepStrictEqual(snapshot, next)) break;
    if (next?.state !== "complete" || attempt > 0) {
      report.waiting.push("Could not confirm a stable database inventory.");
      break;
    }
    snapshot = next;
    const again = await compare(snapshot, address, projectId);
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
      ...waiting.map((line) => `Waiting: ${line}`),
      ...[...blocked, ...owner].map((line) => `Needs owner: ${line}`),
      ...work,
    ],
  };
}

async function report(env: NodeJS.ProcessEnv) {
  console.log("Checking the database and Temporal.");
  const result = await inspectWork(env.FACTORY_PROJECTS ?? "", env.TEMPORAL_ADDRESS ?? "", () => inventory(env));
  for (const line of result.lines) console.log(line);
  console.log(`Recovery check: ${result.state}.`);
  return result;
}

/** Usable without the API or a provider login. Never let a different stack answer for this installation. */
export async function localReport(at: Places, config: string, stack: Stack, env: NodeJS.ProcessEnv) {
  const saved = JSON.parse(readFileSync(join(at.home, "installation.json"), "utf8"));
  if (saved.settings !== digest(config) || !isDeepStrictEqual(saved.volumes, volumes(JSON.parse(config), env, true)))
    throw new Error("The stack differs from the last successful setup.");
  return report({
    PGHOST: "127.0.0.1",
    PGPORT: String(stack.postgresPort),
    PGDATABASE: stack.database,
    FACTORY_SECRETS_ROOT: at.secrets,
    TEMPORAL_ADDRESS: `127.0.0.1:${stack.temporalPort}`,
    FACTORY_PROJECTS: saved.projectId,
  });
}

/** Bring up the existing services in dependency order. The ordinary dependency graph includes setup jobs. */
function resumeStack(stack: Program): Program[] {
  return [["postgres"], ["temporal"], ["temporal-ui", "nats", "jaeger", "trace-gate"]].map(
    (services): Program => ({
      name: `resume ${services.join(", ")}`,
      command: [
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
      ],
      undo: ["docker", "compose", "stop", ...services],
      env: stack.env,
      cwd: directory,
      withinMs: 330_000,
    }),
  );
}

export function startup(
  programs: Program[],
  binding: ReturnType<typeof installation>,
  resume: boolean,
  rehearse: (program: Program) => Program,
): (Program | ProgramStage)[] {
  if (!resume) {
    const save: ProgramStage = () => {
      binding.save();
      return [];
    };
    return programs.flatMap((p) => (p.name === "project setup" ? [rehearse(p), save] : [rehearse(p)]));
  }
  const stack = programs.find((p) => p.name === "local stack");
  const program = (name: string) => {
    const found = programs.find((p) => p.name === name);
    if (!found) throw new Error(`Missing program: ${name}`);
    return found;
  };
  const proxy = program("proxy");
  const runner = program("runner");
  const check: Program = {
    name: "recovery check",
    command: [process.execPath, import.meta.filename],
    cwd: repository,
    env: {
      ...program("database migration").env,
      TEMPORAL_ADDRESS: runner.env.TEMPORAL_ADDRESS ?? "",
      FACTORY_PROJECTS: runner.env.FACTORY_PROJECTS ?? "",
    },
    maySitOut: "continue",
    withinMs: 180_000,
  };
  return [
    ...(stack ? resumeStack(stack).map(rehearse) : []),
    () => {
      binding.check(true);
      return [rehearse(check)];
    },
    rehearse(program("API")),
    rehearse(program("board")),
    ({ satOut }) => {
      if (satOut.includes(check.name)) return [];
      const [docker, run, ...args] = proxy.command;
      if (run !== "run") throw new Error("Unrecognized proxy command.");
      return [
        rehearse({ ...proxy, command: [docker, run, "--pull=never", ...args] }),
        rehearse({ ...runner, maySitOut: "continue" }),
        rehearse(program("worker")),
      ];
    },
  ];
}

if (import.meta.main) {
  const result = await report(process.env).catch(() => {
    console.error("Recovery check: incomplete.");
    return { serve: false };
  });
  if (!result.serve) {
    console.log("The worker and runner will stay off. Stop and resume again after repair.");
    process.exitCode = 75;
  }
}
