import { describe, expect, it } from "bun:test";
import { createTemporalLog } from "@acharapakha/factory-testkit/temporal-log";

function scenario() {
  let stderr = "";
  let status = 0;
  const failedTests: string[] = [];
  let signal: NodeJS.Signals | null = null;
  const { logger, aroundTest, onExit } = createTemporalLog(
    (text) => {
      stderr += text;
    },
    () => {},
  );

  return {
    logger,
    async test(name: string, body: () => void, teardown = () => {}) {
      const callbacks: (() => void)[] = [];
      await aroundTest(
        async () => {
          try {
            try {
              body();
            } finally {
              teardown();
            }
          } catch {
            status = 1;
            failedTests.push(name);
            for (const callback of callbacks) callback();
          }
        },
        { onTestFailed: (callback) => callbacks.push(callback) },
      );
    },
    kill(received: NodeJS.Signals) {
      signal = received;
    },
    exit(code: number) {
      status = code;
      onExit(code);
    },
    outcome: () => ({ status, signal, stderr, failedTests }),
  };
}

describe("temporal log", () => {
  it("unexpected Temporal warnings and errors are visible even if the process is killed", () => {
    const run = scenario();
    const { logger } = run;
    logger.warn("No activities registered, not polling for activity tasks");
    logger.warn("No activities registered, not polling for activity tasks after losing connection");
    logger.error("Worker could not start");
    // A killed process has no opportunity to flush its transcript.
    run.kill("SIGKILL");
    const { signal, stderr } = run.outcome();
    expect(signal).toBe("SIGKILL");
    expect(stderr).toMatch(/\[WARN\] No activities registered, not polling for activity tasks after losing connection/);
    expect(stderr).toMatch(/\[ERROR\] Worker could not start/);
    expect(stderr).not.toMatch(/not polling for activity tasks$/m);
  });

  it("routine Temporal context survives both teardown failure and the next test", async () => {
    const run = scenario();
    const { logger } = run;
    await run.test(
      "failing teardown",
      () => logger.info("Worker state changed", { state: "INITIAL_TEST" }),
      () => {
        throw new Error("teardown failed");
      },
    );
    await run.test("passing test", () => logger.info("Worker state changed", { state: "FOLLOWING_TEST" }));
    await run.test(
      "final failing teardown",
      () => logger.info("Worker state changed", { state: "FINAL_TEST" }),
      () => {
        throw new Error("final teardown failed");
      },
    );
    const { status, stderr, failedTests } = run.outcome();
    expect(status).toBe(1);
    expect(failedTests).toEqual(["failing teardown", "final failing teardown"]);
    expect(stderr).toMatch(/INITIAL_TEST/);
    expect(stderr).toMatch(/FINAL_TEST/);
    expect(stderr).not.toMatch(/FOLLOWING_TEST/);
  });

  it("what fails on purpose and the test server's missing capability are shown only for a failed test, and once", async () => {
    const run = scenario();
    const { logger } = run;
    const capability =
      "Temporal Server 1.16.0 or newer is required to guarantee that the latest heartbeat details are preserved when an activity fails; the server did not advertise the activity_failure_include_heartbeat capability, so heartbeat details may be lost on failure";
    const log = (test: string) => {
      for (const message of ["Activity failed", "Workflow failed", capability]) logger.warn(message, { test });
    };
    await run.test("passing", () => log("PASSED"));
    await run.test("failing", () => {
      log("FAILED");
      throw new Error("failed");
    });
    await run.test("passing after it", () => logger.warn("Activity failed to start", { test: "OTHER" }));
    const { status, stderr, failedTests } = run.outcome();
    expect(status).toBe(1);
    expect(failedTests).toEqual(["failing"]);
    expect(stderr).not.toMatch(/PASSED/);
    expect(stderr.match(/FAILED/g)?.length).toBe(3);
    expect(stderr).toMatch(/OTHER/);
  });

  it("the full routine transcript survives an explicit nonzero exit", () => {
    const run = scenario();
    for (let i = 0; i < 256; i++) {
      run.logger.info("Worker state changed", { state: "x".repeat(1024) });
    }
    run.logger.info("Worker state changed", { state: "LAST_ENTRY" });
    run.exit(1);
    const { status, stderr } = run.outcome();
    expect(status).toBe(1);
    expect(stderr.match(/\[INFO\] Worker state changed/g)?.length).toBe(257);
    expect(stderr).toMatch(/LAST_ENTRY/);
  });
});
