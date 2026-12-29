import { describe, expect, it } from "bun:test";
import { createProgressWatch, observeProgress } from "../src/index.ts";

const minute = 60_000;
const call = { tool: "run", callId: "one" };

describe("progress watch", () => {
  it("only uninterrupted silence for two minutes after the warning ends a turn", () => {
    let watch = createProgressWatch(0);
    function at(minutes: number, event: Parameters<typeof observeProgress>[1] = { type: "tick" }) {
      const result = observeProgress(watch, event, minutes * minute);
      watch = result.watch;
      return result;
    }
    expect(at(10).notice?.kind).toBe("silent");
    expect(at(11, { type: "assistant.text" }).notice?.kind).toBe("resumed");
    expect(at(12).end).toBe(undefined);
    expect(at(21).notice?.kind).toBe("silent");
    at(22, { type: "tool.requested", ...call });
    expect(at(90).end).toBe(undefined);
    at(91, { type: "tool.completed", ...call, status: "ok" });
    expect(at(105).notice?.kind).toBe("silent");
    expect(at(106).end).toBe(undefined);
    expect(at(107).end).toBe("progress_silent");
    expect(at(108).end).toBe(undefined);
  });

  // Why: a wrong limit of a connector must neither cut the grace short nor switch the rule off.
  for (const [quietMs, minutes] of [
    [5 * minute, 12],
    [Number.POSITIVE_INFINITY, 12],
    [Number.NaN, 12],
    [30 * minute, 30],
  ] as const)
    it(`a quiet limit of ${quietMs} ends a silent turn after ${minutes} minutes`, () => {
      const warned = observeProgress(createProgressWatch(0, quietMs), { type: "tick" }, 10 * minute);
      expect(warned.notice?.kind).toBe("silent");
      expect(observeProgress(warned.watch, { type: "tick" }, minutes * minute - 1).end).toBe(undefined);
      expect(observeProgress(warned.watch, { type: "tick" }, minutes * minute).end).toBe("progress_silent");
    });

  it("both the status and the exact failure must repeat, and success resets the count", () => {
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
    for (let i = 0; i < 19; i++) expect(answer("denied")).toBe(undefined);
    expect(answer("error")).toBe(undefined);
    for (let i = 0; i < 18; i++) expect(answer("error")).toBe(undefined);
    expect(answer("ok")).toBe(undefined);
    for (let i = 0; i < 19; i++) expect(answer("error")).toBe(undefined);
    expect(answer("error", 1)).toBe(undefined);
    for (let i = 2; i < 20; i++) expect(answer("error", i)).toBe(undefined);
    expect(answer("error", 20)).toBe("progress_loop");
    expect(answer("error", 21)).toBe(undefined);
    // A tool outside the workspace supplies only its name and status.
    watch = createProgressWatch(0);
    for (let i = 0; i < 19; i++) expect(answer("error")).toBe(undefined);
    expect(answer("error")).toBe("progress_loop");
  });
});
