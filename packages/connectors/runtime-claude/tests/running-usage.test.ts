import { expect, it } from "bun:test";
import { appendFile, mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { input, install } from "./fake.ts";

it("keeps measured assistant calls when a failed result gives zeros and reads only new calls on resume", async () => {
  const fake = install();
  const home = process.env.HOME;
  process.env.HOME = fake.root;
  try {
    const { runtime, spec } = fake;
    const handle = await runtime.start(spec);
    const usage = { input_tokens: 5, cache_creation_input_tokens: 2, cache_read_input_tokens: 3, output_tokens: 2 };
    const message = (id: string, output_tokens = 2) => ({
      id,
      usage: { ...usage, output_tokens },
      content: [{ type: "text", text: "Work" }],
    });
    const frame = {
      type: "assistant",
      parent_tool_use_id: null,
      session_id: "{{session}}",
      message: message("first"),
    };
    fake.set({
      scenario: "result_override",
      frames: [frame, frame],
      result: {
        is_error: true,
        subtype: "error_during_execution",
        usage: {
          input_tokens: 0,
          cache_creation_input_tokens: 0,
          cache_read_input_tokens: 0,
          output_tokens: 0,
        },
      },
    });
    let latest: unknown;
    const checkpoint = await handle.measureUsage?.(async (counts) => {
      latest = counts;
    });
    const events = await Array.fromAsync(handle.turn(input));
    const opened = events[0];
    if (opened?.type !== "session.started" || !checkpoint) expect.unreachable();
    expect(events.at(-1)?.type).toBe("error");
    const counts = { inputTokens: 10, cachedTokens: 3, cacheWriteTokens: 2, outputTokens: 2 };
    expect(latest).toEqual(counts);

    const sessionId = opened.nativeSessionId;
    const dir = join(fake.root, ".claude", "projects", "test");
    await mkdir(dir, { recursive: true });
    const path = join(dir, `${sessionId}.jsonl`);
    const row = (id: string, output?: number) =>
      `${JSON.stringify({ type: "assistant", sessionId, isSidechain: false, message: message(id, output) })}\n`;
    await writeFile(path, row("first"));
    const next = await runtime.resume(runtime.sessionRef(sessionId), spec);
    const resumed = await next.measureUsage?.(async () => {});
    if (!resumed) expect.unreachable();
    await appendFile(path, `${row("second")}${row("second", 5)}{`);
    expect(await fake.open().readUsage?.(resumed)).toEqual({ ...counts, outputTokens: 5 });
    await appendFile(path, `\n${row("third", -1)}`);
    expect(await fake.open().readUsage?.(resumed)).toBeUndefined();
  } finally {
    if (home === undefined) delete process.env.HOME;
    else process.env.HOME = home;
    fake.dispose();
  }
});

const smallerResults = [{ output_tokens: 1 }, { input_tokens: 4, cache_creation_input_tokens: 4 }];
it.each(smallerResults)("keeps assistant counts when a smaller result drains after a stop %j", async (smaller) => {
  const fake = install();
  try {
    const handle = await fake.runtime.start(fake.spec);
    const usage = { input_tokens: 5, cache_creation_input_tokens: 2, cache_read_input_tokens: 3, output_tokens: 2 };
    fake.set({
      scenario: "result_override",
      frames: [
        {
          type: "assistant",
          parent_tool_use_id: null,
          session_id: "{{session}}",
          message: { id: "first", usage, content: [{ type: "text", text: "Work" }] },
        },
      ],
      result: { is_error: true, usage: { ...usage, ...smaller } },
    });
    let latest: unknown;
    await handle.measureUsage?.(async (counts) => {
      latest = counts;
    });
    for await (const event of handle.turn(input)) {
      if (event.type === "assistant.text") await handle.interrupt("stop");
    }
    expect(latest).toEqual({ inputTokens: 10, cachedTokens: 3, cacheWriteTokens: 2, outputTokens: 2 });
  } finally {
    fake.dispose();
  }
});
