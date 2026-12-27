import assert from "node:assert/strict";
import { ChildProcess } from "node:child_process";
import type { TestContext } from "node:test";
import type { ClaudeValues } from "@acharapakha/factory-connectors/runtime-claude";
import { checkRules, validateQuotaObservation } from "@acharapakha/factory-contracts";
import type { RuntimeEvent } from "@acharapakha/factory-ports/worker-runtime";

const isFields = (value: unknown): value is Readonly<Record<string, unknown>> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** Observe the CLI's actual bytes before the connector reads its pipe. Keep them in memory only. */
export async function checkStreamQuota(
  t: TestContext,
  run: () => Promise<RuntimeEvent<ClaudeValues>[]>,
): Promise<RuntimeEvent<ClaudeValues>[]> {
  const chunks: Buffer[] = [];
  const emit = ChildProcess.prototype.emit;
  const tap = t.mock.method(
    ChildProcess.prototype,
    "emit",
    function (this: ChildProcess, event: string | symbol, ...args: unknown[]) {
      const stdout = this.stdout;
      if (stdout && event === "spawn" && this.spawnargs.includes("stream-json")) {
        const push = stdout.push.bind(stdout);
        stdout.push = (chunk: unknown, encoding?: BufferEncoding) => {
          if (Buffer.isBuffer(chunk)) chunks.push(chunk);
          return push(chunk, encoding);
        };
      }
      return emit.call(this, event, ...args);
    },
  );
  let events: RuntimeEvent<ClaudeValues>[];
  try {
    events = await run();
  } finally {
    tap.mock.restore();
  }
  const session = events.find((event) => event.type === "session.started");
  if (!session) return events;
  const lines = Buffer.concat(chunks).toString("utf8").trim().split("\n");
  const frames = lines.map((line): unknown => JSON.parse(line)).filter(isFields);
  assert.ok(frames.some((frame) => frame.type === "system" && frame.session_id === session.nativeSessionId));
  const names = new Set<string>();
  for (const { type, session_id, rate_limit_info: info } of frames) {
    if (type !== "rate_limit_event" || session_id !== session.nativeSessionId || !isFields(info)) continue;
    if (info.status !== "allowed" && info.status !== "allowed_warning" && info.status !== "rejected") continue;
    const name = info.rateLimitType ?? info.rate_limit_type;
    if (info.rate_limit_type != null && name !== info.rate_limit_type) continue;
    if (
      name === "five_hour" ||
      name === "seven_day" ||
      name === "seven_day_opus" ||
      name === "seven_day_sonnet" ||
      name === "overage"
    )
      names.add(name);
  }
  const observations = events.filter((event) => event.type === "rate_limit_observed");
  if (names.size) assert.ok(observations.length, "the CLI reported named quota without a connector observation");
  for (const { observation } of observations) {
    assert.ok(validateQuotaObservation(observation));
    assert.equal(observation.variant, "observed");
    assert.deepEqual(checkRules(observation), []);
    assert.deepEqual(new Set(observation.windows.map(({ kind }) => kind)), names);
  }
  return events;
}
