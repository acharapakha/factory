import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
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

  // Why: the switch that kills a process at a chosen point must never pass unnoticed into a real one.
  test("refuses the test switch for faults", () => {
    for (const NODE_ENV of ["production", "test"]) {
      const out = runWorker({ FACTORY_PROJECTS: P1, FACTORY_FAULTS: "commit-turn.before-commit", NODE_ENV });
      assert.equal(out.status, 1);
      assert.match(out.stderr, /FACTORY_FAULTS is a test switch/);
    }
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

test("worker startup does not require credentials for a check log reader", () => {
  const out = runWorker({
    FACTORY_PROJECTS: P1,
    FACTORY_WORKFLOW_BUILD: "build",
    FACTORY_INSTANCE_ID: "local",
    FACTORY_HOST_ID: "host",
    FACTORY_DATA_ROOT: "/nowhere",
    FACTORY_SANDBOX_IMAGE: "image",
    FACTORY_SCANNER: "/nowhere/scanner",
    FACTORY_READ_CHECK_LOGS: "true",
  });
  assert.equal(out.status, 1);
  assert.match(out.stderr, /Set PGHOST/);
});
