import { aroundEach } from "bun:test";
import { writeSync } from "node:fs";
import { Runtime } from "@temporalio/worker";
import { transcript } from "./transcript.ts";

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

type TestLifecycle = {
  onTestFailed(callback: () => void): void;
};

export function createTemporalLog(write: (text: string) => void, flush: () => void) {
  const log = transcript(write);
  return {
    logger: log.logger,
    async aroundTest(run: () => Promise<void>, context: TestLifecycle) {
      context.onTestFailed(() => {
        flush();
        log.finish(true);
      });
      await run();
      flush();
      log.finish(false);
    },
    onExit(code: number) {
      flush();
      if (code !== 0) log.finish(true);
    },
  };
}

/** Takes the messages the SDK still holds without starting a runtime. */
const log = createTemporalLog(stderr, () => Runtime._instance?.flushLogs());

/** For calls that take a logger of their own, such as the bundler. */
export const temporalLog = log.logger;

// Core has to pass its messages on, or none of them could be kept back. The SDK holds all messages for a moment then.
// Set defaults without starting a runtime, which would keep a process alive even if it never starts a worker.
Runtime.defaultOptions = {
  logger: temporalLog,
  telemetryOptions: { logging: { filter: { core: "WARN", other: "WARN" }, forward: {} } },
};

aroundEach(log.aroundTest);
process.on("exit", log.onExit);
