import { expect, onTestFinished, test } from "bun:test";
import { execFileSync, spawnSync } from "node:child_process";
import { copyFileSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { checkCompose, type RenderedCompose } from "../check-compose.ts";

function checkout(settings = "", overlay = "") {
  const cwd = mkdtempSync(join(tmpdir(), "compose-"));
  onTestFinished(() => rmSync(cwd, { recursive: true, force: true }));
  copyFileSync(join(import.meta.dirname, "../compose.yaml"), join(cwd, "compose.yaml"));
  writeFileSync(join(cwd, ".env"), settings);
  writeFileSync(join(cwd, "overlay.yaml"), overlay);
  return { cwd, env: { PATH: process.env.PATH, HOME: process.env.HOME } };
}

function render(settings = "", overlay = "") {
  const json = execFileSync("docker", ["compose", "config", "--format", "json"], {
    ...checkout(settings, overlay),
    encoding: "utf8",
    stdio: "pipe",
  });
  return JSON.parse(json) as RenderedCompose;
}

// A checkout must retain isolation, hardening and loopback publishes after Compose merges its overlay.
for (const override of [false, true]) {
  const project = override ? "blue" : "factory-local";
  test(`rendered network and service contract for ${project}`, () => {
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
test("the live check accepts free ports and names what drifted", () => {
  const canary = "canary-7f3a";
  const check = (overlay: string) => {
    const settings = `COMPOSE_FILE=compose.yaml:overlay.yaml\nPOSTGRES_PORT=0\nPOSTGRES_PASSWORD=${canary}\n`;
    const config = render(settings, overlay);
    return spawnSync(process.execPath, [join(import.meta.dirname, "../check-compose.ts")], {
      input: JSON.stringify(config),
      encoding: "utf8",
    });
  };
  expect(check("services: {}").status).toBe(0);
  for (const [drift, reason] of [
    ["services: { jaeger: { tmpfs: !override ['/tmp:size=4g'] } }", /jaeger.*tmpfs/],
    [`services: { jaeger: { environment: { JAEGER_LISTEN_HOST: "\${POSTGRES_PASSWORD}" } } }`, /jaeger.*loopback/],
    [`services: { nats: { volumes: ["nats-data:/\${POSTGRES_PASSWORD}"] } }`, /nats.*volumes/],
    ["services: { temporal-ui: { ports: ['0.0.0.0:0:8080'] } }", /temporal-ui.*127\.0\.0\.1/],
    ["services: { temporal: { networks: [data] } }", /temporal.*networks/],
    ["services: { temporal: { environment: { TEMPORAL_BROADCAST_ADDRESS: '' } } }", /temporal.*loopback/],
  ] as const) {
    const result = check(drift);
    expect(result.status, drift).toBe(1);
    expect(result.stderr, drift).toMatch(reason);
    expect(!result.stderr.includes(canary), drift).toBeTruthy();
  }
});

// A name in a later overlay can mask an empty assignment in the merged config.
test("an explicitly empty project in .env is refused even with a named overlay", () => {
  const options = checkout("COMPOSE_PROJECT_NAME=\nCOMPOSE_FILE=compose.yaml:overlay.yaml\n", "name: blue\n");
  copyFileSync(join(import.meta.dirname, "../stack.sh"), join(options.cwd, "stack.sh"));
  expect(() => execFileSync("./stack.sh", ["logs", "--help"], { ...options, stdio: "pipe" })).toThrow(
    /project name must not be empty/i,
  );
});
