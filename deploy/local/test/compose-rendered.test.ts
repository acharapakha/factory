import { afterEach, describe, expect, it } from "bun:test";
import { copyFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Answer, Call } from "@acharapakha/factory-testkit-processes";

import { POOLS } from "../../../apps/api/src/bindings/database.ts";
import { BROKER_CONNECTIONS, CONNECTIONS } from "../../../apps/worker/src/bindings/database.ts";
import { checkCompose, Drift, type RenderedCompose } from "../check-compose.ts";
import { runStack } from "../stack.ts";

const testCleanups: (() => unknown)[] = [];
function registerTestCleanup(cleanup: () => unknown): void {
  testCleanups.push(cleanup);
}

type RawService = Omit<RenderedCompose["services"][string], "environment" | "ports" | "volumes" | "networks"> & {
  environment?: Record<string, string | number>;
  networks?: string[];
  ports?: string[];
  volumes?: string[];
};
type RawCompose = {
  name: string;
  services: Record<string, RawService>;
  networks: RenderedCompose["networks"];
};
type Overlay = { name?: string; services?: Record<string, Partial<RawService>> };

// Model the Compose config fields consumed by checkCompose and the stack preflight.
function dockerCompose({ args, cwd }: Call): Answer {
  if (!cwd) throw new Error("Compose needs a checkout");
  const interpolate = (value: string): string =>
    value.replace(/\$\{(\w+)(?:(:?-)([^}]*))?\}/g, (_, key: string, mode?: string, fallback = "") => {
      const assigned = settings.get(key);
      return assigned === undefined || (mode === ":-" && assigned === "") ? fallback : interpolate(assigned);
    });
  const settings = new Map(
    Array.from(readFileSync(join(cwd, ".env"), "utf8").matchAll(/^(\w+)=(.*)$/gm), ([, key, value]) => [key, value]),
  );
  const base = Bun.YAML.parse(readFileSync(join(cwd, "compose.yaml"), "utf8")) as RawCompose;
  if (args.join(" ") === "compose -f compose.yaml config -q") {
    return interpolate(base.name) ? {} : { status: 1, stderr: "project name must not be empty\n" };
  }
  expect(args).toStrictEqual(["compose", "config", "--format", "json"]);
  const overlay =
    settings.get("COMPOSE_FILE") === "compose.yaml:overlay.yaml"
      ? (Bun.YAML.parse(readFileSync(join(cwd, "overlay.yaml"), "utf8")) as Overlay)
      : {};
  const name = interpolate(settings.get("COMPOSE_PROJECT_NAME") || overlay.name || base.name);
  const networks = Object.fromEntries(
    Object.entries(base.networks).map(([key, spec]) => [key, { ...spec, name: `${name}_${key}` }]),
  );
  const services = Object.fromEntries(
    Object.entries(base.services).map(([key, spec]) => {
      const patch = overlay.services?.[key];
      const volumes = new Map<string, NonNullable<RenderedCompose["services"][string]["volumes"]>[number]>();
      for (const mount of [...(spec.volumes ?? []), ...(patch?.volumes ?? [])]) {
        const [source = "", target = "", mode] = interpolate(mount).split(":");
        volumes.set(target, { source, target, read_only: mode === "ro" });
      }
      const environment = Object.fromEntries(
        Object.entries({ ...spec.environment, ...patch?.environment }).map(([field, value]) => [
          field,
          interpolate(String(value)),
        ]),
      );
      const ports = [...new Set([...(spec.ports ?? []), ...(patch?.ports ?? [])].map(interpolate))].map((port) => {
        const [host_ip = "", published = "", target] = port.split(":");
        return { host_ip, published, target: Number(target) };
      });
      const memberships = Object.fromEntries(
        [...(spec.networks ?? []), ...(patch?.networks ?? [])].map((n) => [n, {}]),
      );
      return [key, { ...spec, ...patch, ports, networks: memberships, volumes: [...volumes.values()], environment }];
    }),
  );
  const rendered: RenderedCompose = { name, networks, services };
  return { stdout: JSON.stringify(rendered) };
}

function checkout(settings = "", overlay = "") {
  const cwd = mkdtempSync(join(tmpdir(), "compose-"));
  registerTestCleanup(() => rmSync(cwd, { recursive: true, force: true }));
  copyFileSync(join(import.meta.dirname, "../compose.yaml"), join(cwd, "compose.yaml"));
  writeFileSync(join(cwd, ".env"), settings);
  writeFileSync(join(cwd, "overlay.yaml"), overlay);
  return { cwd, env: {} };
}

function render(settings = "", overlay = "") {
  const result = dockerCompose({
    ...checkout(settings, overlay),
    program: "docker",
    args: ["compose", "config", "--format", "json"],
    input: "",
  });
  if (!result.stdout) throw new Error("Compose did not produce JSON");
  return JSON.parse(result.stdout) as RenderedCompose;
}

