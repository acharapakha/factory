import { spawn } from "node:child_process";
import { accessSync, constants, existsSync, lstatSync, rmSync, statSync } from "node:fs";
import { delimiter, join } from "node:path";
import { Drift as ComposeDrift, checkCompose, type RenderedCompose } from "./check-compose.ts";
import { forStack } from "./command.ts";

interface Result {
  status: number;
  stdout: string;
}

export interface StackSystem {
  cwd: string;
  env: NodeJS.ProcessEnv;
  run(
    file: string,
    args: readonly string[],
    options?: { capture?: boolean; quiet?: boolean; signal?: AbortSignal },
  ): Promise<Result>;
  hasDocker(): boolean;
  out(line: string): void;
  error(line: string): void;
}

const jobs = ["postgres-bootstrap", "temporal-schema", "temporal-namespace", "nats-bootstrap"];
const ports = [
  ["postgres", "5432"],
  ["temporal", "7233"],
  ["temporal-ui", "8080"],
  ["nats", "4222"],
  ["jaeger", "4317"],
  ["jaeger", "4318"],
  ["jaeger", "16686"],
] as const;
const loopback = /^127\.0\.0\.1:[0-9]+$/;
const unreadable = "Docker Compose can't read the stack's settings. Its message is above.";

class StackFailure extends Error {}

function fail(message: string): never {
  throw new StackFailure(message);
}

