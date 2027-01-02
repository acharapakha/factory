import { expect } from "bun:test";
import { EventEmitter } from "node:events";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { PassThrough } from "node:stream";
import type { standInFor as registerPrograms, Program as StandIn } from "@acharapakha/factory-testkit-processes";
import type { ProjectAdditions } from "../../../apps/api/src/bindings/project-requests.ts";
import { migrate } from "../../../apps/migrate/src/bindings/migration.ts";
import { loadPacks } from "../../../packages/platform/packs/src/index.ts";
import { verifyRoute, WORKFLOW_TYPE } from "../../../packages/platform/temporal/src/routes.ts";
import { readBuild } from "../build.ts";
import { checkCommand } from "../check.ts";
import type { RenderedCompose } from "../check-compose.ts";
import { factoryCommand, makeSecrets, places, previousStart, type StartSystem, writeReadiness } from "../factory.ts";
import { incidentCommand } from "../incident.ts";
import { checkReport } from "../launch.ts";
import { checkLauncher, type MaintenanceSystem, maintenanceCommand } from "../maintenance.ts";
import { recoveryReport, storageChecks } from "../recovery.ts";
import { runStack } from "../stack.ts";
import type { Program, SupervisorSystem } from "../supervisor.ts";
import { compose as composeFixture } from "./compose.ts";

export const repository = realpathSync(join(import.meta.dirname, "../../.."));
export const PROJECT = "11111111-aaaa-4111-8111-111111111111";
export const id = (n: number) => PROJECT.slice(0, -1) + n;
export const IMAGE = `sandbox-base@sha256:${"a".repeat(64)}`;
export const PORT = 41700;

export function additionsStarting(queue?: ProjectAdditions) {
  return queue?.open === false && queue.because === "maintenance" && !queue.holdSince;
}

const cleanups: (() => void | Promise<void>)[] = [];

export function registerHomeCleanup(cleanup: (typeof cleanups)[number]) {
  cleanups.push(cleanup);
}

export async function cleanHomes() {
  const errors: unknown[] = [];
  for (const cleanup of cleanups.splice(0).reverse()) {
    try {
      await cleanup();
    } catch (error) {
      errors.push(error);
    }
  }
  if (errors.length) throw new AggregateError(errors, "Home cleanup failed");
}

export function home() {
  const path = realpathSync(mkdtempSync(join(tmpdir(), "factory-home-")));
  registerHomeCleanup(() => rmSync(path, { recursive: true, force: true }));
  return path;
}

const volumeKeys = ["postgres-data", "nats-data", "nats-resolver", "nats-provisioning", "trace-gate-state"] as const;
type ComposeVolume = { name: string };
type ComposeService = RenderedCompose["services"][string] & { healthcheck?: object };
type Compose = Omit<RenderedCompose, "services"> & {
  services: Record<string, ComposeService>;
  volumes: Record<string, ComposeVolume> & { "postgres-data": ComposeVolume };
};

function stackConfig(): string {
  const compose = composeFixture();
  const services = Object.fromEntries(
    Object.entries(compose.services).map(([name, service]) => [
      name,
      {
        ...service,
        image: service.image.replace("a".repeat(64), "b".repeat(64)),
        ...(service.ports && { ports: service.ports.map((port) => ({ protocol: "tcp", ...port })) }),
      },
    ]),
  );
  return JSON.stringify({
    ...compose,
    services: {
      ...services,
      postgres: {
        ...services.postgres,
        volumes: [{ type: "volume", target: "/var/lib/postgresql", source: "postgres-data" }],
      },
      "trace-gate": { ...compose.services["trace-gate"], healthcheck: {} },
    },
    volumes: Object.fromEntries(volumeKeys.map((key) => [key, { name: `${compose.name}_${key}` }])),
  });
}

let shippedPacks: ReturnType<typeof loadPacks> | undefined;
export const fixturePacks: typeof loadPacks = () => (shippedPacks ??= loadPacks());

const defaultConfig = stackConfig();