describe("compose rendered", () => {
  // A checkout must retain isolation, hardening and loopback publishes after Compose merges its overlay.
  for (const override of [false, true]) {
    const project = override ? "blue" : "factory-local";
    it(`rendered network and service contract for ${project}`, () => {
      const doc = override
        ? render(
            `BRANCH=blue
COMPOSE_PROJECT_NAME=\${BRANCH}
COMPOSE_FILE=compose.yaml:overlay.yaml
POSTGRES_PORT=15432`,
            "name: ignored\n",
          )
        : render();
      checkCompose(doc);
      expect(doc.name).toBe(project);
      const hostPorts = Object.values(doc.services).flatMap((service) => service.ports ?? []);
      expect(hostPorts.map((port) => Number(port.published)).sort((a, b) => a - b)).toStrictEqual(
        [4222, 4317, 4318, override ? 15432 : 5432, 7233, 8080, 16686].sort((a, b) => a - b),
      );
    });
  }

  // The live check sees whatever ports the operator chose, so it must accept them and still
  // refuse a config whose isolation, storage or ingress limits drifted. The rendered config
  // holds passwords, so a refusal names the field and never repeats a value from it.
  it("the live check accepts free ports and names what drifted", () => {
    const canary = "canary-7f3a";
    const check = (overlay: string) => {
      const settings = `COMPOSE_FILE=compose.yaml:overlay.yaml\nPOSTGRES_PORT=0\nPOSTGRES_PASSWORD=${canary}\n`;
      const config = render(settings, overlay);
      expect(config.services.postgres?.ports?.[0]?.published).toBe("0");
      try {
        checkCompose(config);
        return "";
      } catch (error) {
        if (!(error instanceof Drift)) throw error;
        return error.message;
      }
    };
    expect(check("services: {}")).toBe("");
    for (const [drift, reason] of [
      ["services: { jaeger: { tmpfs: !override ['/tmp:size=4g'] } }", /jaeger.*tmpfs/],
      [`services: { jaeger: { environment: { JAEGER_LISTEN_HOST: "\${POSTGRES_PASSWORD}" } } }`, /jaeger.*loopback/],
      [`services: { nats: { volumes: ["nats-data:/\${POSTGRES_PASSWORD}"] } }`, /nats.*volumes/],
      ["services: { temporal-ui: { ports: ['0.0.0.0:0:8080'] } }", /temporal-ui.*127\.0\.0\.1/],
      ["services: { temporal: { networks: [data] } }", /temporal.*networks/],
      ["services: { temporal: { environment: { TEMPORAL_BROADCAST_ADDRESS: '' } } }", /temporal.*loopback/],
    ] as const) {
      const message = check(drift);
      expect(message, drift).toMatch(reason);
      expect(message, drift).not.toContain(canary);
    }
  });

  // A name in a later overlay can mask an empty assignment in the merged config.
  it("an explicitly empty project in .env is refused even with a named overlay", async () => {
    const options = checkout("COMPOSE_PROJECT_NAME=\nCOMPOSE_FILE=compose.yaml:overlay.yaml\n", "name: blue\n");
    const calls: string[][] = [];
    const diagnostics: string[] = [];
    const status = await runStack(["logs", "--help"], {
      ...options,
      hasDocker: () => true,
      out: () => expect.unreachable("an invalid project must not produce output"),
      error: (line) => diagnostics.push(line),
      async run(file, args) {
        calls.push([...args]);
        expect(file).toBe("docker");
        const result = dockerCompose({ ...options, program: file, args, input: "" });
        if (result.stderr) diagnostics.push(result.stderr);
        return { status: result.status ?? 0, stdout: result.stdout ?? "" };
      },
    });
    expect(status).toBe(1);
    expect(calls).toStrictEqual([["compose", "-f", "compose.yaml", "config", "-q"]]);
    expect(diagnostics.join("\n")).toMatch(/project name must not be empty/i);
    expect(diagnostics.join("\n")).toMatch(/can't read the stack's settings/i);
  });
});

afterEach(async () => {
  const errors: unknown[] = [];
  for (const cleanup of testCleanups.splice(0).reverse()) {
    try {
      await cleanup();
    } catch (error) {
      errors.push(error);
    }
  }
  if (errors.length) throw new AggregateError(errors, "Test cleanup failed");
});

describe("the database's connections", () => {
  // A pool that grows past what the file counted would refuse connections only while several tickets are at work.
  it("the stack's limit covers every pool at its largest, for ten projects", () => {
    const { services } = Bun.YAML.parse(readFileSync(join(import.meta.dirname, "../compose.yaml"), "utf8")) as {
      services: { postgres: { command: string[] }; temporal: { environment: Record<string, string> } };
    };
    const limit = Number(services.postgres.command.at(-1)?.replace("max_connections=", ""));
    const { SQL_MAX_CONNS, SQL_VIS_MAX_CONNS } = services.temporal.environment;
    // Temporal's frontend, history, matching and worker services each open both pools.
    const temporal = 4 * (Number(SQL_MAX_CONNS) + Number(SQL_VIS_MAX_CONNS));
    // Each of the API's three addresses and each worker also keeps one connection that checks readiness.
    const api = POOLS.items + POOLS.tools + POOLS.runner + POOLS.observations + 3;
    const workers = 10 * (CONNECTIONS + BROKER_CONNECTIONS + 1);
    const reserve = 21;
    expect(limit).toBeGreaterThanOrEqual(temporal + api + workers + reserve);
  });
});
