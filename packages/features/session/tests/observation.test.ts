import { describe, expect, it } from "bun:test";
import { turnObservation } from "../src/activities/host/index.ts";

const started = { type: "session.started", nativeSessionId: "private meeting", cliVersion: "draft" } as const;
const finished = { type: "turn.completed", stopReason: "end" } as const;
const read = "mcp__sandbox__read_file";
const pipeline = "mcp__factory__pipeline_read";
const request = (callId: string, tool = read) => ({ type: "tool.requested", callId, tool }) as const;
const answer = (callId: string, tool = read) => ({ type: "tool.completed", callId, tool, status: "ok" }) as const;

describe("observation", () => {
  // Why: the runtime can report a foreign tool before refusing it. Even an ordinary word can be private.
  it("only exact, enabled tools have names and no provider text reaches the rows", () => {
    const foreign = ["customer", "mcp__factory__customer", "mcp__factory__read_file", `customer_${read}`];
    const { observe } = turnObservation([read, ...foreign], 1000, 0);
    expect(observe(started, 0)).toStrictEqual({
      rows: [{ sequence: 1, elapsedMs: 0, phase: "turn", status: "working", tool: null, call: null, callCount: 0 }],
    });
    expect(observe({ type: "assistant.text", text: "private notes" }, 1)).toStrictEqual({ rows: [] });
    for (const [i, tool] of [...foreign, pipeline].entries()) {
      const call = i + 1;
      const id = `private invoice ${call}`;
      const common = { phase: "tool", tool: null, call, callCount: call };
      expect<unknown>(observe(request(id, tool), call)).toStrictEqual({
        rows: [{ ...common, sequence: 2 * call, elapsedMs: call, status: "working" }],
      });
      expect<unknown>(observe({ ...answer(id, tool), status: "denied" }, call)).toStrictEqual({
        rows: [{ ...common, sequence: 2 * call + 1, elapsedMs: call, status: "denied" }],
      });
    }
    expect(observe({ type: "error", errorClass: "fatal", detail: "private reason" }, 6)).toStrictEqual({
      rows: [{ sequence: 12, elapsedMs: 6, phase: "turn", status: "error", tool: null, call: null, callCount: 5 }],
      timing: { startMs: 1000, endMs: 1006, toolMs: 0, callCount: 5, incomplete: false },
    });
  });

  // Why: two calls to the same tool can finish in reverse order. Their shared time counts once.
  it("calls keep their numbers and timing excludes startup, gaps and cleanup", () => {
    const { observe, interrupt } = turnObservation([read, pipeline], 1000, 100);
    observe(started, 110);
    const rows = [
      observe(request("first"), 120),
      observe(request("second"), 122.8),
      observe({ ...answer("second"), status: "error" }, 126),
      observe(answer("first"), 130),
      observe(request("last", pipeline), 150),
      observe(answer("last", pipeline), 154),
    ].flatMap((update) => update.rows);
    expect(
      rows.map(({ elapsedMs, tool, status, call, callCount }) => [elapsedMs, tool, status, call, callCount]),
    ).toStrictEqual([
      [20, "read_file", "working", 1, 1],
      [22, "read_file", "working", 2, 2],
      [26, "read_file", "error", 2, 2],
      [30, "read_file", "finished", 1, 2],
      [50, "pipeline_read", "working", 3, 3],
      [54, "pipeline_read", "finished", 3, 3],
    ]);
    expect(observe(finished, 160)).toStrictEqual({
      rows: [{ sequence: 8, elapsedMs: 60, phase: "turn", status: "finished", tool: null, call: null, callCount: 3 }],
      timing: { startMs: 1010, endMs: 1060, toolMs: 14, callCount: 3, incomplete: false },
    });
    expect(interrupt(200)).toStrictEqual({ rows: [] });
  });

  // Why: cancellation can end the iterator without an answer or even a terminal event.
  it("interrupt closes every open call and finishes the turn once", () => {
    const { observe, interrupt } = turnObservation([read], 1000, 0);
    observe(started, 0);
    observe(request("a"), 2);
    observe(request("b", pipeline), 4);
    const common = { elapsedMs: 9, status: "interrupted", callCount: 2 };
    expect<unknown>(interrupt(9)).toStrictEqual({
      rows: [
        { ...common, sequence: 4, phase: "tool", tool: "read_file", call: 1 },
        { ...common, sequence: 5, phase: "tool", tool: null, call: 2 },
        { ...common, sequence: 6, phase: "turn", tool: null, call: null },
      ],
      timing: { startMs: 1000, endMs: 1009, toolMs: 7, callCount: 2, incomplete: true },
    });
    expect(observe(answer("a"), 11)).toStrictEqual({ rows: [] });
    expect(interrupt(12)).toStrictEqual({ rows: [] });
  });

  // Why: two different tools can both be displayed as unknown. Compare their original names.
  it("only the matching answer closes a call and a conflict leaves timing incomplete", () => {
    const { observe } = turnObservation([], 1000, 0);
    observe(started, 0);
    observe(request("a"), 1);
    expect(observe(answer("b"), 2)).toStrictEqual({ rows: [] });
    expect(observe(answer("a", pipeline), 3)).toStrictEqual({ rows: [] });
    if (observe(answer("a"), 6).rows[0]?.call !== 1) expect.unreachable();
    expect(observe(finished, 8).timing).toStrictEqual({
      startMs: 1000,
      endMs: 1008,
      toolMs: 5,
      callCount: 1,
      incomplete: true,
    });
  });

  // Why: a normal end still leaves a gap when a tool never answered.
  it("a terminal event closes an unanswered call and marks the measurement incomplete", () => {
    const { observe } = turnObservation([read], 1000, 0);
    observe(started, 0);
    observe(request("a"), 1);
    const end = observe(finished, 8);
    expect(end.rows.map(({ status, call }) => [status, call])).toStrictEqual([
      ["interrupted", 1],
      ["finished", null],
    ]);
    expect(end.timing).toStrictEqual({ startMs: 1000, endMs: 1008, toolMs: 7, callCount: 1, incomplete: true });
  });

  // Why: a provider can refuse before the session opens. Startup is never model time.
  it("a limit alone ends the turn with no measured session", () => {
    const { observe } = turnObservation([], 1000, 30);
    expect(observe({ type: "turn.limit", kind: "quota", resetsAt: null, detail: "private" }, 70)).toStrictEqual({
      rows: [{ sequence: 1, elapsedMs: 40, phase: "turn", status: "limit", tool: null, call: null, callCount: 0 }],
      timing: { startMs: 1040, endMs: 1040, toolMs: 0, callCount: 0, incomplete: true },
    });
  });

  // Why: a bad clock reading must not produce negative time or a complete sample.
  it("invalid readings leave the last good elapsed time in place", () => {
    const { observe } = turnObservation([read], 1000, 0);
    observe(started, 1);
    observe(request("a"), 5);
    if (observe(answer("a"), 4).rows[0]?.elapsedMs !== 5) expect.unreachable();
    expect(observe(finished, Number.NaN).timing).toStrictEqual({
      startMs: 1001,
      endMs: 1005,
      toolMs: 0,
      callCount: 1,
      incomplete: true,
    });
  });
});
