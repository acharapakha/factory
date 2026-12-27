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

// Let Core print directly. Forwarding through the SDK buffers both Core and worker logs before they reach our logger.
// Set defaults without starting a runtime, which would keep a process alive even if it never starts a worker.
Runtime.defaultOptions = {
  logger: temporalLog,
  telemetryOptions: { logging: { filter: { core: "WARN", other: "WARN" } } },
};

beforeEach((t) => {
  // The previous test's teardown has finished by now. Keep setup output for the first test.
  if (previous?.passed) lines.length = 0;
  else if (previous) print();
  previous = t;
});

process.on("exit", (code) => {
  if (code !== 0 || previous?.passed === false) print();
});
