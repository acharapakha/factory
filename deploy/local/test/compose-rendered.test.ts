import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { copyFileSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type TestContext, test } from "node:test";

import { checkCompose, type RenderedCompose } from "../check-compose.ts";

function checkout(t: TestContext, settings = "", overlay = "") {
  const cwd = mkdtempSync(join(tmpdir(), "compose-"));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  copyFileSync(join(import.meta.dirname, "../compose.yaml"), join(cwd, "compose.yaml"));
  writeFileSync(join(cwd, ".env"), settings);
  writeFileSync(join(cwd, "overlay.yaml"), overlay);
  return { cwd, env: { PATH: process.env.PATH, HOME: process.env.HOME } };
}

function render(t: TestContext, settings = "", overlay = "") {
  const json = execFileSync("docker", ["compose", "config", "--format", "json"], {
    ...checkout(t, settings, overlay),
    encoding: "utf8",
    stdio: "pipe",
  });
  return JSON.parse(json) as RenderedCompose;
}

// A checkout must retain isolation, hardening and loopback publishes after Compose merges its overlay.
for (const override of [false, true]) {
  const project = override ? "blue" : "factory-local";
  test(`rendered network and service contract for ${project}`, (t) => {
    const doc = override
      ? render(
          t,
          `BRANCH=blue
COMPOSE_PROJECT_NAME=\${BRANCH}
COMPOSE_FILE=compose.yaml:overlay.yaml
POSTGRES_PORT=15432`,
          "name: ignored\n",
        )
      : render(t);
    checkCompose(doc);
    assert.equal(doc.name, project);
    const hostPorts = Object.values(doc.services).flatMap((service) => service.ports ?? []);
    assert.deepEqual(
      hostPorts.map((port) => Number(port.published)).sort((a, b) => a - b),
      [4222, 4317, 4318, override ? 15432 : 5432, 7233, 8080, 16686].sort((a, b) => a - b),
    );
  });
}

// The live check sees whatever ports the operator chose, so it must accept them and still
// refuse a config whose isolation, storage or ingress limits drifted. The rendered config
// holds passwords, so a refusal names the field and never repeats a value from it.
test("the live check accepts free ports and names what drifted", (t) => {
  const canary = "canary-7f3a";
  const check = (overlay: string) => {
    const settings = `COMPOSE_FILE=compose.yaml:overlay.yaml\nPOSTGRES_PORT=0\nPOSTGRES_PASSWORD=${canary}\n`;
    const config = render(t, settings, overlay);
    return spawnSync(process.execPath, [join(import.meta.dirname, "../check-compose.ts")], {
      input: JSON.stringify(config),
      encoding: "utf8",
    });
  };
  assert.equal(check("services: {}").status, 0);
  for (const [drift, reason] of [
    ["services: { jaeger: { tmpfs: !override ['/tmp:size=4g'] } }", /jaeger.*tmpfs/],
    [`services: { jaeger: { environment: { JAEGER_LISTEN_HOST: "\${POSTGRES_PASSWORD}" } } }`, /jaeger.*loopback/],
    [`services: { nats: { volumes: ["nats-data:/\${POSTGRES_PASSWORD}"] } }`, /nats.*volumes/],
    ["services: { temporal-ui: { ports: ['0.0.0.0:0:8080'] } }", /temporal-ui.*127\.0\.0\.1/],
    ["services: { temporal: { networks: [data] } }", /temporal.*networks/],
    ["services: { temporal: { environment: { TEMPORAL_BROADCAST_ADDRESS: '' } } }", /temporal.*loopback/],
  ] as const) {
    const result = check(drift);
    assert.equal(result.status, 1, drift);
    assert.match(result.stderr, reason, drift);
    assert.ok(!result.stderr.includes(canary), drift);
  }
});

// A name in a later overlay can mask an empty assignment in the merged config.
test("an explicitly empty project in .env is refused even with a named overlay", (t) => {
  const options = checkout(t, "COMPOSE_PROJECT_NAME=\nCOMPOSE_FILE=compose.yaml:overlay.yaml\n", "name: blue\n");
  copyFileSync(join(import.meta.dirname, "../stack.sh"), join(options.cwd, "stack.sh"));
  assert.throws(
    () => execFileSync("./stack.sh", ["logs", "--help"], { ...options, stdio: "pipe" }),
    /project name must not be empty/i,
  );
});
