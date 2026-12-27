import { writeSync } from "node:fs";
import { beforeEach } from "node:test";
import { inspect } from "node:util";
import { DefaultLogger, Runtime } from "@temporalio/worker";

const routineInfo = new Set([
  "Worker state changed",
  "Workflow bundle created",
  "No Nexus services registered, not polling for Nexus tasks",
]);
const routineWarnings = new Set([
  "No activities registered, not polling for activity tasks",
  "No workflows registered, not polling for workflow tasks",
  // Tests make activities and workflows fail on purpose, and what they check is how the work goes on.
  "Activity failed",
  "Workflow failed",
  // The newest test server that skips time doesn't advertise this capability, so every worker on it says so.
  "Temporal Server 1.16.0 or newer is required to guarantee that the latest heartbeat details are preserved when an activity fails; the server did not advertise the activity_failure_include_heartbeat capability, so heartbeat details may be lost on failure",
]);
const lines: string[] = [];
let previous: { readonly passed: boolean } | undefined;

const retry = new Int32Array(new SharedArrayBuffer(4));
function stderr(text: string): void {
  const bytes = Buffer.from(text);
  let offset = 0;
  while (offset < bytes.length) {
    try {
      offset += writeSync(2, bytes, offset);
    } catch (error) {
      // The test runner can give its child a nonblocking pipe. Wait for room, even during exit.
      if (!(error instanceof Error && "code" in error && error.code === "EAGAIN")) throw error;
      Atomics.wait(retry, 0, 0, 1);
    }
  }
}

function print(): void {
  if (lines.length > 0) stderr(`What Temporal logged:\n${lines.splice(0).join("")}`);
}

/** For calls that take a logger of their own, such as the bundler. */
export const temporalLog = new DefaultLogger("INFO", ({ level, message, meta, timestampNanos }) => {
  const at = Number(timestampNanos / 1_000_000n);
  const line = `${new Date(at).toISOString()} [${level}] ${message}${meta === undefined ? "" : ` ${inspect(meta)}`}\n`;
  if ((level === "INFO" && routineInfo.has(message)) || (level === "WARN" && routineWarnings.has(message))) {
    lines.push(line);
  } else {
    stderr(line);
  }
});

// Core has to pass its messages on, or none of them could be kept back. The SDK holds all messages for a moment then.
// Set defaults without starting a runtime, which would keep a process alive even if it never starts a worker.
Runtime.defaultOptions = {
  logger: temporalLog,
  telemetryOptions: { logging: { filter: { core: "WARN", other: "WARN" }, forward: {} } },
};

/** Takes the messages that the SDK still holds, but only if there is a runtime. `Runtime.instance` would start one. */
const flush = () => Runtime._instance?.flushLogs();

beforeEach((t) => {
  // The previous test's teardown has finished by now. Keep setup output for the first test.
  flush();
  if (previous?.passed) lines.length = 0;
  else if (previous) print();
  previous = t;
});

process.on("exit", (code) => {
  flush();
  if (code !== 0 || previous?.passed === false) print();
});
