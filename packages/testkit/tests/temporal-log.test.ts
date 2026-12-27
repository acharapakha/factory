import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { test } from "node:test";

function run(body: string) {
  const moduleUrl = new URL("../src/temporal-log.ts", import.meta.url).href;
  const workerUrl = import.meta.resolve("@temporalio/worker");
  const child = spawnSync(
    process.execPath,
    [
      "--input-type=module",
      "--eval",
      `import { after, test } from "node:test";
       import { Runtime } from ${JSON.stringify(workerUrl)};
       import { temporalLog } from ${JSON.stringify(moduleUrl)};
       ${body}`,
    ],
    // A runtime catches SIGTERM.
    { encoding: "utf8", timeout: 10_000, killSignal: "SIGKILL" },
  );
  assert.ifError(child.error);
  return child;
}

test("unexpected Temporal warnings and errors are visible even if the process is killed", () => {
  const { signal, stderr } = run(`
    const logger = Runtime.instance().logger;
    logger.warn("No activities registered, not polling for activity tasks");
    logger.warn("No activities registered, not polling for activity tasks after losing connection");
    logger.error("Worker could not start");
    // The SDK holds each message for up to 200 ms.
    await new Promise((resolve) => setTimeout(resolve, 500));
    process.kill(process.pid, "SIGKILL");
  `);
  assert.equal(signal, "SIGKILL");
  assert.match(stderr, /\[WARN\] No activities registered, not polling for activity tasks after losing connection/);
  assert.match(stderr, /\[ERROR\] Worker could not start/);
  assert.doesNotMatch(stderr, /not polling for activity tasks$/m);
});

test("routine Temporal context survives both teardown failure and the next test", () => {
  const { status, stderr } = run(`
    test("failing teardown", (t) => {
      temporalLog.info("Worker state changed", { state: "INITIAL_TEST" });
      t.after(() => { throw new Error("teardown failed"); });
    });
    test("passing test", () => {
      temporalLog.info("Worker state changed", { state: "FOLLOWING_TEST" });
    });
    test("final failing teardown", (t) => {
      temporalLog.info("Worker state changed", { state: "FINAL_TEST" });
      t.after(() => { throw new Error("final teardown failed"); });
    });
  `);
  assert.equal(status, 1);
  assert.match(stderr, /INITIAL_TEST/);
  assert.match(stderr, /FINAL_TEST/);
  assert.doesNotMatch(stderr, /FOLLOWING_TEST/);
});

test("what fails on purpose and the test server's missing capability are shown only for a failed test, and once", () => {
  const { status, stderr } = run(`
    const runtime = Runtime.instance();
    const { logger } = runtime;
    after(() => runtime.shutdown());
    const capability = "Temporal Server 1.16.0 or newer is required to guarantee that the latest heartbeat details are preserved when an activity fails; the server did not advertise the activity_failure_include_heartbeat capability, so heartbeat details may be lost on failure";
    const log = (test) => {
      for (const message of ["Activity failed", "Workflow failed", capability]) logger.warn(message, { test });
    };
    test("passing", () => log("PASSED"));
    test("failing", () => { log("FAILED"); throw new Error("failed"); });
    test("passing after it", () => logger.warn("Activity failed to start", { test: "OTHER" }));
  `);
  assert.equal(status, 1);
  assert.doesNotMatch(stderr, /PASSED/);
  assert.equal(stderr.match(/FAILED/g)?.length, 3);
  assert.match(stderr, /OTHER/);
});

test("the full routine transcript survives an explicit nonzero exit", () => {
  const { status, stderr } = run(`
    for (let i = 0; i < 256; i++) {
      temporalLog.info("Worker state changed", { state: "x".repeat(1024) });
    }
    temporalLog.info("Worker state changed", { state: "LAST_ENTRY" });
    process.exit(1);
  `);
  assert.equal(status, 1);
  assert.equal(stderr.match(/\[INFO\] Worker state changed/g)?.length, 257);
  assert.match(stderr, /LAST_ENTRY/);
});
