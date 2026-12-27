import assert from "node:assert/strict";
import { type TestContext, test } from "node:test";
import { execution, fixtureHost, hash, raw } from "./host-fixture.ts";

const run = "Run run-1 (generation 1)";
const silent = `${run} may be stuck. No text or tool activity for 10 minutes.`;
const resumed = `${run} has text or tool activity again.`;
const failing = `${run} may be stuck. The same tool failed 5 times in a row.`;
const recovered = `${run} is no longer repeating the same tool failure.`;
const minute = 60_000;

function watching(t: TestContext) {
  const f = fixtureHost(t);
  const lines: string[] = [];
  f.options.progress = (line) => lines.push(line);
  t.mock.timers.enable({ apis: ["setInterval"] });
  let elapsed = 0;
  const now = t.mock.method(performance, "now", () => elapsed);
  function advance(ms: number) {
    elapsed += ms;
    t.mock.timers.tick(ms);
  }
  const start = { type: "session.started", nativeSessionId: "native", cliVersion: f.pins.cliVersion } as const;
  return { ...f, lines, start, advance, now };
}

test("a reviewer can read for a long time and gets ten fresh minutes after the last parallel tool closes", async (t) => {
  const f = watching(t);
  const head = "1".repeat(40);
  f.launch.workspace = { repository: "repo", baseRevision: head };
  f.launch.review = { baseRevision: "2".repeat(40), diffDigest: hash("diff"), journalId: `journal-${"3".repeat(64)}` };
  f.state.head = head;
  const warnings: number[] = [];
  f.state.turn = async function* () {
    yield f.start;
    const tool = "mcp__sandbox__read_file";
    for (const callId of ["a", "b"]) yield { type: "tool.requested", tool, callId };
    yield { type: "tool.completed", tool, callId: "b", status: "ok" };
    f.advance(45 * minute);
    yield { type: "tool.completed", tool, callId: "a", status: "ok" };
    f.advance(10 * minute - 1);
    warnings.push(f.lines.length);
    f.advance(1);
    f.advance(minute);
    warnings.push(f.lines.length);
    yield { type: "assistant.text", text: raw };
    f.advance(9 * minute);
    yield { type: "assistant.text", text: raw };
    f.advance(9 * minute);
    yield { type: "turn.completed", stopReason: "max_steps" };
  };
  const host = await f.open();
  await host.ready();
  assert.equal((await host.run(execution)).variant, "completed");
  await host.end();
  assert.deepEqual(warnings, [0, 1]);
  assert.deepEqual(f.lines, [silent, resumed]);
});

test("only matched consecutive failures count, independently of silence and without revealing the tool", async (t) => {
  const f = watching(t);
  let id = 0;
  const notices: number[] = [];
  function* calls(n: number, status: "error" | "denied" | "ok", tool = raw) {
    for (let i = 0; i < n; i++) {
      const callId = String(++id);
      yield { type: "tool.requested", tool, callId } as const;
      const result = { type: "tool.completed", tool, callId, status } as const;
      yield { ...result, callId: "unknown" };
      yield { ...result, tool: "wrong" };
      yield result;
      yield result;
    }
  }
  f.state.turn = async function* () {
    yield f.start;
    yield* calls(4, "error");
    yield* calls(4, "error", "other");
    yield* calls(4, "denied", "other");
    yield* calls(1, "ok", "other");
    yield* calls(4, "denied", "other");
    notices.push(f.lines.length);
    yield* calls(1, "denied", "other");
    notices.push(f.lines.length);
    yield* calls(1, "denied", "other");
    f.advance(10 * minute);
    yield* calls(1, "denied", "other");
    notices.push(f.lines.length);
    yield* calls(5, "error", "other");
    yield* calls(1, "ok");
    yield { type: "turn.completed", stopReason: "end" };
  };
  const host = await f.open();
  await host.ready();
  assert.equal((await host.run(execution)).variant, "completed");
  assert.deepEqual(notices, [0, 1, 3]);
  assert.deepEqual(f.lines, [failing, silent, resumed, recovered, failing, recovered]);
  assert.deepEqual(f.advice, []);
});

test("a broken terminal cannot change the result or prevent cleanup after repeated failures", async (t) => {
  const f = watching(t);
  f.options.progress = (line) => {
    f.lines.push(line);
    throw new Error("closed");
  };
  f.state.turn = async function* () {
    yield f.start;
    for (let i = 0; i < 5; i++) {
      const call = { tool: raw, callId: String(i) };
      yield { type: "tool.requested", ...call };
      yield { type: "tool.completed", ...call, status: "error" };
    }
    yield { type: "turn.completed", stopReason: "end" };
  };
  const host = await f.open();
  await host.ready();
  assert.equal((await host.run(execution)).variant, "completed");
  assert.deepEqual(f.lines, [failing, `${run} finished.`]);
  assert.ok(f.steps.includes("close"));
});

for (const [exit, message] of [
  ["complete", "finished"],
  ["limit", "reached the provider limit"],
  ["error", "failed"],
  ["throw", "failed"],
  ["stop", "was interrupted"],
] as const) {
  test(`an outstanding warning closes once and the timer stops on ${exit}`, { timeout: 5000 }, async (t) => {
    const f = watching(t);
    const interrupted = Promise.withResolvers<void>();
    f.state.interrupted = interrupted.resolve;
    const host = await f.open();
    await host.ready();
    let teardown: ReturnType<typeof host.end> | undefined;
    f.state.turn = async function* () {
      yield f.start;
      f.advance(10 * minute);
      switch (exit) {
        case "complete":
          yield { type: "turn.completed", stopReason: "end" };
          break;
        case "limit":
          yield { type: "turn.limit", kind: "quota", detail: "rate_limit", resetsAt: null };
          break;
        case "stop":
          teardown = host.end();
          await interrupted.promise;
          break;
        case "throw":
          throw new Error(raw);
        case "error":
          yield { type: "error", errorClass: "transient", detail: "provider_unavailable" };
      }
    };
    const turn = host.run(execution);
    if (exit === "complete" || exit === "limit") {
      assert.equal((await turn).variant, exit === "complete" ? "completed" : "limit_hit");
      await host.end();
    } else {
      await assert.rejects(turn, exit === "stop" ? { message: "stopped" } : { type: "turn_lost" });
      await teardown;
    }
    const before = f.now.mock.callCount();
    f.advance(11 * minute);
    assert.equal(f.now.mock.callCount(), before);
    assert.deepEqual(f.lines, [silent, `${run} ${message}.`]);
  });
}
