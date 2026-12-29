import { afterEach, describe, expect, it } from "bun:test";
import type { ClaudeValues } from "@acharapakha/factory-connectors/runtime-claude";
import type { RuntimeEvent, SessionHandle } from "@acharapakha/factory-ports/worker-runtime";
import { input, TOKEN, TOOLS } from "./fake.ts";
import { closeReplays, init, jsonLines, option, replayClaude, result, toolFrames } from "./replay.ts";

const first = { input_tokens: 3, cache_creation_input_tokens: 6, cache_read_input_tokens: 9, output_tokens: 12 };
const second = { input_tokens: 12, cache_creation_input_tokens: 24, cache_read_input_tokens: 36, output_tokens: 48 };
const third = { input_tokens: 48, cache_creation_input_tokens: 96, cache_read_input_tokens: 144, output_tokens: 192 };

async function turn(handle: SessionHandle<ClaudeValues>) {
  const events: RuntimeEvent<ClaudeValues>[] = [];
  for await (const event of handle.turn(input)) events.push(event);
  expect(events.at(-1)).toStrictEqual({ type: "turn.completed", stopReason: "end" });
  expect(events.filter((event) => event.type === "tool.completed")).toStrictEqual([
    { type: "tool.completed", tool: TOOLS[0], callId: "call_1", status: "ok" },
  ]);
  return events;
}

describe("usage", () => {
  afterEach(closeReplays);

  it("a result counts every call of its own turn, and no other turn's", async () => {
    // Captured result semantics: two model calls per turn, with distinct totals on each turn.
    const totals = [first, second, third];
    const { runtime, spec } = replayClaude(
      ({ args }) => {
        const usage = totals.shift() ?? expect.unreachable();
        const id = option(args, args.includes("--resume") ? "--resume" : "--session-id");
        return { stdout: jsonLines([init(id), ...toolFrames(id, TOOLS[0], "ok"), result(id, usage)]) };
      },
      async () => TOKEN,
    );

    const started = await turn(await runtime.start(spec));
    const session = started[0];
    if (session?.type !== "session.started") expect.unreachable();
    const ref = runtime.sessionRef(session.nativeSessionId);
    const continued = await turn(await runtime.resume(ref, spec));
    const last = await turn(await runtime.resume(ref, spec));
    expect([started, continued, last].map((events) => events.filter((event) => event.type === "usage"))).toStrictEqual([
      [{ type: "usage", quality: "exact", inputTokens: 18, cachedTokens: 9, cacheWriteTokens: 6, outputTokens: 12 }],
      [{ type: "usage", quality: "exact", inputTokens: 72, cachedTokens: 36, cacheWriteTokens: 24, outputTokens: 48 }],
      [
        {
          type: "usage",
          quality: "exact",
          inputTokens: 288,
          cachedTokens: 144,
          cacheWriteTokens: 96,
          outputTokens: 192,
        },
      ],
    ]);
  });

  it("a result leaves out the calls that shorten the conversation", async () => {
    const { runtime, spec } = replayClaude(
      ({ args }) => {
        const id = option(args, "--session-id");
        return {
          stdout: jsonLines([
            init(id),
            ...toolFrames(id, TOOLS[0], "ok"),
            { type: "system", subtype: "status", status: "compacting", session_id: id },
            { type: "system", subtype: "compact_boundary", session_id: id },
            result(id, {
              input_tokens: 9,
              cache_creation_input_tokens: 18,
              cache_read_input_tokens: 1_000_024,
              output_tokens: 36,
            }),
          ]),
        };
      },
      async () => TOKEN,
    );
    const events = await turn(await runtime.start(spec));
    expect(events.filter((event) => event.type === "working")).toHaveLength(2);
    expect(events.filter((event) => event.type === "usage")).toStrictEqual([
      {
        type: "usage",
        quality: "exact",
        inputTokens: 1_000_051,
        cachedTokens: 1_000_024,
        cacheWriteTokens: 18,
        outputTokens: 36,
      },
    ]);
  });
});