export async function runStack(
  args: readonly string[],
  sys: StackSystem,
  signal: AbortSignal = new AbortController().signal,
) {
  const [command, ...rest] = args;
  const { cwd, env, run, out, error } = sys;
  const docker = async (args: readonly string[], quiet = false, trailingNewline = /\n+$/) => {
    const result = await run("docker", args, { capture: true, quiet });
    if (result.status !== 0) fail(`Docker ${args.slice(0, 2).join(" ")} failed.`);
    return result.stdout.replace(trailingNewline, "");
  };
  const compose = (...args: string[]) => docker(["compose", ...args]);
  const down = async (volumes: boolean) => {
    const result = await run("docker", ["compose", "down", "--remove-orphans", ...(volumes ? ["--volumes"] : [])]);
    if (result.status !== 0) fail("Docker Compose could not stop the stack.");
  };
  const clear = async () => {
    const [{ places }, { checkIncident }] = await Promise.all([import("./factory.ts"), import("./maintenance.ts")]);
    return checkIncident(places(undefined, env));
  };
  try {
    if (command !== "up" && command !== "down" && command !== "reset" && command !== "check" && command !== "logs")
      fail("usage: stack.sh up|down|reset|check|logs");
    if (command !== "logs" && rest.length) fail(`unexpected argument for ${command}: ${rest[0]}`);
    if (env.COMPOSE_PROJECT_NAME === "") fail("empty COMPOSE_PROJECT_NAME");
    if (!sys.hasDocker()) fail("the docker program is not installed");
    if (command === "up" && !(await clear())) fail("check the incident register");
    if (existsSync(join(cwd, ".env")) || env.COMPOSE_ENV_FILES) {
      const probe = await run("docker", ["compose", "-f", "compose.yaml", "config", "-q"]);
      if (probe.status !== 0) fail(unreadable);
    }
    const config = await run("docker", ["compose", "config", "--format", "json"], { capture: true });
    if (config.status !== 0) fail(unreadable);
    if (command !== "check" && command !== "logs") {
      const info = await run("docker", ["info", "--format", "{{.ServerVersion}}"], { capture: true, quiet: true });
      if (info.status !== 0) fail("Docker does not answer. Start it (on a Mac: OrbStack) and try again.");
    }

    const doc: RenderedCompose & { volumes?: Record<string, { name: string; external?: boolean }> } = JSON.parse(
      config.stdout,
    );
    const { name, services, volumes = {} } = doc;
    if (typeof name !== "string" || !/^[a-z0-9][a-z0-9_-]*$/.test(name)) fail("invalid project name");
    const active = Object.keys(services);
    if (!active.length) fail("no active services");
    if (command === "up" || command === "check") {
      for (const [service, spec] of Object.entries(services)) {
        if (spec.network_mode === "host") fail(`${service} must not use host networking`);
        for (const port of spec.ports ?? []) {
          if (port.host_ip !== "127.0.0.1") fail(`${service}:${port.target} must bind 127.0.0.1`);
        }
      }
    }

    if (command === "logs") return (await run("docker", ["compose", "logs", ...rest])).status;
    if (command === "check") return await check(active, sys, docker);
    if (command === "up") {
      const targets = active.filter((service) => !jobs.includes(service));
      if (!targets.length) fail("no long-running services");
      const result = await run("docker", ["compose", "up", "-d", "--wait", "--wait-timeout", "300", ...targets], {
        signal,
      });
      if (signal.aborted) {
        await down(false);
        return signal.reason === "SIGTERM" ? 143 : 130;
      }
      if (!(await clear())) {
        await down(false);
        fail("check the incident register");
      }
      if (result.status !== 0) {
        const states = await compose("ps", "-a", "--format", "{{.Service}}|{{.State}}|{{.ExitCode}}|{{.Health}}");
        for (const line of states.split("\n").filter(Boolean)) {
          const [service = "", state, code, health] = line.split("|");
          if (jobs.includes(service) ? state === "exited" && code === "0" : state === "running" && health === "healthy")
            continue;
          error(`FAIL  ${service} (${state}, exit ${code}, ${health}). See pnpm stack:logs ${service}`);
        }
        fail(`startup failed for ${name}. See pnpm stack:logs`);
      }
      return 0;
    }

    const runtime = join(cwd, ".runtime", name);
    if (command === "reset") {
      const existing = new Set((await docker(["volume", "ls", "-q"])).split("\n"));
      for (const [key, volume] of Object.entries(volumes)) {
        if (volume.external) continue;
        if (volume.name !== `${name}_${key}`) fail(`foreign volume ${volume.name}`);
        if (existing.has(volume.name)) {
          const owner = await docker(
            ["volume", "inspect", "-f", '{{index .Labels "com.docker.compose.project"}}', volume.name],
            false,
            /\n$/,
          );
          if (owner !== name) fail(`unowned or foreign volume ${volume.name}`);
        }
      }
      if ([join(cwd, ".runtime"), runtime].some((path) => lstatSync(path, { throwIfNoEntry: false })?.isSymbolicLink()))
        fail(`symlinked runtime path .runtime/${name}`);
    }
    await down(command === "reset");
    const containers = await compose("ps", "-a", "-q");
    if (containers) fail(`remaining containers for ${name}: ${containers}`);
    if (command === "reset") {
      for (const kind of ["volume", "network"]) {
        const remaining = await docker([kind, "ls", "-q", "--filter", `label=com.docker.compose.project=${name}`]);
        if (remaining) fail(`remaining ${kind} for ${name}: ${remaining}`);
      }
      rmSync(runtime, { force: true, recursive: true });
      out(`ok    reset: removed ${name} containers, networks, volumes and .runtime/${name}`);
    }
    return 0;
  } catch (reason) {
    error(
      `FAIL  stack: ${reason instanceof StackFailure ? reason.message : "could not read or apply the stack settings"}`,
    );
    return 1;
  }
}

