import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { test } from "node:test";
import { setImmediate } from "node:timers/promises";
import type { ActivityRow } from "@acharapakha/factory-contracts";
import { aFence } from "@acharapakha/factory-testkit";
import { liveAnswers, publishTurns } from "../src/activities/host/index.ts";
import { activityBuffer, outputBuffer } from "../src/api/index.ts";
import { execution, turn } from "./host-fixture.ts";

const { logicalTurn, fence } = execution;
const target = { logicalTurn, fence, role: "writer", startedAtMs: 100 } as const;
const row = (sequence: number): ActivityRow => ({
  sequence,
  elapsedMs: sequence,
  phase: "tool",
  tool: "search",
  call: sequence,
  callCount: sequence,
  status: "working",
});

test("a replay cannot renew activity and a fresh heartbeat can resume it without restoring expired rows", (t) => {
  let now = 0;
  t.mock.method(performance, "now", () => now);
  const buffer = activityBuffer();
  const first = { ...target, batch: 2, rows: [row(3)] };
  buffer.publish(first);
  now = 5999;
  for (const update of [
    first,
    { ...first, batch: 1, rows: [] },
    { ...first, batch: 3 },
    { ...first, batch: 4, startedAtMs: 200, rows: [row(4)] },
  ])
    buffer.publish(update);
  assert.equal(buffer.read(target)?.freshness, "running");
  assert.deepEqual(buffer.read(target)?.rows, [row(3)]);
  now++;
  buffer.publish({ ...target, batch: 3, rows: [row(4)] }, 0);
  assert.equal(buffer.read(target)?.freshness, "stale");
  assert.deepEqual(buffer.read(target)?.rows, []);
  buffer.publish({ ...target, batch: 3, rows: [] });
  assert.equal(buffer.read(target)?.freshness, "running");
  assert.deepEqual(buffer.read(target)?.rows, []);
  const end = { ...row(5), phase: "turn", status: "finished", call: null, tool: null } as const;
  buffer.publish({ ...target, batch: 4, rows: [end] });
  buffer.publish({ ...target, batch: 5, rows: [row(6)] });
  assert.deepEqual(buffer.read(target), {
    role: "writer",
    startedAt: new Date(100).toISOString(),
    freshness: "finished",
    rows: [end],
  });
});

test("an early timer still expires unread rows at six seconds", (t) => {
  let now = 0;
  t.mock.method(performance, "now", () => now);
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const buffer = activityBuffer();
  buffer.publish({ ...target, batch: 1, rows: [row(1)] });
  now = 5999.5;
  t.mock.timers.tick(6000);
  assert.deepEqual(buffer.read(target)?.rows, [row(1)]);
  now = 6000.5;
  t.mock.timers.tick(1);
  // Keep the read itself from expiring the rows, so only the timer could have released them.
  now = 5999.5;
  assert.deepEqual(buffer.read(target)?.rows, []);
});

test("only the latest 200 rows of each of the ten most recent executions remain", () => {
  const buffer = activityBuffer();
  for (let batch = 1; batch <= 7; batch++) {
    buffer.publish({ ...target, batch, rows: Array.from({ length: 32 }, (_, i) => row(32 * (batch - 1) + i + 1)) });
  }
  assert.deepEqual(
    buffer.read(target)?.rows,
    Array.from({ length: 200 }, (_, i) => row(25 + i)),
  );
  assert.equal(buffer.read({ ...target, fence: { ...fence, generation: 2 } }), undefined);
  for (let i = 2; i <= 11; i++) buffer.publish({ ...target, logicalTurn: turn(i), batch: 1, rows: [] });
  assert.equal(buffer.read(target), undefined);
  assert.equal(buffer.read({ logicalTurn: turn(2), fence })?.freshness, "running");
});

