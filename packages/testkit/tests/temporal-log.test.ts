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
      `import { test } from "node:test";
       import { Runtime } from ${JSON.stringify(workerUrl)};
       import { temporalLog } from ${JSON.stringify(moduleUrl)};
       ${body}`,
    ],
    { encoding: "utf8", timeout: 10_000 },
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