async function check(
  active: readonly string[],
  { run, out, error }: StackSystem,
  docker: (args: readonly string[], quiet?: boolean) => Promise<string>,
) {
  const failCheck = (reason: string) => {
    error(`FAIL  ${reason}`);
    return 1;
  };
  try {
    checkCompose(JSON.parse(await docker(["compose", "config", "--format", "json"], true)));
  } catch (err) {
    return failCheck(
      `compose_config: ${err instanceof ComposeDrift ? err.message : "could not read the rendered config"}`,
    );
  }
  out("ok    compose_config: pinned images, hardening, loopback publishes, networks and limits");
  for (const service of [...ports.map(([name]) => name), "trace-gate", ...jobs])
    if (!active.includes(service)) return failCheck(`containers: missing required service '${service}'`);
  for (const service of active) {
    const job = jobs.includes(service) || service === "migrate";
    const state = await docker([
      "compose",
      "ps",
      "-a",
      "--format",
      job ? "{{.ExitCode}} {{.State}}" : "{{.Health}}",
      service,
    ]);
    if (job && state !== "0 exited")
      return failCheck(
        `containers: ${service} did not finish cleanly (got '${state || "missing"}'). See pnpm stack:logs ${service}`,
      );
    if (!job && state !== "healthy")
      return failCheck(`containers: ${service} is not healthy (got '${state || "not running"}'). Run pnpm stack:up`);
  }
  out("ok    containers healthy, setup jobs exited 0");
  const endpoints: string[] = [];
  for (const [service, port] of ports) {
    const result = await run("docker", ["compose", "port", service, port], { capture: true, quiet: true });
    const [first, ...others] = result.stdout.replace(/\n+$/, "").split("\n");
    if (result.status !== 0 || !first) return failCheck(`port_bindings: ${service} port ${port} is not published`);
    const invalid = [first, ...others].find((line) => line && !loopback.test(line));
    if (invalid) return failCheck(`port_bindings: ${service}:${port} must bind 127.0.0.1 only (got '${invalid}')`);
    endpoints.push(first);
  }
  const ids = await docker(["compose", "ps", "-q"]);
  if (!ids) return failCheck("port_bindings: no running containers");
  for (const id of ids.split("\n")) {
    const result = await run(
      "docker",
      ["inspect", "-f", "{{range .NetworkSettings.Ports}}{{range .}}{{println .HostIp .HostPort}}{{end}}{{end}}", id],
      { capture: true },
    );
    if (result.status !== 0) return failCheck(`port_bindings: could not inspect ${id}`);
    for (const line of result.stdout.split("\n").filter(Boolean)) {
      const [ip, port] = line.trim().split(/\s+/);
      if (ip !== "127.0.0.1" || !/^\d+$/.test(port ?? ""))
        return failCheck(`port_bindings: ${id} published ${ip}:${port}`);
    }
  }
  out("ok    port_bindings: all published ports bind 127.0.0.1 only");
  return (await run("./check.sh", endpoints)).status;
}

function host(cwd: string, env: NodeJS.ProcessEnv): StackSystem {
  return {
    cwd,
    env,
    out: console.log,
    error: console.error,
    hasDocker: () =>
      (env.PATH ?? "").split(delimiter).some((folder) => {
        try {
          const path = join(folder || ".", "docker");
          accessSync(path, constants.X_OK);
          return statSync(path).isFile();
        } catch {
          return false;
        }
      }),
    run(file, args, { capture = false, quiet = false, signal } = {}) {
      return new Promise((resolve) => {
        const child = spawn(file, args, {
          cwd,
          env,
          signal,
          stdio: ["inherit", capture ? "pipe" : "inherit", quiet ? "ignore" : "inherit"],
        });
        let stdout = "";
        child.stdout?.setEncoding("utf8").on("data", (chunk: string) => {
          stdout += chunk;
        });
        child.on("error", () => {});
        child.on("close", (status) => resolve({ status: status ?? 1, stdout }));
      });
    },
  };
}

if (import.meta.main) {
  const stop = new AbortController();
  const interrupt = () => stop.abort("SIGINT");
  const terminate = () => stop.abort("SIGTERM");
  process.on("SIGINT", interrupt);
  process.on("SIGTERM", terminate);
  void runStack(process.argv.slice(2), host(process.cwd(), forStack(process.env)), stop.signal).then((status) => {
    process.off("SIGINT", interrupt);
    process.off("SIGTERM", terminate);
    process.exitCode = status;
  });
}
