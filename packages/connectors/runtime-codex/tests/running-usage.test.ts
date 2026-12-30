import { expect, it } from "bun:test";
import { appendFile, mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { input, install } from "./fake.ts";

it("recovers a cut-off rollout, counting only new tokens on resume", async () => {
  const fake = install();
  try {
    const { runtime, spec, home } = fake;
    const handle = await runtime.start(spec);
    const checkpoint = await handle.measureUsage?.(async () => {});
    if (!checkpoint) expect.unreachable();
    const [opened] = await Array.fromAsync(handle.turn(input));
    if (opened?.type !== "session.started") expect.unreachable();
    const id = opened.nativeSessionId;
    const dir = join(home, ".codex", "sessions", "2026", "12", "30");
    await mkdir(dir, { recursive: true });
    const path = join(dir, `rollout-2026-12-30T00-00-00-${id}.jsonl`);
    const row = (type: string, payload: object) => `${JSON.stringify({ type, payload })}\n`;
    const usage = (input_tokens: number, cached_input_tokens: number, output_tokens: number) =>
      row("event_msg", {
        type: "token_count",
        info: { total_token_usage: { input_tokens, cached_input_tokens, output_tokens } },
      });
    const meta = row("session_meta", { id, cwd: join(spec.runDir, "work") });
    await writeFile(path, meta + usage(5, 2, 3));
    expect(await fake.open().readUsage?.(checkpoint)).toEqual({ inputTokens: 5, cachedTokens: 2, outputTokens: 3 });

    const next = await runtime.resume(runtime.sessionRef(id), spec);
    const resumed = await next.measureUsage?.(async () => {});
    if (!resumed) expect.unreachable();
    expect(await runtime.readUsage?.(resumed)).toBeUndefined();
    await appendFile(path, usage(5, 2, 3));
    expect(await runtime.readUsage?.(resumed)).toBeUndefined();
    fake.set({ scenario: "truncated" });
    expect((await Array.fromAsync(next.turn(input))).at(-1)?.type).toBe("error");
    await appendFile(path, `${usage(8, 3, 5)}${usage(12, 4, 7)}{`);
    expect(await fake.open().readUsage?.(resumed)).toEqual({ inputTokens: 7, cachedTokens: 2, outputTokens: 4 });
  } finally {
    fake.dispose();
  }
});