// A slow request and a lost batch must leave room for recent rows and the last timing sample.
test("the publisher drops oldest rows, limits posts and never retries a failed request", async (t) => {
  let now = 0;
  t.mock.method(performance, "now", () => now);
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const first = Promise.withResolvers<Response>();
  const posts: unknown[] = [];
  t.mock.method(globalThis, "fetch", async (_url: string, init: RequestInit) => {
    posts.push(JSON.parse(String(init.body)));
    if (posts.length === 1) return first.promise;
    throw new Error("offline");
  });
  const publish = publishTurns({
    url: "http://127.0.0.1:1",
    key: randomBytes(32).toString("base64url"),
    projectId: logicalTurn.projectId,
  });
  publish({ ...target, rows: [row(1)] });
  for (let i = 2; i <= 240; i++) publish({ ...target, rows: [row(i)] });
  now = 500;
  t.mock.timers.tick(500);
  assert.equal(posts.length, 1);
  first.reject(new Error("offline"));
  await setImmediate();
  assert.deepEqual(posts[1], { ...target, batch: 2, rows: Array.from({ length: 32 }, (_, i) => row(i + 41)) });
  now += 249;
  t.mock.timers.tick(249);
  assert.equal(posts.length, 2);
  now++;
  t.mock.timers.tick(1);
  assert.deepEqual(posts[2], { ...target, batch: 3, rows: Array.from({ length: 32 }, (_, i) => row(i + 73)) });
  const timing = { startMs: 102, endMs: 900, toolMs: 240, callCount: 240, incomplete: true };
  publish({ ...target, timing, rows: [{ ...row(241), phase: "turn", status: "error", call: null, tool: null }] });
  await setImmediate();
  assert.deepEqual(posts[3], { logicalTurn, fence, ...timing });
  now += 250;
  t.mock.timers.tick(250);
  await setImmediate();
  now += 3000;
  t.mock.timers.tick(3000);
  assert.equal(posts.length, 5);
});

// The previous turn's final update can be lost even when the next turn starts in the same millisecond.
test("a new logical turn or fence starts its own batch and discards pending rows", async (t) => {
  let now = 0;
  t.mock.method(performance, "now", () => now);
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const posts: unknown[] = [];
  t.mock.method(globalThis, "fetch", async (_url: string, init: RequestInit) => {
    posts.push(JSON.parse(String(init.body)));
    return Response.json({ answer: true });
  });
  const publish = publishTurns({
    url: "http://127.0.0.1:1",
    key: randomBytes(32).toString("base64url"),
    projectId: logicalTurn.projectId,
  });
  const next = { ...target, logicalTurn: turn(2) };
  const replacement = { ...next, fence: { ...fence, generation: 2 } };
  for (const update of [target, next, replacement]) {
    publish({ ...update, rows: [row(1)] });
    publish({ ...update, rows: [row(2)] });
    await setImmediate();
    assert.deepEqual(posts.at(-1), { ...update, batch: 1, rows: [row(1)] });
    now += 250;
  }
});

// A mapper regression must be caught before a private field leaves the runner, even if the API would reject it.
test("invalid observations never reach the network", async (t) => {
  const calls = t.mock.method(globalThis, "fetch", async () => Response.json({ answer: true }));
  const live = liveAnswers({ url: "http://127.0.0.1:1", key: randomBytes(32).toString("base64url") });
  const bad = { ...row(1), arguments: "private" };
  const timing = { logicalTurn, fence, startMs: 102, endMs: 900, toolMs: 1, callCount: 1, incomplete: false };
  const leaked = { ...timing, login: "private" };
  await assert.rejects(live.activity({ ...target, batch: 1, rows: [bad] }));
  await assert.rejects(live.timing(leaked));
  const message = { sequence: 1, at: new Date().toISOString(), text: "hello", cut: false, tool: "private" };
  await assert.rejects(live.output({ logicalTurn, fence, state: "text", message }));
  assert.equal(calls.mock.callCount(), 0);
  await live.timing(timing);
  assert.equal(calls.mock.callCount(), 1);
});

test("a report survives a cut line and a replay, but never a failed scan or a new turn", () => {
  const buffer = outputBuffer();
  const at = new Date().toISOString();
  const line = "Progress: coding | 0% | 1440 min";
  const send = (sequence: number, text: string, cut = false) =>
    buffer.publish({ logicalTurn, fence, state: "text", message: { sequence, text, cut, at } });
  send(1, line);
  send(2, "Progress: finished | 100% | 0 min", true);
  send(1, "Progress: replay | 1% | 9 min");
  assert.deepEqual(buffer.report(target), { runId: fence.runId, at, line });
  assert.equal(buffer.report({ logicalTurn: turn(logicalTurn.logicalTurnSeq + 1), fence }), undefined);
  buffer.publish({ logicalTurn, fence, state: "withheld" });
  assert.equal(buffer.report(target), undefined);
});

