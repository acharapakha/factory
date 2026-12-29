import { expect, test } from "bun:test";
import { spawnSync } from "node:child_process";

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
  expect(child.error).toBeFalsy();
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
  expect(signal).toBe("SIGKILL");
  expect(stderr).toMatch(/\[WARN\] No activities registered, not polling for activity tasks after losing connection/);
  expect(stderr).toMatch(/\[ERROR\] Worker could not start/);
  expect(stderr).not.toMatch(/not polling for activity tasks$/m);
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
  expect(status).toBe(1);
  expect(stderr).toMatch(/INITIAL_TEST/);
  expect(stderr).toMatch(/FINAL_TEST/);
  expect(stderr).not.toMatch(/FOLLOWING_TEST/);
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
  expect(status).toBe(1);
  expect(stderr).not.toMatch(/PASSED/);
  expect(stderr.match(/FAILED/g)?.length).toBe(3);
  expect(stderr).toMatch(/OTHER/);
});

test("the full routine transcript survives an explicit nonzero exit", () => {
  const { status, stderr } = run(`
    for (let i = 0; i < 256; i++) {
      temporalLog.info("Worker state changed", { state: "x".repeat(1024) });
    }
    temporalLog.info("Worker state changed", { state: "LAST_ENTRY" });
    process.exit(1);
  `);
  expect(status).toBe(1);
  expect(stderr.match(/\[INFO\] Worker state changed/g)?.length).toBe(257);
  expect(stderr).toMatch(/LAST_ENTRY/);
});
