// Black-box tests of the worker-runtime port through its two entry points, on synthetic pipes only.

import { afterEach, beforeEach, describe, expect, it, jest } from "bun:test";
import { type RuntimeEvent, RuntimeFault } from "@acharapakha/factory-ports/worker-runtime";
import {
  type OpenRuntime,
  orderProblem,
  workerRuntimeCases,
  workerRuntimeConformance,
} from "@acharapakha/factory-ports/worker-runtime/conformance";
import { type Fault, type Framing, openStandIn, type StandInValues, type Trait } from "./fixtures/stand-in.ts";

const FRAMINGS: readonly Framing[] = ["lines", "length-prefixed"];

for (const framing of FRAMINGS) workerRuntimeConformance(`stand-in, ${framing}`, async () => openStandIn(framing));

describe("worker runtime", () => {
  // Why: a provider may refuse for a limit before it opens the session, and a process may be slow to start.
  workerRuntimeConformance("stand-in, early limit and slow start", async () =>
    openStandIn("lines", ["limits_before_start", "starts_slowly"]),
  );

  workerRuntimeConformance("stand-in, undifferentiated tool failures", async () =>
    openStandIn("lines", ["undifferentiated_tool_failures"]),
  );

  it("rejects a denied call reported as successful when denial and failure are indistinguishable", async () => {
    const found = workerRuntimeCases(async () =>
      openStandIn("lines", ["undifferentiated_tool_failures", "reports_denied_tool_ok"]),
    ).find((candidate) => candidate.name === "denied and failed tool calls keep their status");
    if (!found) expect.unreachable();
    await expect(found.run()).rejects.toThrow("error for the denied call");
  });

  // Why: Unsupported resume must be distinguishable from losing a saved session.
  it("fresh-only conformance requires the unsupported resume reason", async () => {
    const cases = (reason: string) =>
      workerRuntimeCases<StandInValues>(async () => {
        const fixture = openStandIn("lines");
        return {
          ...fixture,
          resumes: false,
          runtime: {
            ...fixture.runtime,
            capabilities: () => ({ ...fixture.runtime.capabilities(), resume: false }),
            resume: async () => {
              throw new RuntimeFault("fatal", reason);
            },
          },
        };
      });
    const accepted = cases("resume_unsupported");
    for (const name of ["without resume support", "start and resume launch nothing"]) {
      const found = accepted.find((candidate) => candidate.name.includes(name));
      if (!found) expect.unreachable();
      await found.run();
    }
    const refused = cases("session_unknown").find((candidate) => candidate.name.includes("without resume support"));
    if (!refused) expect.unreachable();
    await expect(refused.run()).rejects.toThrow();
  });

  describe("the suite catches a runtime that lacks a check", () => {
    beforeEach(() => jest.useFakeTimers());
    afterEach(() => jest.useRealTimers());

    const open =
      (framing: Framing, ...faults: (Fault | Trait)[]): OpenRuntime<StandInValues> =>
      async () =>
        openStandIn(framing, faults);

    // Why: a case that no faulty runtime fails proves nothing; each missing check must fail the case that guards it.
    const guards: readonly (readonly [Fault, string])[] = [
      ["accepts_second_result", "a second result"],
      ["accepts_any_native_id", "another native session ID"],
      ["accepts_unpaired_tool", "a tool result without its request"],
      ["skips_unknown_frames", "an unknown frame"],
      ["completes_on_early_end", "the stream ending before a result"],
      ["decodes_each_chunk_alone", "split at every byte boundary"],
      ["obeys_text", "looks like a result"],
      ["reuses_handle", "a second turn"],
      ["repeat_interrupt_throws", "interrupting a running turn"],
      ["repeat_close_throws", "interrupting a running turn"],
      ["ignores_interrupt", "interrupting a running turn"],
      ["ignores_interrupt", "cancelling during launch"],
      ["launches_early", "start and resume launch nothing"],
      ["silent_second_turn", "a second turn"],
      ["relaunches_on_reuse", "a second turn"],
      ["leaks_refusal_detail", "a second turn"],
      ["leaks_refusal_detail", "a turn after close"],
      ["turns_after_close", "a turn after close"],
      ["leaks_launch_error", "cancelling during launch"],
      ["throws_mid_stream", "interrupting a running turn"],
      ["reports_every_tool_ok", "denied and failed tool calls"],
      ["replaces_bad_bytes", "not UTF-8"],
      ["ignores_exit_status", "exits with a failure"],
      ["keeps_running_after_break", "breaking out"],
    ];
    // Why: The guard must detect the faulty runtime at the relevant lifecycle step.
    for (const [fault, caseName] of guards)
      it(`${fault} fails the case on ${caseName}`, async () => {
        const found = workerRuntimeCases(open("lines", fault), 2_000).find((candidate) =>
          candidate.name.includes(caseName),
        );
        if (!found) expect.unreachable(`no case is named after ${caseName}`);
        const refused = expect(found.run()).rejects.toThrow();
        await jest.runAllTimersAsync();
        await refused;
      });

    // Why: an interrupt sent before the process is up tests the wrong state, so a case must wait for that state.
    const slow: readonly (readonly [Fault, string])[] = [
      ["ignores_interrupt_while_streaming", "interrupting a running turn"],
      ["ignores_cancel_during_launch", "cancelling during launch"],
    ];
    // Why: Cancellation must remain effective during a delayed launch.
    for (const [fault, caseName] of slow)
      it(`${fault}, starting slowly, fails the case on ${caseName}`, async () => {
        const cases = workerRuntimeCases(open("lines", "starts_slowly", fault), 2_000);
        const found = cases.find((candidate) => candidate.name.includes(caseName));
        if (!found) expect.unreachable(`no case is named after ${caseName}`);
        const refused = expect(found.run()).rejects.toThrow();
        await jest.runAllTimersAsync();
        await refused;
      });
  });

  describe("orderProblem", () => {
    const started: RuntimeEvent<StandInValues> = { type: "session.started", nativeSessionId: "n", cliVersion: "1" };
    const done: RuntimeEvent<StandInValues> = { type: "turn.completed", stopReason: "end" };
    const call: RuntimeEvent<StandInValues> = { type: "tool.requested", tool: "read", callId: "c" };
    const result: RuntimeEvent<StandInValues> = { type: "tool.completed", tool: "read", callId: "c", status: "ok" };

    const withContent = { type: "working", text: "words" } as const;
    // Why: the host relies on these rules to accept an event stream; each broken stream must name its problem.
    const bad: readonly (readonly [string, readonly RuntimeEvent<StandInValues>[]])[] = [
      ["no event", []],
      ["work with content", [started, withContent, done]],
      ["a missing start", [{ type: "assistant.text", text: "x" }, done]],
      ["a second start", [started, started, done]],
      ["no terminal event", [started]],
      ["an event after the terminal one", [started, done, { type: "assistant.text", text: "x" }]],
      ["two terminal events", [started, done, done]],
      ["a result without a request", [started, result, done]],
      ["a repeated call ID", [started, call, result, call, done]],
      ["a completion with a call still open", [started, call, done]],
      ["a negative count", [started, { type: "usage", inputTokens: -1, quality: "exact" }, done]],
      ["a fractional count", [started, { type: "usage", outputTokens: 1.5, quality: "exact" }, done]],
      ["a negative cache write count", [started, { type: "usage", cacheWriteTokens: -1, quality: "exact" }, done]],
      ["an unknown usage quality", [started, { type: "usage", inputTokens: 1, quality: "guessed" as "exact" }, done]],
      [
        "a limit with prose for a detail",
        [started, { type: "turn.limit", kind: "rate", resetsAt: null, detail: "Too many" }],
      ],
      [
        "a limit with a reset that is no instant",
        [started, { type: "turn.limit", kind: "rate", resetsAt: "soon", detail: "cap" }],
      ],
      ["an error with prose for a detail", [started, { type: "error", errorClass: "fatal", detail: "boom: /home/x" }]],
    ];
    // Why: An invalid event sequence cannot become a successful turn.
    for (const [name, events] of bad)
      it(`rejects ${name}`, () => {
        expect(orderProblem(events)).not.toBe(undefined);
      });

    // Why: A provider may exhaust its limit before it opens a session.
    it("accepts a limit refused before the session opens", () => {
      expect(orderProblem([{ type: "turn.limit", kind: "rate", resetsAt: null, detail: "cap" }])).toBe(undefined);
    });

    // Why: Valid terminal sequences must work even when no session was opened.
    it("accepts a whole turn, a refusal before the first frame, and an exact reset", () => {
      expect(
        orderProblem([
          started,
          { type: "working" },
          call,
          result,
          { type: "usage", inputTokens: 0, quality: "exact" },
          { type: "usage", inputTokens: 5, quality: "upper_bound" },
          done,
        ]),
      ).toBe(undefined);
      expect(orderProblem([{ type: "error", errorClass: "auth", detail: "login_missing" }])).toBe(undefined);
      expect(
        orderProblem([
          started,
          { type: "turn.limit", kind: "quota", resetsAt: "2026-01-01T00:00:00.000Z", detail: "cap" },
        ]),
      ).toBe(undefined);
    });
  });

  describe("RuntimeFault", () => {
    // Why: a fault is thrown across the host boundary; its message must be only a fixed code, never provider output.
    it("carries a class and a fixed reason code, and refuses prose", () => {
      const fault = new RuntimeFault("auth", "login_missing");
      if (fault.message !== "login_missing") expect.unreachable();
      if (fault.errorClass !== "auth") expect.unreachable();
      expect(() => new RuntimeFault("fatal", "token sk-123 rejected")).toThrow(RangeError);
    });
  });
});
