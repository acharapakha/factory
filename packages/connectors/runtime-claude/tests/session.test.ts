// Sessions through the port, on a stand-in for the program that plays cleaned recordings of the real one.

import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, jest, mock, spyOn } from "bun:test";
import { chmodSync, existsSync, mkdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import type { ClaudeRuntime, ClaudeValues } from "@acharapakha/factory-connectors/runtime-claude";
import { checkRules, type QuotaObservation, validateQuotaObservation } from "@acharapakha/factory-contracts";
import {
  type InterruptReason,
  type RuntimeEvent,
  RuntimeFault,
  type SessionHandle,
  type SessionSpec,
  type TurnInput,
} from "@acharapakha/factory-ports/worker-runtime";
import { DECEPTIVE_TEXT, workerRuntimeConformance } from "@acharapakha/factory-ports/worker-runtime/conformance";
import { alive, type Control, type Installed, input, install, TOKEN, TOOLS } from "./fake.ts";

import { verifyStreamQuota } from "./stream-quota.ts";

type Events = RuntimeEvent<ClaudeValues>[];
const refusal = (reason: string) => ({ name: RuntimeFault.name, reason });

// Why: the port's own rules for every connector, over the in-memory program and its streams.
const shared = install();
const reference = startedRef(shared);

/** The reference of a session that ran one turn. */
async function startedRef(installed: Installed) {
  const [started] = await read(await installed.runtime.start(installed.spec));
  if (!(started?.type === "session.started")) expect.unreachable();
  return installed.runtime.sessionRef(started.nativeSessionId);
}

let fake: Installed;

async function read(handle: SessionHandle<ClaudeValues>, given: TurnInput<ClaudeValues> = input): Promise<Events> {
  const events: Events = [];
  for await (const event of handle.turn(given)) events.push(event);
  return events;
}

async function play(control: Partial<Control>, spec: SessionSpec<ClaudeValues> = fake.spec): Promise<Events> {
  fake.set(control);
  return read(await fake.runtime.start(spec));
}

const nothing = {
  type: "usage",
  inputTokens: 0,
  cachedTokens: 0,
  cacheWriteTokens: 0,
  outputTokens: 0,
  quality: "exact",
};
const lastLaunch = () => fake.launches().at(-1) ?? expect.unreachable("nothing was launched");

describe("session", () => {
  afterEach(() => {
    mock.restore();
    jest.useRealTimers();
  });

  afterAll(() => shared.dispose());

  workerRuntimeConformance("claude", async () => {
    const ref = await reference;
    shared.set({ scenario: "completed", text: DECEPTIVE_TEXT });
    const count = () => shared.launches().length;
    const opened = count();
    let entered = shared.nextLaunch();
    return {
      runtime: shared.runtime,
      spec: shared.spec,
      ref,
      input,
      play: (scenario) => {
        entered = shared.nextLaunch();
        shared.set({ scenario });
      },
      launches: () => count() - opened,
      running: () => shared.launches().filter((launch) => alive(launch.pid)).length,
      launchEntered: () => entered,
      dispose: async () => {},
    };
  });

  beforeAll(async () => {
    fake = install();
  });

  afterAll(() => fake.dispose());

  afterEach(() => {
    // Why: nothing of a run may stay behind, however it ended.
    expect(existsSync(fake.spec.runDir), "the run folder is still there").toBe(false);
    expect(fake.launches().filter((launch) => alive(launch.pid))).toStrictEqual([]);
    expect(fake.children().filter(alive)).toStrictEqual([]);
  });

  describe("recordings of the real program", () => {
    // Why: real recordings include partial stream quota events; both start and resume must fold them into distinct,
    // contract-valid observations while preserving tool calls and usage.
    it("a new session and its resume each call a tool and complete", async () => {
      const first = verifyStreamQuota(await play({ scenario: "start" }), fake.output());
      expect(first.map((event) => event.type)).toStrictEqual([
        "session.started",
        "tool.requested",
        "tool.completed",
        "assistant.text",
        "usage",
        "rate_limit_observed",
        "turn.completed",
      ]);
      // Cached input counts as input, and is also named apart.
      expect(first[4]).toStrictEqual({
        type: "usage",
        inputTokens: 6742,
        outputTokens: 39,
        cachedTokens: 4346,
        cacheWriteTokens: 2392,
        quality: "exact",
      });
      const firstQuota = first[5];
      if (!(firstQuota?.type === "rate_limit_observed")) expect.unreachable();
      if (!validateQuotaObservation(firstQuota.observation)) expect.unreachable();
      expect(checkRules(firstQuota.observation)).toStrictEqual([]);
      if (firstQuota.observation.variant !== "observed") expect.unreachable();
      if (firstQuota.observation.provider !== "claude") expect.unreachable();
      if (firstQuota.observation.providerAccountRef !== "host-login") expect.unreachable();
      if (firstQuota.observation.origin !== "stream") expect.unreachable();
      if (firstQuota.observation.measurementQuality !== "reported") expect.unreachable();
      expect(firstQuota.observation.windows).toStrictEqual([
        { kind: "seven_day", unit: "unknown", limitReached: false },
      ]);
      const started = first[0];
      if (!(started?.type === "session.started")) expect.unreachable();
      if (started.cliVersion !== "2.1.356") expect.unreachable();

      fake.set({ scenario: "resume" });
      const ref = fake.runtime.sessionRef(started.nativeSessionId);
      // A new attempt has another folder; the session is the same.
      const spec = { ...fake.spec, runDir: `${fake.spec.runDir}-second` };
      const second = await read(await fake.runtime.resume(ref, spec));
      expect(second[0]).toStrictEqual(started);
      expect(second.slice(1, 4)).toStrictEqual(Array(3).fill({ type: "working" }));
      if (second.at(-1)?.type !== "turn.completed") expect.unreachable();
      const secondQuota = second.find((event) => event.type === "rate_limit_observed");
      if (!(secondQuota?.type === "rate_limit_observed")) expect.unreachable();
      if (!validateQuotaObservation(secondQuota.observation)) expect.unreachable();
      expect(checkRules(secondQuota.observation)).toStrictEqual([]);
      if (secondQuota.observation.variant !== "observed") expect.unreachable();
      expect(secondQuota.observation.evidenceRef).not.toBe(firstQuota.observation.evidenceRef);
      const { args } = lastLaunch();
      expect(args[args.indexOf("--resume") + 1]).toBe(started.nativeSessionId);
      expect(args.includes("--session-id")).toBe(false);
    });

    // Why: the owner reads sums of these numbers. The recordings are of one session, whose calls used known numbers of
    // tokens, and of its resume. Only the kind of key was changed in them. `usage.test.ts` also checks usage with synthetic events.
    it("a turn's tokens are the sum of its own calls, also after a resume", async () => {
      const first = await play({ scenario: "counted" });
      const [started] = first;
      if (!(started?.type === "session.started")) expect.unreachable();
      fake.set({ scenario: "counted-resume" });
      const spec = { ...fake.spec, runDir: `${fake.spec.runDir}-second` };
      const second = await read(await fake.runtime.resume(fake.runtime.sessionRef(started.nativeSessionId), spec));
      const usage = [...first, ...second].filter((event) => event.type === "usage");
      expect(usage).toStrictEqual([
        { type: "usage", inputTokens: 18, outputTokens: 12, cachedTokens: 9, cacheWriteTokens: 6, quality: "exact" },
        { type: "usage", inputTokens: 72, outputTokens: 48, cachedTokens: 36, cacheWriteTokens: 24, quality: "exact" },
      ]);
    });

    // Why: the program prints these lines in the middle of good work, and a line taken for unknown ends the ticket.
    for (const [scenario, reports] of [
      // One call of 35 seconds. The line about it names the call as its parent, which is no subagent.
      ["long-call", 0],
      ["compaction", 3],
      // The shortening failed, but there was room left.
      ["compaction-failed", 2],
    ] as const)
      it(`${scenario}: only compaction signals model activity`, async () => {
        const events = await play({ scenario });
        expect<unknown>(events.map((event) => event.type)).toStrictEqual([
          "session.started",
          "tool.requested",
          "tool.completed",
          ...Array<string>(reports).fill("working"),
          ...(reports ? ["tool.requested", "tool.completed"] : []),
          "assistant.text",
          "usage",
          "turn.completed",
        ]);
      });

    // Why: each of these ends in a way that could be taken for success or for another cause.
    const endings: readonly (readonly [scenario: string, last: object])[] = [
      // Recorded with an interrupt: a failed result, then exit code 0.
      ["stop", { type: "error", errorClass: "transient", detail: "turn_failed" }],
      ["wrong-token", { type: "error", errorClass: "transient", detail: "tool_server_unavailable" }],
      ["logged-out", { type: "error", errorClass: "auth", detail: "login_missing" }],
      ["limit", { type: "turn.limit", kind: "rate", resetsAt: null, detail: "provider_limit" }],
    ];
    for (const [scenario, last] of endings)
      it(`${scenario} ends with its own cause`, async () => {
        const events = await play({ scenario });
        expect<unknown>(events.at(-1)).toStrictEqual(last);
        // The provider refused these two before the model did anything. After a stop zeros are no measurement.
        expect<unknown>(events.filter((event) => event.type === "usage")).toStrictEqual(
          ["logged-out", "limit"].includes(scenario) ? [nothing] : [],
        );
      });

    // Why: a spending limit takes zeros as a full report. An answer that broke off also leaves zeros behind.
    const refused = (...content: object[]) => ({
      type: "assistant",
      parent_tool_use_id: null,
      session_id: "{{session}}",
      error: "rate_limit",
      message: { role: "assistant", content },
    });
    const words = { type: "text", text: "said" };
    for (const [name, frames, result] of [
      ["the refusal comes with thinking", [refused({ type: "thinking" }, words)], { api_error_status: 429 }],
      ["the provider refused twice", [refused(words), refused(words)], { api_error_status: 429 }],
      ["the model was thinking", [{ type: "system", subtype: "thinking_tokens" }], { api_error_status: 429 }],
      ["the program had tried before", [{ type: "system", subtype: "api_retry" }], { api_error_status: 429 }],
      ["the provider failed", [], { api_error_status: 503 }],
      ["nothing names a cause", [], {}],
    ] as const)
      it(`zeros are no report when ${name}`, async () => {
        const usage = {
          input_tokens: 0,
          cache_creation_input_tokens: 0,
          cache_read_input_tokens: 0,
          output_tokens: 0,
        };
        const events = await play({
          scenario: "result_override",
          frames,
          result: { is_error: true, usage, ...result },
        });
        const ends = "api_error_status" in result && result.api_error_status === 429 ? "turn.limit" : "error";
        expect<unknown>(events.map((event) => event.type)).toStrictEqual([
          "session.started",
          ...(name.includes("thinking") ? ["working"] : []),
          ends,
        ]);
      });

    it("a call to one of the program's own tools is recorded as denied", async () => {
      const events = await play({ scenario: "refused-tool" });
      if (!events.some((event) => event.type === "tool.completed" && event.status === "denied")) expect.unreachable();
    });
  });

  describe("a session that isn't the closed one asked for is stopped", () => {
    const cases: readonly (readonly [name: string, init: object, detail: string])[] = [
      ["a tool more", { tools: [...TOOLS, "Read"] }, "tool_list_mismatch"],
      // Exit code 0 follows here too: without the factory's tools it proves nothing.
      ["a tool less", { tools: [TOOLS[0]] }, "tool_list_mismatch"],
      ["another tool server", { mcp_servers: ["factory", "sandbox", "x"].map(connected) }, "tool_server_mismatch"],
      ["a skill", { skills: ["x"] }, "commands_or_skills_loaded"],
      ["another permission mode", { permissionMode: "acceptEdits" }, "permission_mode_mismatch"],
      ["an API key", { apiKeySource: "ANTHROPIC_API_KEY" }, "account_kind_unsupported"],
      ["another version", { claude_code_version: "9.9.9" }, "program_version_mismatch"],
    ];
    function connected(name: string) {
      return { name, status: "connected" };
    }
    for (const [name, init, detail] of cases)
      it(`${name}: ${detail}`, async () => {
        const events = await play({ scenario: "override", init });
        expect(events.map((event) => (event.type === "error" ? event.detail : event.type))).toStrictEqual([detail]);
      });

    // Why: a reviewer has fewer tools than were configured. It must get exactly those, and never one that wasn't configured.
    it("a session with fewer tools must name exactly those", async () => {
      const tools = TOOLS.slice(0, 1);
      const last = async (init: object) => (await play({ scenario: "override", init }, { ...fake.spec, tools })).at(-1);
      if ((await last({ tools }))?.type !== "turn.completed") expect.unreachable();
      expect(await last({ tools: TOOLS })).toStrictEqual({
        type: "error",
        errorClass: "adapter_incompatible",
        detail: "tool_list_mismatch",
      });
    });

    it("a hook that ran", async () => {
      const events = await play({ scenario: "override", init: { subtype: "hook_started" } });
      expect(events).toStrictEqual([{ type: "error", errorClass: "adapter_incompatible", detail: "hook_ran" }]);
    });
  });

  describe("a result decides only what it says", () => {
    const cases: readonly (readonly [result: object, detail: string])[] = [
      [{ is_error: true, api_error_status: 401 }, "login_refused"],
      [{ is_error: true, api_error_status: 529 }, "provider_unavailable"],
      [{ is_error: true }, "turn_failed"],
      [{ is_error: true, stop_reason: "stop_sequence", terminal_reason: "blocking_limit" }, "conversation_too_long"],
      [{ subtype: "error_max_turns" }, "turn_failed"],
      [{ stop_reason: "max_tokens" }, "stop_reason_unsupported"],
      [{ terminal_reason: "aborted_streaming" }, "stop_reason_unsupported"],
    ];
    for (const [result, detail] of cases)
      it(`${JSON.stringify(result)}: ${detail}`, async () => {
        const last = (await play({ scenario: "result_override", result })).at(-1);
        if ((last?.type === "error" ? last.detail : last?.type) !== detail) expect.unreachable();
      });

    it("a failed result still reports measured input when it produced no output", async () => {
      const usage = { input_tokens: 4, cache_creation_input_tokens: 0, cache_read_input_tokens: 2, output_tokens: 0 };
      const events = await play({ scenario: "result_override", result: { is_error: true, usage } });
      expect(events.find((event) => event.type === "usage")).toStrictEqual({
        type: "usage",
        inputTokens: 6,
        cachedTokens: 2,
        cacheWriteTokens: 0,
        outputTokens: 0,
        quality: "exact",
      });
    });

    // Why: a count that is left out must not look like zero, or the sum looks whole and is too small.
    it("a failed result can report cache writes without a complete input total", async () => {
      const usage = { input_tokens: 0, cache_creation_input_tokens: 2, output_tokens: 0 };
      const events = await play({ scenario: "result_override", result: { is_error: true, usage } });
      expect(events.slice(-2)).toStrictEqual([
        { type: "usage", cacheWriteTokens: 2, outputTokens: 0, quality: "exact" },
        { type: "error", errorClass: "transient", detail: "turn_failed" },
      ]);
    });

    it("a missing count is missing in the usage as well", async () => {
      const counts = { input_tokens: 1, cache_creation_input_tokens: 2, cache_read_input_tokens: 3, output_tokens: 4 };
      for (const [name, left] of [
        ["cache_creation_input_tokens", { cachedTokens: 3, outputTokens: 4 }],
        ["cache_read_input_tokens", { cacheWriteTokens: 2, outputTokens: 4 }],
      ] as const) {
        const usage = { ...counts, [name]: undefined };
        const events = await play({ scenario: "result_override", result: { usage } });
        expect(events.find((event) => event.type === "usage")).toStrictEqual({
          type: "usage",
          ...left,
          quality: "exact",
        });
      }
    });

    // Why: each comes with a result that says success, so only the frame itself shows that something is wrong.
    for (const [scenario, detail] of [
      ["other_session", "session_mismatch"],
      ["strange_error", "unknown_frame_assistant"],
      ["long_frame", "frame_too_large"],
    ] as const)
      it(`${scenario} before a success: ${detail}`, async () => {
        const last = (await play({ scenario })).at(-1);
        if ((last?.type === "error" ? last.detail : last?.type) !== detail) expect.unreachable();
      });

    const compacting = { type: "system", subtype: "status", status: "compacting", session_id: "{{session}}" };
    // Why: without its name nobody could tell which line ended the ticket. The name reaches stored text, so nothing else
    // of the line may.
    for (const [frame, detail] of [
      [{ type: "someone_private", text: "private" }, "unknown_frame"],
      [{ type: "system", subtype: "someone_private" }, "unknown_frame_system"],
      [{ type: "system", subtype: "task_started", description: "private" }, "unknown_frame_system_task_started"],
      [{ type: "a private text", subtype: "mystery" }, "unknown_frame"],
      [{ text: "private" }, "unknown_frame"],
      // Of the lines that are skipped, only what was seen. A changed permission mode must never pass.
      [{ ...compacting, permissionMode: "acceptEdits" }, "unknown_frame_system_status"],
      [{ ...compacting, status: "mystery" }, "unknown_frame_system_status"],
      [{ ...compacting, status: null }, "unknown_frame_system_status"],
      [{ ...compacting, session_id: undefined }, "unknown_frame_system_status"],
      [{ type: "system", subtype: "compact_boundary" }, "unknown_frame_system_compact_boundary"],
      [{ type: "tool_progress" }, "unknown_frame_tool_progress"],
    ] as const)
      it(`an unknown line is named by its type alone: ${detail}`, async () => {
        fake.set({ scenario: "unknown_frame", frame });
        const handle = await fake.runtime.start(fake.spec);
        const last = (await read(handle)).at(-1);
        expect(last).toStrictEqual({ type: "error", errorClass: "adapter_incompatible", detail });
        // Else the host would give the files to another agent.
        expect(handle.unread?.()).toBe(true);
      });

    // The program may still report on its own work after the result. That must not turn a finished turn into a mismatch.
    it("a progress line after the result changes nothing", async () => {
      const late = { type: "system", subtype: "thinking_tokens", session_id: "{{session}}" };
      const events = await play({ scenario: "result_override", frames: [], result: {}, afterResult: [late], exit: 0 });
      if (events.at(-1)?.type !== "turn.completed") expect.unreachable();
      if (events.some((event) => event.type === "working")) expect.unreachable();
    });

    it("a completion with a call still open fails", async () => {
      const last = (await play({ scenario: "open_call" })).at(-1);
      if ((last?.type === "error" ? last.detail : undefined) !== "call_left_open") expect.unreachable();
    });
  });

  describe("quota observations", () => {
    beforeEach(() => {
      jest.useFakeTimers({ now: new Date("2099-12-31T18:00:00Z") });
    });

    const rateLimit = (rate_limit_info: object) => ({
      type: "rate_limit_event",
      session_id: "{{session}}",
      rate_limit_info,
    });

    const quotaTurn = (frames: readonly object[], result: object = {}, exit = 0): Partial<Control> => ({
      scenario: "result_override",
      frames,
      result,
      afterResult: [],
      exit,
    });

    function observedQuota(events: Events): Extract<QuotaObservation, { variant: "observed" }> {
      const found = events.filter((event) => event.type === "rate_limit_observed");
      if (found.length !== 1) expect.unreachable();
      const observation = found[0]?.observation;
      if (!validateQuotaObservation(observation)) expect.unreachable();
      expect(checkRules(observation)).toStrictEqual([]);
      if (observation.variant !== "observed") expect.unreachable();
      return observation;
    }

    it("ignores unsupported quota before and after the result, with one fixed diagnostic", async () => {
      const warn = spyOn(console, "warn").mockImplementation(() => {});
      const events = await play({
        ...quotaTurn([
          { type: "rate_limit_event" },
          { ...rateLimit({ status: "allowed" }), session_id: "another-session" },
          { ...rateLimit({ status: "mystery" }), subtype: "private_identifier" },
          rateLimit({ status: "allowed", rateLimitType: "private_identifier" }),
        ]),
        afterResult: [rateLimit({ status: "allowed", rateLimitType: "seven_day" }), rateLimit({ status: "mystery" })],
      });
      if (events.at(-1)?.type !== "turn.completed") expect.unreachable();
      expect(observedQuota(events).windows).toStrictEqual([
        { kind: "seven_day", unit: "unknown", limitReached: false },
      ]);
      expect(warn.mock.calls.map((call) => call)).toStrictEqual([["claude_quota_ignored"]]);
    });

    for (const result of [
      { subtype: "error_max_turns" },
      { api_error_status: 400, api_error_type: "rate_limit_error" },
      { api_error_status: 400, api_error_type: "billing_error" },
    ])
      it(`a rejection preserves the unrelated failure ${result.subtype ?? `${result.api_error_type}_${result.api_error_status}`}`, async () => {
        const events = await play(
          quotaTurn(
            [rateLimit({ status: "rejected", rateLimitType: "five_hour" })],
            {
              ...result,
              is_error: true,
            },
            1,
          ),
        );
        expect(events.at(-1)).toStrictEqual({ type: "error", errorClass: "transient", detail: "turn_failed" });
      });

    it("treats mid-turn spending limit refusals as quota limits", async () => {
      const overageEvent = await play(
        quotaTurn(
          [
            rateLimit({
              status: "rejected",
              overageStatus: "rejected",
              overageDisabledReason: "org_level_disabled",
              overageResetsAt: "2100-01-03T00:00:00Z",
            }),
          ],
          { is_error: true, api_error_status: 429 },
          1,
        ),
      );
      expect(overageEvent.at(-1)).toStrictEqual({
        type: "turn.limit",
        kind: "quota",
        resetsAt: null,
        detail: "provider_limit",
      });

      const billingRefusal = await play(
        quotaTurn([], { is_error: true, api_error_status: 402, api_error_type: "billing_error" }, 1),
      );
      expect(billingRefusal.at(-1)).toStrictEqual({
        type: "turn.limit",
        kind: "quota",
        resetsAt: null,
        detail: "provider_limit",
      });
    });

    it("a past reset is absent from both the window and the terminal limit", async () => {
      const events = await play(
        quotaTurn(
          [rateLimit({ status: "rejected", rateLimitType: "five_hour", resetsAt: "2000-01-01T00:00:00Z" })],
          { is_error: true, api_error_status: 429 },
          1,
        ),
      );
      expect(observedQuota(events).windows).toStrictEqual([{ kind: "five_hour", unit: "unknown", limitReached: true }]);
      expect(events.at(-1)).toStrictEqual({
        type: "turn.limit",
        kind: "quota",
        resetsAt: null,
        detail: "provider_limit",
      });
    });

    for (const window of ["seven_day", undefined])
      it(`a reset beyond eight days is unknown for ${window ?? "an unnamed rejection"}`, async () => {
        const lastKnown = Date.now() + 8 * 24 * 60 * 60 * 1000;
        for (const resetsAt of [lastKnown, lastKnown + 1]) {
          const events = await play(
            quotaTurn(
              [rateLimit({ status: "rejected", rateLimitType: window, resetsAt })],
              { is_error: true, api_error_status: 429 },
              1,
            ),
          );
          const known = resetsAt === lastKnown ? new Date(resetsAt).toISOString() : null;
          if (window) expect(observedQuota(events).windows[0]?.resetsAt).toBe(known ?? undefined);
          expect(events.at(-1)).toStrictEqual({
            type: "turn.limit",
            kind: window ? "quota" : "rate",
            resetsAt: known,
            detail: "provider_limit",
          });
        }
      });

    it("a new named reset drops old utilization and agrees across seconds, milliseconds and ISO", async () => {
      const events = await play(
        quotaTurn([
          rateLimit({ status: "allowed", rateLimitType: "five_hour", utilization: 0, resetsAt: 4_102_430_400 }),
          rateLimit({
            status: "allowed",
            rateLimitType: "five_hour",
            resetsAt: 4_102_434_000_000,
            resets_at: "2099-12-31T21:00:00Z",
          }),
          rateLimit({
            status: "allowed",
            rateLimitType: "seven_day",
            resetsAt: 4_102_430_400,
            resets_at: "2099-12-31T20:00:00Z",
          }),
        ]),
      );
      expect(observedQuota(events).windows).toStrictEqual([
        { kind: "five_hour", unit: "unknown", resetsAt: "2099-12-31T21:00:00.000Z", limitReached: false },
        { kind: "seven_day", unit: "unknown", resetsAt: "2099-12-31T20:00:00.000Z", limitReached: false },
      ]);
    });

    it("an unnamed rejection cannot borrow an unnamed warning's reset", async () => {
      const events = await play(
        quotaTurn(
          [rateLimit({ status: "allowed_warning", resetsAt: 4_102_430_400 }), rateLimit({ status: "rejected" })],
          { is_error: true, api_error_status: 429 },
          1,
        ),
      );
      expect(events.at(-1)).toStrictEqual({
        type: "turn.limit",
        kind: "rate",
        resetsAt: null,
        detail: "provider_limit",
      });
    });

    it("several unnamed rejections wait for the latest reported reset", async () => {
      const events = await play(
        quotaTurn(
          [
            rateLimit({ status: "rejected", resetsAt: 4_102_430_400 }),
            rateLimit({ status: "rejected", resetsAt: 4_102_426_800 }),
          ],
          { is_error: true, api_error_status: 429 },
          1,
        ),
      );
      expect(events.at(-1)).toStrictEqual({
        type: "turn.limit",
        kind: "rate",
        resetsAt: "2099-12-31T20:00:00.000Z",
        detail: "provider_limit",
      });
    });

    // Why: a warning informs scheduling of remaining allowance and reset time without interrupting an allowed turn.
    it("a warning records remaining percentage, UTC reset and configured account, and completes", async () => {
      const runtime = fake.open({ providerAccountRef: "claude-acct-1" });
      fake.set(
        quotaTurn([
          rateLimit({
            status: "allowed_warning",
            rateLimitType: "five_hour",
            utilization: 0.85,
            resetsAt: 4_102_430_400,
          }),
        ]),
      );
      const events = await read(await runtime.start(fake.spec));
      expect(events.at(-1)).toStrictEqual({ type: "turn.completed", stopReason: "end" });
      const quota = observedQuota(events);
      if (quota.providerAccountRef !== "claude-acct-1") expect.unreachable();
      expect(quota.windows).toStrictEqual([
        {
          kind: "five_hour",
          remaining: 15,
          unit: "percent",
          resetsAt: "2099-12-31T20:00:00.000Z",
          limitReached: false,
        },
      ]);
    });

    // Why: the host keeps only the turn's folded quota reading, and accounting rejects duplicate windows or
    // contradictory remaining counts.
    it("multiple quota events fold by window and leave unestablished or contradictory numbers unknown", async () => {
      const events = await play(
        quotaTurn([
          rateLimit({
            status: "allowed_warning",
            rateLimitType: "five_hour",
            utilization: 0.8,
            resetsAt: "2099-12-31T21:30:00+01:30",
          }),
          rateLimit({ status: "allowed", rate_limit_type: "seven_day", utilization: 0.25 }),
          rateLimit({ status: "allowed_warning", rateLimitType: "five_hour", utilization: 0.9 }),
          rateLimit({ status: "allowed_warning", rateLimitType: "seven_day_opus", utilization: 80 }),
          rateLimit({ status: "allowed", rateLimitType: "seven_day_sonnet", utilization: 1 }),
        ]),
      );
      if (events.at(-1)?.type !== "turn.completed") expect.unreachable();
      expect(observedQuota(events).windows).toStrictEqual([
        {
          kind: "five_hour",
          remaining: 10,
          unit: "percent",
          resetsAt: "2099-12-31T20:00:00.000Z",
          limitReached: false,
        },
        { kind: "seven_day", remaining: 75, unit: "percent", limitReached: false },
        { kind: "seven_day_opus", unit: "unknown", limitReached: false },
        { kind: "seven_day_sonnet", unit: "unknown", limitReached: false },
      ]);

      const exhausted = await play(
        quotaTurn(
          [
            rateLimit({
              status: "allowed_warning",
              rateLimitType: "five_hour",
              utilization: 0.8,
              resetsAt: 4_102_430_400,
            }),
            rateLimit({ status: "rejected", rateLimitType: "five_hour" }),
          ],
          { is_error: true, api_error_status: 429 },
          1,
        ),
      );
      expect(observedQuota(exhausted).windows).toStrictEqual([
        { kind: "five_hour", unit: "unknown", resetsAt: "2099-12-31T20:00:00.000Z", limitReached: true },
      ]);
    });

    // Why: a bad timestamp from the provider must neither fail the turn as an unknown frame nor put an invalid or
    // stale rolled-over date on the wire.
    it("malformed reset dates are omitted and clear an earlier reset on the same window", async () => {
      // Keep dates that Date.parse rolls into March inside the allowed wait, so the age check can't hide a bad parse.
      jest.setSystemTime(Date.parse("2100-02-28T00:00:00Z"));
      const events = await play(
        quotaTurn([
          rateLimit({ status: "allowed", rateLimitType: "five_hour", resetsAt: "2100-02-28T04:00:00Z" }),
          rateLimit({ status: "allowed_warning", rateLimitType: "five_hour", resetsAt: "2100-02-30T10:00:00Z" }),
          rateLimit({ status: "allowed", rateLimitType: "seven_day", resetsAt: "2100-02-29T10:00:00Z" }),
          rateLimit({ status: "allowed", rateLimitType: "seven_day_opus", resetsAt: "2100-03-01T16:00:00" }),
          rateLimit({ status: "allowed", rateLimitType: "seven_day_sonnet", resetsAt: "2100-03-01T16:00:00+25:00" }),
          rateLimit({ status: "allowed", rateLimitType: "overage", resetsAt: -60 }),
        ]),
      );
      if (events.at(-1)?.type !== "turn.completed") expect.unreachable();
      for (const window of observedQuota(events).windows) expect(window.resetsAt, window.kind).toBe(undefined);
    });

    // Why: a rejected subscription window or credit cap must end the turn as a quota limit with its parsed UTC reset,
    // whether or not the result frame also carries HTTP 429.
    it("a rejected quota or rate event supplies the limit kind and UTC reset on refusal", async () => {
      const with429 = await play(
        quotaTurn(
          [
            rateLimit({
              status: "rejected",
              rateLimitType: "five_hour",
              utilization: 1,
              resetsAt: 4_102_430_400,
            }),
          ],
          { is_error: true, api_error_status: 429 },
          1,
        ),
      );
      expect(observedQuota(with429).windows).toStrictEqual([
        {
          kind: "five_hour",
          remaining: 0,
          unit: "percent",
          resetsAt: "2099-12-31T20:00:00.000Z",
          limitReached: true,
        },
      ]);
      expect(with429.at(-1)).toStrictEqual({
        type: "turn.limit",
        kind: "quota",
        resetsAt: "2099-12-31T20:00:00.000Z",
        detail: "provider_limit",
      });

      const without429 = await play(
        quotaTurn(
          [rateLimit({ status: "rejected", rateLimitType: "seven_day", resetsAt: "2100-01-02T07:00:00-05:00" })],
          { is_error: true, api_error_type: "rate_limit_error" },
          1,
        ),
      );
      expect(without429.at(-1)).toStrictEqual({
        type: "turn.limit",
        kind: "quota",
        resetsAt: "2100-01-02T12:00:00.000Z",
        detail: "provider_limit",
      });

      const credits = await play(
        quotaTurn(
          [rateLimit({ status: "rejected", errorCode: "credits_required", resetsAt: "2099-12-31T20:00:00Z" })],
          { is_error: true, api_error_type: "rate_limit_error" },
          1,
        ),
      );
      expect(credits.some((event) => event.type === "rate_limit_observed")).toBe(false);
      expect(credits.at(-1)).toStrictEqual({
        type: "turn.limit",
        kind: "quota",
        resetsAt: "2099-12-31T20:00:00.000Z",
        detail: "provider_limit",
      });

      const unnamedRate = await play(
        quotaTurn(
          [rateLimit({ status: "rejected", resetsAt: 4_102_430_400 })],
          { is_error: true, api_error_status: 429 },
          1,
        ),
      );
      expect(unnamedRate.some((event) => event.type === "rate_limit_observed")).toBe(false);
      expect(unnamedRate.at(-1)).toStrictEqual({
        type: "turn.limit",
        kind: "rate",
        resetsAt: "2099-12-31T20:00:00.000Z",
        detail: "provider_limit",
      });
    });

    // Why: scheduling sleeps until resetsAt, so turn.limit must report only a reset that clears every active block and
    // must never borrow an unexhausted warning window's reset on a burst 429.
    it("limit resets use the latest known block, fall back to null on unknown resets, and ignore warnings", async () => {
      const bothKnown = await play(
        quotaTurn(
          [
            rateLimit({ status: "rejected", rateLimitType: "five_hour", resetsAt: 4_102_430_400 }),
            rateLimit({ status: "rejected", rateLimitType: "seven_day", resetsAt: "2100-01-02T12:00:00Z" }),
          ],
          { is_error: true, api_error_status: 429 },
          1,
        ),
      );
      expect(bothKnown.at(-1)).toStrictEqual({
        type: "turn.limit",
        kind: "quota",
        resetsAt: "2100-01-02T12:00:00.000Z",
        detail: "provider_limit",
      });

      const oneMalformed = await play(
        quotaTurn(
          [
            rateLimit({ status: "rejected", rateLimitType: "five_hour", resetsAt: 4_102_430_400 }),
            rateLimit({ status: "rejected", rateLimitType: "seven_day", resetsAt: "2099-12-31T24:00:00Z" }),
          ],
          { is_error: true, api_error_status: 429 },
          1,
        ),
      );
      expect(oneMalformed.at(-1)).toStrictEqual({
        type: "turn.limit",
        kind: "quota",
        resetsAt: null,
        detail: "provider_limit",
      });

      const warningThen429 = await play(
        quotaTurn(
          [
            rateLimit({
              status: "allowed_warning",
              rateLimitType: "five_hour",
              utilization: 0.8,
              resetsAt: 4_102_430_400,
            }),
          ],
          { is_error: true, api_error_status: 429 },
          1,
        ),
      );
      if (observedQuota(warningThen429).windows[0]?.resetsAt !== "2099-12-31T20:00:00.000Z") expect.unreachable();
      expect(warningThen429.at(-1)).toStrictEqual({
        type: "turn.limit",
        kind: "rate",
        resetsAt: null,
        detail: "provider_limit",
      });
    });
  });

  describe("the start", () => {
    // Why: this is the whole list. An argument or a variable more could open a route to the host.
    it("has exactly the closed arguments and the allowed variables, and the token in one private file", async () => {
      // Node hands this one to every child by itself.
      process.env.NODE_V8_COVERAGE = join(fake.root, "coverage");
      let mode = 0;
      let folderMode = 0;
      fake.set({ scenario: "hold" });
      const handle = await fake.runtime.start(fake.spec);
      for await (const event of handle.turn(input)) {
        if (event.type !== "session.started") expect.unreachable();
        const { args } = lastLaunch();
        const file = args[args.indexOf("--mcp-config") + 1] ?? "";
        mode = statSync(file).mode & 0o777;
        folderMode = statSync(dirname(file)).mode & 0o777;
        if (!readFileSync(file, "utf8").includes(TOKEN)) expect.unreachable();
        const rules = args[args.indexOf("--append-system-prompt-file") + 1] ?? "";
        expect(readFileSync(rules, "utf8")).toBe(fake.spec.prompt);
        break;
      }
      delete process.env.NODE_V8_COVERAGE;
      if (mode !== 0o600) expect.unreachable();
      if (folderMode !== 0o700) expect.unreachable();
      const { args, env, configured, cwd, input: sent } = lastLaunch();
      const root = fake.spec.runDir;
      expect(args.slice(0, -1)).toStrictEqual([
        "--print",
        ...["--input-format", "stream-json", "--output-format", "stream-json", "--verbose"],
        ...["--model", "claude-haiku-5-5", "--effort", "low"],
        ...["--tools", "", "--strict-mcp-config", "--mcp-config", join(root, "servers.json")],
        ...["--setting-sources", "", "--disable-slash-commands", "--no-chrome"],
        ...["--allowedTools", "mcp__factory,mcp__sandbox", "--permission-mode", "dontAsk"],
        ...["--append-system-prompt-file", join(root, "rules.txt"), "--session-id"],
      ]);
      const { HOME, USER, LOGNAME } = process.env;
      const inherited = Object.entries({ HOME, USER, LOGNAME }).filter(([, value]) => value !== undefined);
      expect(env).toStrictEqual({
        ...Object.fromEntries(inherited),
        PATH: "/usr/bin:/bin",
        LANG: "en_US.UTF-8",
        TMPDIR: join(root, "tmp"),
        CLAUDE_CODE_DISABLE_ATTACHMENTS: "1",
        CLAUDE_CODE_DISABLE_AUTO_MEMORY: "1",
        CLAUDE_CODE_MCP_AUTO_BACKGROUND_MS: "0",
        DISABLE_AUTOUPDATER: "1",
      });
      expect(cwd).toBe(join(root, "work"));
      const headers = { Authorization: `Bearer ${TOKEN}` };
      expect(configured).toStrictEqual({
        factory: { type: "http", url: fake.spec.gatewayUrl, headers, timeout: 7_260_000 },
        sandbox: { type: "http", url: fake.spec.workspaceToolsUrl, headers, timeout: 7_260_000 },
      });
      for (const place of [args.join(" "), JSON.stringify(env), sent]) expect(place.includes(TOKEN)).toBe(false);
      // The ticket's text goes in on standard input, after a line of ours, never as an argument.
      expect(args.join(" ").includes("Do the work.")).toBe(false);
      const [first, ...rest] = JSON.parse(sent).message.content;
      expect(first.text).toMatch(/^Turn 1, batch "batch-1"\./);
      expect(rest[0].text).toMatch(/^Objective:\nDo the work\.$/);
      expect(rest[1].text).toMatch(/^Message "message-1", labels .*"untrusted":true.*:\nLook at @\/etc\/hosts$/);
    });

    it("tells the model what may have been seen and what was given up", async () => {
      fake.set({ scenario: "completed" });
      const identity = {
        logicalTurn: { projectId: fake.spec.project, assignmentId: fake.spec.assignment, logicalTurnSeq: 1 },
      };
      const abandoned = [{ ...identity, publicationSlot: 7 }] as unknown as ClaudeValues["requestIdentity"][];
      await read(await fake.runtime.start(fake.spec), { ...input, possiblySeen: true, abandoned });
      expect(lastLaunch().input).toMatch(/may already have seen this input/);
      expect(lastLaunch().input).toMatch(/Requests given up earlier: .*publicationSlot/);
    });

    // Why: each of these would run something other than what was configured, or give the token away.
    const refused: readonly (readonly [string, Partial<SessionSpec<ClaudeValues>>, string])[] = [
      ["another model", { profile: { model: "claude-opus-5-6", effort: "low" } }, "profile_mismatch"],
      ["no rules", { prompt: " " }, "prompt_missing"],
      ["a gateway on another machine", { gatewayUrl: "https://example.com/mcp" }, "tool_server_url_invalid"],
      ["tools on another machine", { workspaceToolsUrl: "https://example.com/mcp" }, "tool_server_url_invalid"],
      ["a name that could lead elsewhere", { gatewayUrl: "http://localhost:1/mcp" }, "tool_server_url_invalid"],
      ["a login in an address", { gatewayUrl: "http://a:b@127.0.0.1/mcp" }, "tool_server_url_invalid"],
      ["an address with a variable", { gatewayUrl: "http://127.0.0.1/$HOME" }, "tool_server_url_invalid"],
      ["a tool that was not configured", { tools: ["Read"] }, "tools_mismatch"],
      ["a session without a tool", { tools: [] }, "tools_mismatch"],
    ];
    for (const [name, change, reason] of refused)
      it(`refuses ${name}`, async () => {
        await expect(fake.runtime.start({ ...fake.spec, ...change })).rejects.toMatchObject(refusal(reason));
      });

    it("refuses settings that would read as a switch", () => {
      expect(() => fake.open({ profile: { model: "--bare", effort: "low" } })).toThrow(
        expect.objectContaining(refusal("model_invalid")),
      );
      expect(() => fake.open({ profile: { model: "haiku", effort: "--bare" } })).toThrow(
        expect.objectContaining(refusal("effort_invalid")),
      );
      expect(() => fake.open({ tools: ["Bash"] })).toThrow(expect.objectContaining(refusal("tools_invalid")));
      expect(() => fake.open({ tools: [] })).toThrow(expect.objectContaining(refusal("tools_invalid")));
      expect(() => fake.open({ providerAccountRef: "bad account" })).toThrow(
        expect.objectContaining(refusal("account_invalid")),
      );
    });

    const turns: readonly (readonly [string, Partial<TurnInput<ClaudeValues>>, string])[] = [
      ["a fixed answer shape", { outputSchema: "schema-1" }, "output_schema_unsupported"],
      ["an empty objective", { objective: { ref: "o", text: "" } }, "objective_missing"],
    ];
    for (const [name, change, detail] of turns)
      it(`refuses ${name} before anything starts`, async () => {
        const launched = fake.launches().length;
        const events = await read(await fake.runtime.start(fake.spec), { ...input, ...change });
        expect(events).toStrictEqual([{ type: "error", errorClass: "fatal", detail }]);
        if (fake.launches().length !== launched) expect.unreachable();
      });
  });

  describe("the run folder", () => {
    // Why: what is in a folder that was there before is not ours, and could be a rule or a hook.
    it("must not exist, and is then left alone", async () => {
      const runDir = join(fake.root, "existing");
      mkdirSync(runDir);
      const events = await play({ scenario: "completed" }, { ...fake.spec, runDir });
      expect(events).toStrictEqual([{ type: "error", errorClass: "fatal", detail: "run_folder_unusable" }]);
      if (!existsSync(runDir)) expect.unreachable();
    });

    it("must be in a folder closed to others", async () => {
      const open = join(fake.root, "open");
      mkdirSync(open);
      chmodSync(open, 0o777);
      const events = await play({ scenario: "completed" }, { ...fake.spec, runDir: join(open, "run") });
      expect(events).toStrictEqual([{ type: "error", errorClass: "fatal", detail: "run_folder_unusable" }]);
    });

    it("isn't made for a token that can't stand in a header, or when there is none", async () => {
      const answers: readonly (readonly [() => Promise<string>, string])[] = [
        [async () => "short", "run_token_invalid"],
        [async () => `$HOME${TOKEN}`, "run_token_invalid"],
        [() => Promise.reject(new Error("no token for /private/run")), "runtime_failed"],
        [() => Promise.reject(new RuntimeFault("fatal", "run_ended")), "run_ended"],
      ];
      for (const [runToken, detail] of answers) {
        const runtime: ClaudeRuntime = fake.open({ runToken });
        fake.set({ leaks: [] });
        const events = await read(await runtime.start(fake.spec));
        expect(events).toStrictEqual([{ type: "error", errorClass: "fatal", detail }]);
      }
    });
  });

  // Even a silent block still belongs between initialization and the result.
  it("an empty text after the result is out of order", async () => {
    const empty = {
      type: "assistant",
      parent_tool_use_id: null,
      session_id: "{{session}}",
      message: { content: [{ type: "text", text: "" }] },
    };
    const last = (await play({ scenario: "result_override", afterResult: [empty] })).at(-1);
    expect(last).toStrictEqual({ type: "error", errorClass: "adapter_incompatible", detail: "frame_after_result" });
  });

  // Why: the program prints each block on a line of its own, and the host must not take one block for the whole answer.
  it("the blocks of one message carry its name", async () => {
    const own = { parent_tool_use_id: null, session_id: "{{session}}" };
    const line = (id: string, block: object) => ({ type: "assistant", ...own, message: { id, content: [block] } });
    const said = (id: string, text: string) => line(id, { type: "text", text });
    const tool = "mcp__factory__record_evidence";
    const result = { type: "tool_result", tool_use_id: "call", content: "ok" };
    const frames = [
      said("one", "Not done."),
      line("one", { type: "tool_use", id: "call", name: tool, input: {} }),
      { type: "user", ...own, message: { content: [result] } },
      said("one", "{}"),
      said("two", "Done."),
    ];
    const events = await play({ scenario: "result_override", frames });
    expect(events.find((event) => event.type === "tool.requested")).toMatchObject({ callId: "call", message: "one" });
    expect(events.filter((event) => event.type === "assistant.text")).toStrictEqual([
      { type: "assistant.text", text: "Not done.", message: "one" },
      { type: "assistant.text", text: "{}", message: "one" },
      { type: "assistant.text", text: "Done.", message: "two" },
    ]);
  });

  // Why: the host would take the message before it for the last one, and a draft for the answer.
  for (const [name, content] of [
    ["a blank text", [{ type: "text", text: " " }]],
    ["an empty text", [{ type: "text", text: "" }]],
    ["only thinking", [{ type: "thinking", thinking: "Hm." }]],
    ["no content", []],
  ] as const)
    it(`a last message with ${name} is told to the host`, async () => {
      const line = (id: string, content: readonly object[]) => ({
        type: "assistant",
        parent_tool_use_id: null,
        session_id: "{{session}}",
        message: { id, content },
      });
      const frames = [line("one", [{ type: "text", text: "{}" }]), line("two", content)];
      const events = await play({ scenario: "result_override", frames, result: {}, afterResult: [], exit: 0 });
      expect(events.filter((event) => event.type === "assistant.text")).toStrictEqual([
        { type: "assistant.text", text: "{}", message: "one" },
        { type: "assistant.text", text: name === "a blank text" ? " " : "", message: "two" },
      ]);
      expect(events.at(-1)?.type).toBe("turn.completed");
    });

  // Why: an answer may begin with an empty part. It says nothing, and is no sign of a changed program.
  it("an empty text doesn't end the turn", async () => {
    const events = await play({ scenario: "deceptive_text", text: "" });
    if (events.at(-1)?.type !== "turn.completed") expect.unreachable();
    if (events.some((event) => event.type === "assistant.text" && event.text)) expect.unreachable();
  });

  describe("resume", () => {
    for (const stream of ["result", "stderr"]) {
      it(`privately recognizes a missing conversation from ${stream}`, async () => {
        fake.set({ scenario: "completed" });
        const ref = await startedRef(fake);
        fake.set({ scenario: `missing-session-${stream}` });
        const reopened = fake.open();
        if (!reopened.restore) expect.unreachable();
        expect(await read(await reopened.restore(ref, fake.spec))).toEqual([
          { type: "error", errorClass: "transient", detail: "session_unknown" },
        ]);
      });
    }

    // Why: a new conversation goes on in the same files, so a refusal counts only if nothing else was said.
    for (const more of [undefined, { type: "system", subtype: "status" }, { type: "mystery" }])
      it(`a missing conversation ${more ? `and then a ${more.type} line leaves the output` : "alone leaves nothing"} unread`, async () => {
        fake.set({ scenario: "completed" });
        const ref = await startedRef(fake);
        fake.set(more ? { scenario: "missing-session-more", frame: more } : { scenario: "missing-session-result" });
        const reopened = fake.open();
        if (!reopened.restore) expect.unreachable();
        const handle = await reopened.restore(ref, fake.spec);
        const last = (await read(handle)).at(-1);
        expect(last).toMatchObject({ detail: more ? "frame_after_result" : "session_unknown" });
        expect(handle.unread?.()).toBe(!!more);
      });

    // Why: the program would go on with the old rules, or another version would read a session it didn't write.
    it("is refused when the session, rules, project, program or settings differ", async () => {
      fake.set({ scenario: "completed" });
      const ref = await startedRef(fake);
      const other = `sha256:${"0".repeat(64)}` as const;
      for (const change of [
        { cliDigest: other },
        { configDigest: other },
        { cliVersion: "1.0.0" },
        { promptDigest: other },
      ])
        await expect(fake.runtime.resume({ ...ref, ...change }, fake.spec)).rejects.toMatchObject(
          refusal("session_changed"),
        );
      await expect(fake.runtime.resume(ref, { ...fake.spec, prompt: "Other rules." })).rejects.toMatchObject(
        refusal("session_changed"),
      );
      await expect(fake.runtime.resume({ ...ref, nativeSessionId: "--continue" }, fake.spec)).rejects.toMatchObject(
        refusal("session_id_invalid"),
      );
    });

    it("restores a runner checkpoint across connector instances", async () => {
      fake.set({ scenario: "completed" });
      const ref = await startedRef(fake);
      const reopened = fake.open();
      if (!reopened.restore) expect.unreachable();
      const next = await read(await reopened.restore(structuredClone(ref), fake.spec));
      expect(next[0]).toMatchObject({ type: "session.started", nativeSessionId: ref.nativeSessionId });
      expect(next.at(-1)).toMatchObject({ type: "turn.completed" });
      const updated = { ...fake.spec, prompt: "New rules" };
      await expect(reopened.restore(ref, updated)).rejects.toMatchObject(refusal("session_changed"));
      expect((await read(await reopened.restore(ref, updated, true)))[0]).toMatchObject({
        type: "session.started",
        nativeSessionId: ref.nativeSessionId,
      });
      await expect(reopened.restore({ ...ref, cliVersion: "1.0.0" }, updated, true)).rejects.toMatchObject(
        refusal("session_changed"),
      );
    });

    // Why: an ID from elsewhere could name any session of this user, with text the factory never saw.
    it("is refused for a session that didn't start here", async () => {
      fake.set({ scenario: "completed" });
      const ref = await startedRef(fake);
      const nativeSessionId = "11111111-1111-4111-8111-111111111111";
      expect(() => fake.runtime.sessionRef(nativeSessionId)).toThrow(
        expect.objectContaining(refusal("session_unknown")),
      );
      await expect(fake.runtime.resume({ ...ref, nativeSessionId }, fake.spec)).rejects.toMatchObject(
        refusal("session_unknown"),
      );
      await expect(fake.open().resume(ref, fake.spec)).rejects.toMatchObject(refusal("session_unknown"));
    });
  });

  it("pauses on the recorded interrupted result and resumes the same conversation", async () => {
    fake.set({ scenario: "hold" });
    const handle = await fake.runtime.start(fake.spec);
    const events: Events = [];
    for await (const event of handle.turn(input)) {
      events.push(event);
      if (event.type === "session.started") expect(handle.pauseForRemark?.()).toBe(true);
    }
    expect(events.at(-1)).toEqual({ type: "error", errorClass: "transient", detail: "paused_for_remark" });
    expect(handle.unread?.()).toBe(false);
    const start = events[0];
    if (start?.type !== "session.started") expect.unreachable();
    const ref = fake.runtime.sessionRef(start.nativeSessionId);
    fake.set({ scenario: "resume" });
    const resumed: Events = [];
    const next = await fake.runtime.resume(ref, fake.spec);
    for await (const event of next.turn(input)) resumed.push(event);
    expect(resumed[0]).toMatchObject({ type: "session.started", nativeSessionId: start.nativeSessionId });
    expect(resumed.at(-1)).toEqual({ type: "turn.completed", stopReason: "end" });
  });

  describe("stopping", () => {
    // Why: the program ends an interrupted turn with exit code 0, and the host acts on why it was stopped.
    for (const reason of ["stop", "deadline"] satisfies InterruptReason[])
      it(`an interrupt for ${reason} is told as such, whatever the exit code`, async () => {
        fake.set({ scenario: "hold" });
        const handle = await fake.runtime.start(fake.spec);
        const events: Events = [];
        for await (const event of handle.turn(input)) {
          events.push(event);
          if (event.type === "session.started") void handle.interrupt(reason);
        }
        expect(events.at(-1)).toStrictEqual({
          type: "error",
          errorClass: "transient",
          detail: `interrupted_${reason}`,
        });
      });

    // Why: the host may close from outside the loop that reads, which then never asks for the next event.
    it("close cleans up although nobody reads on", async () => {
      fake.set({ scenario: "hold" });
      const handle = await fake.runtime.start(fake.spec);
      const events = handle.turn(input)[Symbol.asyncIterator]();
      await events.next();
      await handle.close();
      expect(existsSync(fake.spec.runDir)).toBe(false);
      expect(alive(lastLaunch().pid)).toBe(false);
    });
  });
});
