// Live Docker Compose config test: renders deploy/local/compose.yaml through deploy/local/stack.sh
// for both the default project and overridden projects (.env, shell env, and an overlay), and
// verifies modes, memberships, hardening, digest pins, and loopback port bindings.

import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { describe, test } from "node:test";
import { fileURLToPath } from "node:url";
import { parseRenderedCompose, validateRenderedCompose } from "./compose-contract.ts";

const here = dirname(fileURLToPath(import.meta.url));
const localDir = resolve(here, "..");
const stackScript = resolve(localDir, "stack.sh");

function renderViaStack(
  args: readonly string[],
  envOverrides: Readonly<Record<string, string | undefined>> = {},
): string {
  const env: NodeJS.ProcessEnv = { ...process.env };
  for (const key of [
    "COMPOSE_PROJECT_NAME",
    "COMPOSE_FILE",
    "POSTGRES_PORT",
    "TEMPORAL_PORT",
    "TEMPORAL_UI_PORT",
    "NATS_PORT",
    "OTLP_GRPC_PORT",
    "OTLP_HTTP_PORT",
    "JAEGER_UI_PORT",
  ]) {
    delete env[key];
  }
  for (const [k, v] of Object.entries(envOverrides)) {
    if (v === undefined) delete env[k];
    else env[k] = v;
  }
  return execFileSync(stackScript, [...args, "compose", "config", "--format", "json"], {
    env,
    encoding: "utf8",
    timeout: 30_000,
  });
}

describe("docker compose rendered config via stack.sh", () => {
  // Why: the default stack bring-up must render exact network modes, memberships, hardening, pins, and loopback ports.
  test("default project and ports satisfy the segmented Compose contract", () => {
    const dir = mkdtempSync(join(tmpdir(), "stack-render-default-"));
    const emptyEnv = join(dir, "empty.env");
    writeFileSync(emptyEnv, "# empty override\n");
    try {
      const doc = parseRenderedCompose(renderViaStack(["--env-file", emptyEnv]));
      validateRenderedCompose(doc, {
        expectedProject: "factory-local",
        expectedPublishedPorts: {
          "postgres:5432": "5432",
          "temporal:7233": "7233",
          "temporal-ui:8080": "8080",
          "nats:4222": "4222",
          "jaeger:4317": "4317",
          "jaeger:4318": "4318",
          "jaeger:16686": "16686",
        },
      });
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  // Why: side-by-side checkouts and future overlays depend on project, .env, and overlay overrides rendering cleanly without loosening bindings.
  test("overridden project, .env port overrides, and overlay render consistently on loopback", () => {
    const dir = mkdtempSync(join(tmpdir(), "stack-render-override-"));
    const envFile = join(dir, "custom.env");
    const overlayFile = join(dir, "overlay.yaml");
    writeFileSync(
      envFile,
      [
        "COMPOSE_PROJECT_NAME=checkout-two",
        "POSTGRES_PORT=15432",
        "TEMPORAL_PORT=17233",
        "TEMPORAL_UI_PORT=18080",
        "NATS_PORT=14222",
        "OTLP_GRPC_PORT=14317",
        "OTLP_HTTP_PORT=14318",
        "JAEGER_UI_PORT=26686",
        "",
      ].join("\n"),
    );
    writeFileSync(
      overlayFile,
      [
        "services:",
        "  migrate:",
        "    image: postgres:19.0-alpine@sha256:6b82e2d3451fb17269ec8993e3aaad8e02f8d729c8c207a0a3cb83a3e938b6b8",
        '    security_opt: ["no-new-privileges:true"]',
        "    cap_drop: [ALL]",
        "    networks: [data]",
        '    entrypoint: ["true"]',
        "",
      ].join("\n"),
    );
    try {
      const doc = parseRenderedCompose(renderViaStack(["--env-file", envFile, "--overlay", overlayFile]));
      validateRenderedCompose(doc, {
        expectedProject: "checkout-two",
        extraOverlayServices: ["migrate"],
        expectedPublishedPorts: {
          "postgres:5432": "15432",
          "temporal:7233": "17233",
          "temporal-ui:8080": "18080",
          "nats:4222": "14222",
          "jaeger:4317": "14317",
          "jaeger:4318": "14318",
          "jaeger:16686": "26686",
        },
      });
      assert.ok(doc.services?.migrate !== undefined, "overlay service 'migrate' must be included");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
