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

  // Why: a worker without configured projects or with an invalid project ID must fail closed before connecting.
  test("refuses missing or invalid FACTORY_PROJECTS at startup", () => {
    const empty = runWorker({ FACTORY_PROJECTS: "" });
    assert.equal(empty.status, 1);
    assert.match(empty.stderr, /FACTORY_PROJECTS/);

    const badId = runWorker({ FACTORY_PROJECTS: "../escape" });
    assert.equal(badId.status, 1);
    assert.match(badId.stderr, /invalid projectId/i);
  });

  // Why: without control activities a workflow would start and then wait forever for its first call. This message comes
  // after the workflow bundle was built, so it also proves that every feature's workflows bundle together.
  test("refuses to start without control activities and names what is missing", () => {
    const out = runWorker({ FACTORY_PROJECTS: P1, TEMPORAL_ADDRESS: "127.0.0.1:1" });
    assert.equal(out.status, 1);
    assert.match(out.stderr, new RegExp(`no control activities are registered for proj-${P1} on queue "control"`));
  });
});