/** The checkout and private files used by local recovery scenarios. */
export function recoveryHome(
  config = defaultConfig,
  standInFor?: typeof registerPrograms,
  startOverrides: Pick<
    StartSystem,
    "repository" | "firstProject" | "refreshModels" | "tickets" | "startUpdate" | "execve" | "progress" | "ipc" | "now"
  > = {},
) {
  const user = home();
  const at = places(join(user, ".factory"));
  const root = join(user, "checkout");
  function file(name: string) {
    const path = join(root, name);
    mkdirSync(dirname(path), { recursive: true });
    return path;
  }
  const state = new Map<string, string>();
  const writeFixture = (name: string, text: string) => writeFileSync(file(name), text, { mode: 0o700 });
  // Other launcher fixtures share their state through the checkout files.
  const path = (name: string) => join(root, name);
  const put = (name: string, text: string) => {
    if (standInFor) state.set(name, text);
    else writeFixture(name, text);
  };
  const has = (name: string) => (standInFor ? state.has(name) : existsSync(path(name)));
  const get = (name: string) =>
    standInFor ? (state.get(name) ?? "") : has(name) ? readFileSync(path(name), "utf8") : "";
  const remove = (name: string) => {
    if (standInFor) state.delete(name);
    else rmSync(path(name), { force: true });
  };
  const putJson = (name: string, value: unknown) => put(name, JSON.stringify(value));
  const read = (name: string) => JSON.parse(get(name));
  const compose: Compose = JSON.parse(config);
  put("config", config);
  const label = { "com.docker.compose.project": compose.name };
  const volumes = Object.values(compose.volumes).map(({ name }) => ({
    Name: name,
    CreatedAt: "yesterday",
    Labels: label,
  }));
  const containers = Object.entries(compose.services)
    .filter(([, service]) => service.healthcheck)
    .map(([name, { image, networks, ports = [] }]) => {
      const network = Object.keys(networks ?? {})[0];
      return {
        Id: name === "postgres" ? "db" : name,
        Config: {
          Image: image,
          Labels: { ...label, "com.docker.compose.service": name },
        },
        State: { Running: true, Health: { Status: "healthy" } },
        HostConfig: { NetworkMode: network ? compose.networks?.[network]?.name : "container:jaeger" },
        NetworkSettings: {
          Ports: Object.fromEntries(
            ports.map(({ target, published }) => [`${target}/tcp`, [{ HostIp: "127.0.0.1", HostPort: published }]]),
          ),
        },
        Mounts: [{ Destination: "/var/lib/postgresql", Name: compose.volumes["postgres-data"].name }],
      };
    });
  const healthy = containers
    .map(({ Config }) => JSON.stringify({ Service: Config.Labels["com.docker.compose.service"], Health: "healthy" }))
    .join("\n");
  putJson("containers", containers);
  putJson("volumes", volumes);
  const env: NodeJS.ProcessEnv = {
    HOME: user,
    FACTORY_HOME: at.home,
    PATH: `${root}/bin:/bin:/usr/bin`,
    FACTORY_CODEX_PROGRAM: join(root, "bin/codex"),
    FACTORY_SANDBOX_IMAGE: IMAGE,
    FACTORY_LINEAR_PLUGIN: "/plugin",
    FACTORY_PORT: String(PORT),
    FACTORY_ALLOWED_HOSTS: "legacy.example.org",
    FACTORY_BOARD_APP: join(root, "board"),
  };
  makeSecrets(at);
  const projectFile = (n: number, change = (text: string) => text) => {
    const folder = join(at.home, "projects");
    if (n !== 1 && !existsSync(folder)) mkdirSync(folder, { mode: 0o700 });
    const text = readFileSync(join(repository, "deploy/local/project.example.yaml"), "utf8")
      .replace(/^internet: open\n/m, "") // Existing projects inherit the legacy host list.
      .replace(/^# (provider|profileId|model|effort): /gm, "$1: ")
      .replace("<uuid>", id(n))
      .replace(/<a model[^>]*>/, "claude-test")
      .replaceAll(/<account[^>]*>/g, "octo")
      .replace("<owner>:<repository>", `octo:repo${n}`)
      .replace("<organization ID>:<organization name>", "org:address")
      .replace("<team ID>", `team${n}`);
    writeFileSync(n === 1 ? join(at.home, "project.yaml") : join(folder, `repo${n}.yaml`), change(text), {
      mode: 0o600,
    });
  };
  projectFile(1);
  const project = {
    projectId: PROJECT,
    lifecycle: "active",
    endedItemIds: [],
    endedRunIds: [],
    stepIds: [],
    endedStepIds: [],
    intakes: [],
    items: [],
    runs: [],
    deliveries: [],
    approvals: [],
    turns: [],
    effects: [],
  };
  const snapshot = (changes: object) => ({ state: "complete", projects: [{ ...project, ...changes }] });
  putJson("inventory", snapshot({}));
  putJson("temporal", {});

  const move = (from: string, to: string) => {
    if (!has(from)) return;
    put(to, get(from));
    remove(from);
  };
  const log = (line: string) => put("calls", `${get("calls")}${line}\n`);
  const hooks = new Map<string, FakeProgram>();
  const onProgram = (name: string, handler: FakeProgram) => hooks.set(name, handler);
  const simulate = (name: string, env: NodeJS.ProcessEnv, args: readonly string[], signal: AbortController) =>
    hooks.get(name)?.(env, args, signal);
  for (const program of ["gh", "claude"]) writeFixture(`bin/${program}`, "");
  put("head", "a".repeat(40));
  put("calls", "");
  writeFixture("board/main.js", "// board stand-in");
  writeFixture(
    "board/factory-client.json",
    JSON.stringify({
      client: "web",
      version: "1.0.0",
      program: "main.js",
      start: 1,
      contract: "1.0.0",
    }),
  );
  const boardContractFile = file("client-contract.json");
  writeFixture("client-contract.json", JSON.stringify({ version: "1.3.0" }));
  let phase = "";
  let dockerUnavailable = false;
  const docker: NonNullable<StartSystem["docker"]> = (_cwd, settings, ...args) => {
    const [command, sub, flag, value] = args;
    log(args.join(" "));
    if (dockerUnavailable) throw new Error("Could not verify or change the maintenance stack.");
    if (command === "info") return "test 15032385536 16";
    if (command === "context") return "unix:///socket";
    if (command === "image" && sub === "inspect" && has("missing-image")) throw new Error("Image missing.");
    if (command === "volume")
      return JSON.stringify((read("volumes") as typeof volumes).filter(({ Name }) => args.slice(2).includes(Name)));
    if (command === "inspect")
      return sub === "--format"
        ? get("volume") || compose.volumes["postgres-data"].name
        : phase === "postgres"
          ? JSON.stringify((read("containers") as typeof containers).filter(({ Id }) => Id === "db"))
          : phase === "temporal"
            ? get("inspection") ||
              JSON.stringify(
                (read("containers") as typeof containers).filter(({ Id }) => ["db", "temporal"].includes(Id)),
              )
            : get("containers");
    if (command === "ps") {
      if (sub === "-aq" && has("noProxyInfo")) throw new Error("Docker cannot check for the proxy.");
      return sub === "-q" ? (has("mounted") ? get("mounted") : "db") : "";
    }
    if (command !== "compose") return "";
    if (sub === "config")
      return flag === "--environment"
        ? "COMPOSE_FILE=compose.yaml:overlay.yaml"
        : settings.COMPOSE_FILE?.endsWith("/maintenance/selection.json")
          ? get("managed") || get("config")
          : get("config");
    if (sub === "ps")
      return flag === "-q" ? (value === "postgres" ? "db" : containers.map(({ Id }) => Id).join("\n")) : get("partial");
    if (sub === "up") {
      put("mounted", "db");
      phase = args.includes("--no-deps") ? (args.at(-1) ?? "") : "";
      if (phase === "trace-gate") phase = "";
      move("changed", "config");
      move("edit", "dirty");
    }
    if (sub === "up" || sub === "down") simulate(`docker ${sub}`, settings, args, new AbortController());
    if (sub === "stop" || sub === "down") {
      phase = "";
      put("mounted", "");
      put("partial", "");
    }
    return "";
  };

  let currentTime: string | undefined = "today";
  let processTime: (() => string | undefined) | undefined;
  let processGroup: ((pid: number) => boolean) | undefined;
  let commandTime: (() => string | undefined) | undefined;
  const processes = {
    startOf: async (pid: number) => (pid === process.pid ? (processTime ? processTime() : currentTime) : undefined),
    commandStart: async () => (commandTime ? commandTime() : currentTime),
    exists: (pid: number, group = false) =>
      group ? (processGroup?.(pid) ?? pid === process.pid) : pid === process.pid,
  };
  const git: StandIn = ({ args }) => {
    switch (args[2]) {
      case "rev-parse":
        return { stdout: get("head") };
      case "diff":
        return { stdout: get("dirty") };
      case "ls-files":
        return { stdout: existsSync(join(root, "new")) ? "new\0" : "" };
      default:
        throw new Error(`Unexpected Git arguments: ${args.join(" ")}`);
    }
  };
  const ps: StandIn = () => (currentTime === undefined ? { status: 1 } : { stdout: currentTime });
  standInFor?.({
    git,
    ps,
    docker({ args, cwd, env }) {
      try {
        return { stdout: docker(cwd ?? root, { ...env }, ...args) };
      } catch (error) {
        return { status: 1, stderr: String(error) };
      }
    },
  });
  const ask: NonNullable<StartSystem["run"]> = async (command, args, settings) => {
    if (command === "docker") {
      try {
        return docker(root, settings, ...args);
      } catch {
        return undefined;
      }
    }
    if (command === "git" || command === "ps") {
      const answer = await (command === "git" ? git : ps)({
        program: command,
        args,
        cwd: root,
        env: settings,
        input: "",
      });
      return answer.status ? undefined : answer.stdout;
    }
    if (args[1] === "code") {
      const { FACTORY_BOARD_ROOT, FACTORY_BOARD_PORT, FACTORY_TOKEN } = settings;
      if (!FACTORY_BOARD_ROOT || !FACTORY_BOARD_PORT || FACTORY_TOKEN !== undefined) return undefined;
      if (get(`board-code:${FACTORY_BOARD_ROOT}`) !== FACTORY_BOARD_PORT) return undefined;
      return `Stand-in code for port ${FACTORY_BOARD_PORT}`;
    }
    const [program = "", action, verb, device] = args;
    if (program.endsWith("/fetch-gitleaks.ts")) {
      simulate("scanner", settings, args, new AbortController());
      return "/scanner";
    }
    if (program.endsWith("apps/api/src/main.ts") && action === "login") {
      log(`login ${verb}${verb === "create" ? ` ${device}` : ""}`);
      if (verb === "list") return "[]";
      return simulate(`login ${device}`, settings, args, new AbortController())?.code ? undefined : "ok";
    }
    if (program.endsWith("apps/migrate/src/main.ts") && action === "check") {
      const result = await migrate(["check"], settings, async (_, database) => {
        await database.password("factory_migrator");
        return database.host && !simulate("migrate check", settings, args, new AbortController())?.code
          ? "ready"
          : "unreachable";
      });
      return result.failed ? undefined : result.output;
    }
    throw new Error(`Unexpected program: ${command} ${args.join(" ")}`);
  };
  type Recovery = NonNullable<Parameters<typeof recoveryReport>[1]>;
  const inspect: NonNullable<MaintenanceSystem["inspect"]> = async (_, requests) => {
    const states: Record<string, unknown> = read("temporal");
    return requests.map(({ projectId, routes }) => {
      const namespace = `proj-${projectId}`;
      const missing = states[namespace];
      if (missing === "missing_namespace") return { projectId, namespace, state: missing };
      return {
        projectId,
        namespace,
        state: "registered",
        running: Array.isArray(states.running) ? states.running : [],
        workflows: (routes ?? []).map((route) => {
          const target = verifyRoute(route);
          const type = WORKFLOW_TYPE[target.kind] ?? expect.unreachable();
          const state = states[route.workflowId];
          const present = { type, taskQueue: "control", runId: "stand-in", started: [] };
          return {
            route,
            target,
            presence:
              state === "open"
                ? {
                    ...present,
                    state,
                    status:
                      states.status === "CONTINUED_AS_NEW" || states.status === "PAUSED" ? states.status : "RUNNING",
                  }
                : state === "closed"
                  ? { ...present, state, status: "COMPLETED" }
                  : { state: "missing" },
          };
        }),
      };
    });
  };
  const readInventory = async (
    settings: NodeJS.ProcessEnv,
    signal = new AbortController(),
  ): ReturnType<NonNullable<Recovery["read"]>> => {
    log("inventory");
    const result = read("inventory");
    move("next", "inventory");
    if (has("fail")) {
      const reason = get("fail");
      move("fail", "failed");
      return reason;
    }
    if (simulate("inventory", settings, [], signal)?.code) return "Could not verify the database inventory.";
    return result;
  };
  const projectDirectory: NonNullable<StartSystem["directory"]> = async (settings) => {
    if (settings.FACTORY_SECRETS_ROOT) readFileSync(join(settings.FACTORY_SECRETS_ROOT, "postgres/factory_migrator"));
    if (simulate("directory", settings, [], new AbortController())?.code)
      throw new Error("Cannot read project directory.");

    type Row =
      Awaited<ReturnType<NonNullable<StartSystem["directory"]>>> extends Map<string, infer Value>
        ? Value & { projectId: string }
        : never;
    const { projects }: { projects: Row[] } = read("inventory");
    return new Map(projects.map((project) => [project.projectId, project]));
  };
  const prior: typeof previousStart = (at, env, mode, available) =>
    previousStart(at, env, mode, available, { ...processes, portFree: async () => true, ask });
  type Ready = undefined | "incident" | "crash" | "wait";
  const watchers = new Set<() => void>();
  const poll = (check: () => void) => {
    watchers.add(check);
    return () => {
      watchers.delete(check);
    };
  };
  const notify = () => {
    for (const check of [...watchers]) check();
  };
  const children = new Map<string, { crash(code: number): void }>();
  let active: AbortController | undefined;
  let openingAdditions: Promise<void> | undefined;
  const stop = () => active?.abort();
  const runCommand = async (args: string[], onReady?: () => Ready | Promise<Ready>, settings = env) => {
    const signal = new AbortController();
    const isStart = args[0] === "up" || args[0] === "resume";
    if (isStart) active = signal;
    let stdout = "";
    let stderr = "";
    let readyWork: Promise<void> | undefined;
    const additionsReady = Promise.withResolvers<void>();
    let announced = false;
    let outcome: "incident" | "crash" | "wait" | null = null;
    const output = {
      log: (...lines: unknown[]) => {
        const line = lines.join(" ");
        stdout += `${line}\n`;
        if (!isStart) return;
        if (line.includes("The factory runs")) {
          const admission = readFileSync(join(at.home, "readiness.json"), "utf8");
          put("admission", admission);
          const { additions }: { additions?: ProjectAdditions } = JSON.parse(admission);
          announced = true;
          if (active === signal && additionsStarting(additions)) openingAdditions = additionsReady.promise;
          readyWork = Promise.resolve(onReady?.()).then(
            (next) => {
              outcome = next || null;
              if (next === "crash") {
                const worker = children.get(`worker ${PROJECT}`) ?? children.get("worker");
                worker?.crash(1);
              } else if (next !== "incident" && next !== "wait") signal.abort();
            },
            (error: unknown) => {
              signal.abort();
              throw error;
            },
          );
        }
        if (line.includes("partner stopped") && !signal.signal.aborted) {
          const first = !has("survivors");
          put(first ? "survivors" : "nobody", readFileSync(join(at.home, "readiness.json"), "utf8"));
          if (first) children.get(`runner ${id(2)}`)?.crash(2);
          else signal.abort();
        }
      },
      error: (...lines: unknown[]) => {
        stderr += `${lines.join(" ")}\n`;
      },
    };
    let pid = 10000;
    children.clear();
    const supervisor: SupervisorSystem = {
      start(program) {
        const child = Object.assign(new EventEmitter(), {
          pid: pid++,
          exitCode: null as number | null,
          stdin: new PassThrough(),
          stdout: new PassThrough(),
          stderr: new PassThrough(),
        });
        const exit = (code: number) => {
          if (child.exitCode !== null) return;
          child.exitCode = code;
          child.stdout.end();
          child.stderr.end();
          child.emit("exit", code);
          child.emit("close", code);
        };
        const {
          name,
          env: settings,
          command: [file, ...args],
        } = program;
        if (name.startsWith("runner") || name.startsWith("worker")) {
          children.set(name, { crash: exit });
        }
        child.stdin.on("data", () => {
          void (async () => {
            const response =
              simulate(name, settings, args, signal) ?? simulate(name.split(" ")[0] ?? "", settings, args, signal);
            if (response?.line) child.stdout.write(`${response.line}\n`);
            if (response?.code !== undefined) return exit(response.code);
            if (response?.hold) return;
            if (response?.lineAfterReady)
              setImmediate(() => child.exitCode === null && child.stdout.write(`${response.lineAfterReady}\n`));
            if (response?.afterReady) setImmediate(() => exit(response.afterReady ?? 1));
            if (file === "docker") docker(root, settings, ...args);
            if (file.endsWith("/stack.sh")) {
              const action = args[0] ?? "";
              log(`stack-${action}`);
              const hook = simulate(`stack ${action}`, settings, args, signal);
              if (hook?.code !== undefined) return exit(hook.code);
              return exit(
                await runStack(
                  args,
                  {
                    cwd: root,
                    env: settings,
                    hasDocker: () => true,
                    out: (line) => child.stdout.write(`${line}\n`),
                    error: (line) => child.stderr.write(`${line}\n`),
                    run: async (_program, args) => ({ status: 0, stdout: docker(root, settings, ...args) }),
                  },
                  signal.signal,
                ),
              );
            }
            if (name === "recovery check") {
              const result = await recoveryReport(settings, {
                read: (env) => readInventory(env, signal),
                lookup: inspect,
                say: (line) => child.stdout.write(`${line}\n`),
              });
              return exit(result.serve ? 0 : 75);
            }
            if (name.startsWith("project setup")) {
              log("project setup");
              putJson("setup-programs", {
                FACTORY_CLAUDE_PROGRAM: settings.FACTORY_CLAUDE_PROGRAM,
                FACTORY_LINEAR_PLUGIN: settings.FACTORY_LINEAR_PLUGIN,
              });
              putJson(`places-${settings.FACTORY_PROJECTS}`, settings.FACTORY_AGENT_PLACES ?? null);
              if (has(`fail-${settings.FACTORY_PROJECTS}`)) return exit(1);
              if (has("installed")) put("inventory", get("installed"));
            }
            if (name === "database migration") {
              log("migrate");
              const result = await migrate(args.slice(1), settings, async (_, database) => {
                await database.password("factory_migrator");
                return simulate("migrate", settings, args, signal)?.code ? "unreachable" : "ready";
              });
              if (result.error) child.stderr.write(`${result.error}\n`);
              return exit(result.failed ? 1 : 0);
            }
            if (!program.ready) return exit(0);
            if (response?.line) {
              const project = settings.FACTORY_PROJECTS;
              if (
                project &&
                name.startsWith("runner") &&
                response.line.startsWith(`Runner ready for ${project} on host `) &&
                !response.lineAfterReady &&
                !response.line.split("\n").some((line) => checkReport(line, project))
              ) {
                child.stdout.write(`Waiting for the API to confirm program checks for ${project}.\n`);
              }
              return;
            }
            if (name === "API") {
              log(`data ${settings.FACTORY_DATA_ROOT}`);
              putJson("api", {
                env: settings,
                initial: JSON.parse(readFileSync(settings.FACTORY_READINESS_FILE ?? "", "utf8")),
              });
              child.once("stop", () =>
                putJson("stop", JSON.parse(readFileSync(settings.FACTORY_READINESS_FILE ?? "", "utf8"))),
              );
            }
            if (name.startsWith("runner")) {
              child.stdout.write("No agent\n");
              return exit(75);
            }
            const line =
              name === "API"
                ? "Listening on loopback"
                : name === "board"
                  ? "Board ready: loopback"
                  : name === "proxy"
                    ? '{"settings":"applied","runs":0,"closed":0,"ready":true}'
                    : "Worker ready here";
            child.stdout.write(`${line}\n`);
          })().catch((error: unknown) => {
            child.stderr.write(`${String(error)}\n`);
            exit(1);
          });
        });
        child.once("stop", () => {
          const result =
            simulate(`stop ${name}`, settings, args, signal) ??
            simulate(`stop ${name.split(" ")[0]}`, settings, args, signal);
          if (result?.line) child.stdout.write(`${result.line}\n`);
          exit(result?.code ?? 0);
        });
        return child;
      },
      send(child) {
        if (child.exitCode === null) child.emit("stop");
      },
      timer() {
        return { done: new Promise<"late">(() => {}), clear() {} };
      },
    };
    const storage: NonNullable<StartSystem["storage"]> = async (config, env, state) => {
      const checks = storageChecks(config, state);
      let step = checks.next();
      while (!step.done) step = checks.next(docker(root, env, ...step.value).trim());
      return step.value;
    };
    const system: StartSystem = {
      platform: "linux",
      repository: root,
      packs: fixturePacks,
      nodeVersion: "26",
      run: ask,
      docker,
      processes,
      previousStart: prior,
      boardContractFile,
      watch: (_path, check) => poll(check),
      poll,
      writeReadiness(file, contents) {
        writeReadiness(file, contents);
        const { additions }: { additions?: ProjectAdditions } = JSON.parse(contents);
        if (announced && !additionsStarting(additions)) additionsReady.resolve();
      },
      checkProject: async () => [],
      supervisor,
      signal: signal.signal,
      output,
      storage,
      recovery: { read: readInventory, lookup: inspect },
      inspect,
      project: {
        run: ask,
        docker,
        previousStart: prior,
        processes,
        launch: (_file, args, options) => {
          const answer = simulate(args[0]?.endsWith("recheck.ts") ? "recheck" : "project", options.env, args, signal);
          if (answer?.line) output.log(answer.line);
          return { status: answer?.code ?? 0 };
        },
        archive: async (args, settings) => simulate("archive", settings, args, signal)?.line ?? "archived",
      },
      inventory: async (program: Program) => {
        log(program.name);
        return projectDirectory(program.env);
      },
      directory: projectDirectory,
      refreshModels: async () => ({ kept: {} }),
      tickets: async () => undefined,
      ...startOverrides,
    };
    const status = await factoryCommand(args, settings, system).finally(() => {
      additionsReady.resolve();
      if (active === signal) {
        active = undefined;
        openingAdditions = undefined;
      }
    });
    await readyWork;
    return { status, stdout, stderr, outcome };
  };
  const run = (verb: string, ...args: string[]) => runCommand([verb, ...args]);
  const start = async (verb: string, ready?: () => Ready | Promise<Ready>, ...args: string[]) => {
    put("calls", "");
    const result = await runCommand([verb, ...args], ready);
    const text = result.stdout + result.stderr;
    expect(text).toMatch(/The factory runs/);
    expect(result.status, text).toBe(result.outcome === "incident" || result.outcome === "wait" ? 1 : 0);
    return { ...result, text, calls: get("calls") };
  };
  const check = async () => {
    let stdout = "";
    let stderr = "";
    const result = await recoveryReport(
      { ...env, FACTORY_SECRETS_ROOT: at.secrets, FACTORY_PROJECTS: PROJECT },
      {
        read: readInventory,
        lookup: inspect,
        say: (line) => {
          stdout += `${line}\n`;
        },
      },
    ).catch((error: unknown) => {
      stderr += String(error);
      return { serve: false };
    });
    return { status: result.serve ? 0 : 75, stderr, stdout };
  };
  let sleepHook: ((ms: number) => void | Promise<void>) | undefined;
  let time = Date.now();
  const localWith = async (
    settings: NodeJS.ProcessEnv,
    program: string,
    args: string[],
    signal = new AbortController(),
  ) => {
    let stdout = "";
    let stderr = "";
    const output = {
      log: (...lines: unknown[]) => {
        stdout += `${lines.join(" ")}\n`;
      },
      error: (...lines: unknown[]) => {
        stderr += `${lines.join(" ")}\n`;
      },
    };
    const inventory: NonNullable<MaintenanceSystem["inventory"]> = async (_file, args, options) => {
      if (args[0] === "compose") return { stdout: docker(root, options.env, ...args) };
      const result = await readInventory(options.env);
      if (typeof result === "string") throw new Error(result);
      return { stdout: JSON.stringify(result) };
    };
    const system: MaintenanceSystem = {
      output,
      docker,
      inspect,
      inventory,
      watch: (_path, check) => poll(check),
      directory: projectDirectory,
      previousStart: prior,
      signal: signal.signal,
      build: (settings) => readBuild(settings, root, ask),
      checkLauncher: (at, launcher) => checkLauncher(at, launcher, processes),
      sleep: async (ms) => {
        time += ms;
        notify();
        await (sleepHook?.(ms) ?? new Promise<void>((resolve) => setImmediate(resolve)));
      },
      now: () => time,
      openLock: (path) => new DatabaseSync(path, { timeout: 0 }),
      commandStart: async () => (copyStart ? copyStart() : "today"),
      spawn: ([file = "", ...args], settings) => {
        const { promise: done, resolve } = Promise.withResolvers<number | null>();
        const gate = new PassThrough();
        let released = false;
        let alive = false;
        gate.on("data", () => {
          released = true;
          alive = true;
          void (async () => {
            const response =
              (await copyCommand?.(file, args, settings, signal)) ??
              simulate(file === process.execPath ? (args[0] ?? "") : file, settings, args, signal);
            if (response?.line) output.log(response.line);
            if (file === "echo") output.log(...args);
            alive = response?.hold ?? false;
            resolve(response?.code ?? (file === "false" ? 1 : 0));
          })().catch((error: unknown) => {
            output.error(error);
            alive = false;
            resolve(1);
          });
        });
        gate.once("end", () => {
          if (!released) resolve(null);
        });
        return {
          pid: copyPid,
          done,
          release(go) {
            gate.end(go);
          },
          group(action) {
            return groupCommand?.(action) ?? alive;
          },
        };
      },
      incidentChild: (args, settings) => {
        let ended = false;
        const child = Object.assign(new EventEmitter(), {
          kill() {
            if (ended) return false;
            finish(1);
            return true;
          },
        });
        const finish = (code: number) => {
          if (ended) return;
          ended = true;
          child.emit("close", code);
        };
        queueMicrotask(() => {
          try {
            if (args[0] === "compose") {
              docker(root, settings, ...args);
              if ((args[1] === "up" && has("interrupt")) || (args[1] === "down" && has("closing"))) signal.abort();
              finish(0);
            } else {
              const result = simulate("confirm", settings, args, signal);
              if (!result?.hold) finish(result?.code ?? 0);
            }
          } catch {
            finish(1);
          }
        });
        return child;
      },
    };
    let status: number;
    try {
      // The launcher announces itself before its asynchronous additions setup publishes readiness.
      if (program === "maintenance" && args[0] === "backup") await openingAdditions;
      if (program === "check") {
        status = await checkCommand(
          args,
          settings,
          {
            run: ask,
            docker,
            checkProject: async () => [],
            repository: root,
            nodeVersion: "26",
            previousStart: prior,
            directory: projectDirectory,
          },
          output.error,
        );
      } else if (program === "factory") return runCommand(args, undefined, settings);
      else if (program === "incident") status = await incidentCommand(args, settings, system);
      else if (program === "maintenance") status = await maintenanceCommand(args, settings, system);
      else throw new Error(`Unknown local command: ${program}`);
    } catch (error) {
      status = 1;
      output.error(error instanceof Error ? error.message : String(error));
    }
    return { status, stdout, stderr };
  };
  const copyPid = process.pid + 100;
  let groupCommand: ((action: NodeJS.Signals | 0) => boolean) | undefined;
  let copyStart: (() => string | undefined) | undefined;
  let copyCommand:
    | ((
        file: string,
        args: string[],
        env: NodeJS.ProcessEnv,
        signal: AbortController,
      ) => Promise<ReturnType<FakeProgram>>)
    | undefined;
  const local = (program: string, ...args: string[]) => localWith(env, program, args);
  return {
    at,
    config,
    compose,
    containers,
    env,
    healthy,
    projectFile,
    put,
    putJson,
    get,
    remove,
    read,
    writeFixture,
    root,
    snapshot,
    volumes,
    boardContractFile,
    start,
    run,
    runCommand,
    check,
    local,
    localWith,
    onProgram,
    /** Ends a running worker or runner by itself. */
    crash: (name: string) => (children.get(name) ?? expect.unreachable(`${name} doesn't run`)).crash(1),
    stop,
    log,
    notify,
    onSleep: (hook?: typeof sleepHook) => {
      sleepHook = hook;
    },
    onCopy: (hook?: typeof copyCommand) => {
      copyCommand = hook;
    },
    copyPid,
    onCopyStart: (hook?: typeof copyStart) => {
      copyStart = hook;
    },
    onCommandTime: (hook?: typeof commandTime) => {
      commandTime = hook;
    },
    onProcessGroup: (hook?: typeof processGroup) => {
      processGroup = hook;
    },
    onSignalGroup: (hook?: typeof groupCommand) => {
      groupCommand = hook;
    },
    onProcessTime: (hook: typeof processTime) => {
      processTime = hook;
    },
    setProcessTime: (time?: string) => {
      currentTime = time;
    },
    setDockerUnavailable: () => {
      dockerUnavailable = true;
    },
  };
}

type FakeProgram = (
  env: NodeJS.ProcessEnv,
  args: readonly string[],
  signal: AbortController,
) => { code?: number; line?: string; lineAfterReady?: string; hold?: boolean; afterReady?: number } | undefined;
