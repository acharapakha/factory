import assert from "node:assert/strict";
import { test } from "node:test";
import { createProgressWatch, observeProgress } from "../src/index.ts";

const minute = 60_000;
const call = { tool: "run", callId: "one" };

test("only uninterrupted silence for two minutes after the warning ends a turn", () => {
  let watch = createProgressWatch(0);
  function at(minutes: number, event: Parameters<typeof observeProgress>[1] = { type: "tick" }) {
    const result = observeProgress(watch, event, minutes * minute);
    watch = result.watch;
    return result;
  }
  assert.equal(at(10).notice?.kind, "silent");
  assert.equal(at(11, { type: "assistant.text" }).notice?.kind, "resumed");
  assert.equal(at(12).end, undefined);
  assert.equal(at(21).notice?.kind, "silent");
  at(22, { type: "tool.requested", ...call });
  assert.equal(at(90).end, undefined);
  at(91, { type: "tool.completed", ...call, status: "ok" });
  assert.equal(at(105).notice?.kind, "silent");
  assert.equal(at(106).end, undefined);
  assert.equal(at(107).end, "progress_silent");
  assert.equal(at(108).end, undefined);
});

// Why: a wrong limit of a connector must neither cut the grace short nor switch the rule off.
for (const [quietMs, minutes] of [
  [5 * minute, 12],
  [Number.POSITIVE_INFINITY, 12],
  [Number.NaN, 12],
  [30 * minute, 30],
] as const)
  test(`a quiet limit of ${quietMs} ends a silent turn after ${minutes} minutes`, () => {
    const warned = observeProgress(createProgressWatch(0, quietMs), { type: "tick" }, 10 * minute);
    assert.equal(warned.notice?.kind, "silent");
    assert.equal(observeProgress(warned.watch, { type: "tick" }, minutes * minute - 1).end, undefined);
    assert.equal(observeProgress(warned.watch, { type: "tick" }, minutes * minute).end, "progress_silent");
  });

test("both the status and the exact failure must repeat, and success resets the count", () => {
  let watch = createProgressWatch(0);
  function answer(status: "ok" | "error" | "denied", identicalFailures?: number) {
    const start = observeProgress(watch, { type: "tool.requested", ...call }, 0);
    const result = observeProgress(
      start.watch,
      {
        type: "tool.completed",
        ...call,
        status,
        ...(identicalFailures !== undefined && { identicalFailures }),
      },
      0,
    );
    watch = result.watch;
    return result.end;
  }
  for (let i = 0; i < 19; i++) assert.equal(answer("denied"), undefined);
  assert.equal(answer("error"), undefined);
  for (let i = 0; i < 18; i++) assert.equal(answer("error"), undefined);
  assert.equal(answer("ok"), undefined);
  for (let i = 0; i < 19; i++) assert.equal(answer("error"), undefined);
  assert.equal(answer("error", 1), undefined);
  for (let i = 2; i < 20; i++) assert.equal(answer("error", i), undefined);
  assert.equal(answer("error", 20), "progress_loop");
  assert.equal(answer("error", 21), undefined);
  // A tool outside the workspace supplies only its name and status.
  watch = createProgressWatch(0);
  for (let i = 0; i < 19; i++) assert.equal(answer("error"), undefined);
  assert.equal(answer("error"), "progress_loop");
});
