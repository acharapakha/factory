import { afterEach, mock, spyOn } from "bun:test";
import { ChildProcess } from "node:child_process";
import type { ClaudeValues } from "@acharapakha/factory-connectors/runtime-claude";
import type { RuntimeEvent } from "@acharapakha/factory-ports/worker-runtime";

import { verifyStreamQuota } from "./stream-quota.ts";

afterEach(() => {
  mock.restore();
});

/** Observe the CLI's actual bytes before the connector reads its pipe. Keep them in memory only. */
export async function checkStreamQuota(
  run: () => Promise<RuntimeEvent<ClaudeValues>[]>,
): Promise<RuntimeEvent<ClaudeValues>[]> {
  const chunks: Buffer[] = [];
  const emit = ChildProcess.prototype.emit;
  const tap = spyOn(ChildProcess.prototype, "emit").mockImplementation(function (
    this: ChildProcess,
    event: string | symbol,
    ...args: unknown[]
  ) {
    const stdout = this.stdout;
    if (stdout && event === "spawn" && this.spawnargs.includes("stream-json")) {
      const push = stdout.push.bind(stdout);
      stdout.push = (chunk: unknown, encoding?: BufferEncoding) => {
        if (Buffer.isBuffer(chunk)) chunks.push(chunk);
        return push(chunk, encoding);
      };
    }
    return emit.call(this, event, ...args);
  });
  let events: RuntimeEvent<ClaudeValues>[];
  try {
    events = await run();
  } finally {
    tap.mockRestore();
  }
  return verifyStreamQuota(events, Buffer.concat(chunks));
}
