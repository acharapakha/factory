import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { copyFileSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type TestContext, test } from "node:test";

import { checkCompose, type RenderedCompose } from "./compose-contract.ts";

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
          `
services:
  migrate:
    image: postgres:19.0-alpine@sha256:6b82e2d3451fb17269ec8993e3aaad8e02f8d729c8c207a0a3cb83a3e938b6b8
    security_opt: ["no-new-privileges:true"]
    cap_drop: [ALL]
    networks: [data]
    entrypoint: ["true"]
`,
        )
      : render(t);
    checkCompose(doc, project, override);
  });
}

// A name in a later overlay can mask an empty assignment in the merged config.
test("an explicitly empty project in .env is refused even with a named overlay", (t) => {
  const options = checkout(t, "COMPOSE_PROJECT_NAME=\nCOMPOSE_FILE=compose.yaml:overlay.yaml\n", "name: blue\n");
  copyFileSync(join(import.meta.dirname, "../stack.sh"), join(options.cwd, "stack.sh"));
  assert.throws(
    () => execFileSync("./stack.sh", ["logs", "--help"], { ...options, stdio: "pipe" }),
    /project name must not be empty/i,
  );
});
