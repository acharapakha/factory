import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, test } from "node:test";

const P1 = "11111111-aaaa-4111-8111-111111111111";

function runWorker(env: Readonly<Record<string, string>>): { status: number | null; stdout: string; stderr: string } {
  const result = spawnSync(process.execPath, ["src/main.ts"], {
    cwd: new URL("../", import.meta.url),
    env,
    encoding: "utf8",
  });
  return { status: result.status, stdout: result.stdout, stderr: result.stderr };
}

describe("apps/worker process startup", () => {
  // Why: shared namespace mode is deferred; starting the worker with it must fail closed before connecting.
  test("refuses shared namespace mode at startup", () => {
    const out = runWorker({ FACTORY_PROJECTS: P1, FACTORY_NAMESPACE_MODE: "shared" });
    assert.equal(out.status, 1);
    assert.equal(out.stdout, "");
    assert.match(out.stderr, /shared.*not supported/i);
  });

  // Why: a worker without its one project, or with an invalid project ID, must fail closed before connecting.
  test("refuses missing, several or invalid projects at startup", () => {
    for (const [projects, reason] of [
      ["", /FACTORY_PROJECTS/],
      [`${P1},${P1}`, /exactly one project/],
      ["../escape", /invalid projectId/i],
    ] as const) {
      const out = runWorker({ FACTORY_PROJECTS: projects });
      assert.equal(out.status, 1);
      assert.match(out.stderr, reason);
    }
  });

  // Why: under another name than the runner's, scheduling would send every run to a machine that never answers.
  test("refuses to start without the name of its machine", () => {
    const out = runWorker({ FACTORY_PROJECTS: P1, FACTORY_WORKFLOW_BUILD: "build", FACTORY_INSTANCE_ID: "local" });
    assert.equal(out.status, 1);
    assert.match(out.stderr, /Set FACTORY_HOST_ID/);
  });

  // Why: the worker counts what a program approved. It must not do so for another project's switch or beside a code,
  // whatever the API was told.
  test("refuses to let programs approve for another project, or where a code is needed", () => {
    const own = {
      ...{ FACTORY_PROJECTS: P1, FACTORY_WORKFLOW_BUILD: "build", FACTORY_INSTANCE_ID: "local" },
      ...{ FACTORY_HOST_ID: "host", FACTORY_DATA_ROOT: "/nowhere", FACTORY_SANDBOX_IMAGE: "image" },
      FACTORY_SCANNER: "/nowhere/scanner",
    };
    const other = "22222222-aaaa-4222-8222-222222222222";
    for (const [settings, reason] of [
      [{ FACTORY_PASSTHROUGH: "true", FACTORY_APPROVAL_CODE: "false" }, /FACTORY_PASSTHROUGH must be false or/],
      [{ FACTORY_PASSTHROUGH: other, FACTORY_APPROVAL_CODE: "false" }, /FACTORY_PASSTHROUGH must be false or/],
      [{ FACTORY_PASSTHROUGH: P1 }, /needs FACTORY_APPROVAL_CODE=false/],
      [{ FACTORY_PASSTHROUGH: P1, FACTORY_APPROVAL_CODE: "true" }, /needs FACTORY_APPROVAL_CODE=false/],
    ] as const) {
      const out = runWorker({ ...own, ...settings });
      assert.equal(out.status, 1);
      assert.match(out.stderr, reason);
    }
    const allowed = runWorker({ ...own, FACTORY_PASSTHROUGH: P1, FACTORY_APPROVAL_CODE: "false" });
    assert.doesNotMatch(allowed.stderr, /FACTORY_PASSTHROUGH/);
  });
});

test("log settings are optional, but enabling reads requires exact hosts, an account and the pinned scanner", () => {
  const root = mkdtempSync(join(realpathSync(tmpdir()), "worker-"));
  const file = join(root, "account");
  const env = {
    FACTORY_PROJECTS: P1,
    FACTORY_WORKFLOW_BUILD: "build",
    FACTORY_INSTANCE_ID: "local",
    FACTORY_HOST_ID: "host",
    FACTORY_DATA_ROOT: root,
    FACTORY_SANDBOX_IMAGE: "image",
    PGHOST: "localhost",
    PGDATABASE: "test",
    FACTORY_SECRETS_ROOT: root,
    FACTORY_SCANNER: file,
  };
  const enabled = { ...env, FACTORY_GITHUB_LOG_HOSTS: " LOGS.example " };
  try {
    assert.match(runWorker({ ...env, FACTORY_GITHUB_LOG_HOSTS: "  " }).stderr, /FACTORY_SCANNER is unavailable/);
    for (const hosts of [",", "*.example", "https://logs.example"]) {
      assert.match(runWorker({ ...env, FACTORY_GITHUB_LOG_HOSTS: hosts }).stderr, /FACTORY_GITHUB_LOG_HOSTS/);
    }
    assert.match(runWorker(enabled).stderr, /FACTORY_ACCOUNT_FILE/);
    const settings = { ...enabled, FACTORY_ACCOUNT_FILE: file };
    assert.match(runWorker(settings).stderr, /FACTORY_ACCOUNT_FILE/);
    writeFileSync(file, "owner@example.org\n", { mode: 0o600 });
    const out = runWorker(settings);
    assert.equal(out.status, 1);
    assert.match(out.stderr, /FACTORY_SCANNER.*binary-checksum-mismatch/);
    assert.equal(out.stdout, "");
  } finally {
    rmSync(root, { recursive: true });
  }
});