test("live text survives silence, respects both window limits and leaves with the execution", (t) => {
  const buffer = outputBuffer();
  const read = () => buffer.read(logicalTurn.projectId, fence.runId, target);
  const at = new Date().toISOString();
  const message = (sequence: number, text: string) => ({ sequence, at, text, cut: false });
  for (let i = 1; i <= 101; i++) buffer.publish({ logicalTurn, fence, state: "text", message: message(i, "short") });
  assert.equal(read().messages.length, 100);
  assert.equal(read().messages[0]?.sequence, 2);
  assert.ok(read().omitted);
  for (let i = 102; i <= 106; i++)
    buffer.publish({ logicalTurn, fence, state: "text", message: message(i, "🌍".repeat(4096)) });
  t.mock.method(performance, "now", () => 1e9);
  assert.deepEqual(
    read().messages.map((m) => m.sequence),
    [103, 104, 105, 106],
  );
  const replacement = { logicalTurn, fence: { ...fence, generation: 2 } };
  buffer.publish({ ...replacement, state: "text", message: message(1, "new") });
  buffer.end(target);
  assert.equal(buffer.read(logicalTurn.projectId, fence.runId, replacement).messages[0]?.text, "new");
  buffer.end(replacement);
  assert.equal(buffer.read(logicalTurn.projectId, fence.runId, replacement).state, "none");
  buffer.publish({ logicalTurn, fence, state: "text", message: message(1, "first") });
  for (let i = 1; i <= 10; i++)
    buffer.publish({
      logicalTurn,
      fence: aFence({ runId: `another-${i}` }),
      state: "text",
      message: message(1, "next"),
    });
  assert.equal(read().state, "none");
});

// The second go numbers its messages after the first. A later number that arrives first would drop the earlier text.
test("the second go of a turn waits for what the first still sends", async (t) => {
  const posts: unknown[] = [];
  const first = Promise.withResolvers<void>();
  t.mock.method(globalThis, "fetch", async (_url: string, init: RequestInit) => {
    const body = JSON.parse(String(init.body));
    if (body.message) posts.push(body.message.sequence);
    if (body.message?.sequence === 1) await first.promise;
    return Response.json({ answer: true });
  });
  const publish = publishTurns({
    url: "http://127.0.0.1:1",
    key: randomBytes(32).toString("base64url"),
    projectId: logicalTurn.projectId,
  });
  const text = (sequence: number) => {
    const message = { sequence, at: new Date().toISOString(), text: "text", cut: false };
    return { rows: [], output: { state: "text" as const, message } };
  };
  publish({ ...target, rows: [] });
  const sent = publish({ ...target, ...text(1) });
  await setImmediate();
  const timing = { startMs: 102, endMs: 900, toolMs: 1, callCount: 1, incomplete: false };
  publish({ ...target, rows: [], timing });
  const again = { ...target, startedAtMs: 1000 };
  publish({ ...again, rows: [] });
  const next = publish({ ...again, ...text(2) });
  await setImmediate();
  assert.deepEqual(posts, [1]);
  first.resolve();
  await Promise.all([sent, next]);
  assert.deepEqual(posts, [1, 2]);
  publish({ ...again, rows: [], timing });
});

test("interleaved turns publish live text and activity batches independently", async (t) => {
  const posts: unknown[] = [];
  t.mock.method(globalThis, "fetch", async (_url: string, init: RequestInit) => {
    posts.push(JSON.parse(String(init.body)));
    return Response.json({ answer: true });
  });
  const publish = publishTurns({
    url: "http://127.0.0.1:1",
    key: randomBytes(32).toString("base64url"),
    projectId: logicalTurn.projectId,
  });
  const other = { ...target, fence: aFence({ runId: "other" }) };
  publish({ ...target, rows: [row(1)] });
  publish({ ...other, rows: [row(2)] });
  const timing = { startMs: 102, endMs: 900, toolMs: 1, callCount: 1, incomplete: false };
  for (const turn of [target, other]) {
    const message = { sequence: 1, at: new Date().toISOString(), text: turn.fence.runId, cut: false };
    const output = { state: "text", message } as const;
    await publish({ ...turn, rows: [], output });
    assert.deepEqual(posts.at(-1), { logicalTurn, fence: turn.fence, ...output });
    publish({ ...turn, rows: [], timing });
  }
  assert.deepEqual(posts.slice(0, 2), [
    { ...target, batch: 1, rows: [row(1)] },
    { ...other, batch: 1, rows: [row(2)] },
  ]);
});
