import { expect, it } from "bun:test";
import { appendFile, mkdir, readdir, writeFile } from "node:fs/promises";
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

it("continues discovery past an unreadable rollout from another session", async () => {
  const fake = install();
  try {
    const { runtime, spec, home } = fake;
    const handle = await runtime.start(spec);
    const checkpoint = await handle.measureUsage?.(async () => {});
    if (!checkpoint) expect.unreachable();
    const dir = join(home, ".codex", "sessions");
    await mkdir(dir);
    for (const name of ["rollout-a.jsonl", "rollout-b.jsonl"]) await writeFile(join(dir, name), Buffer.from([255, 10]));
    const last = (await readdir(dir, { recursive: true, withFileTypes: true })).at(-1);
    if (!last) expect.unreachable();
    const meta = { type: "session_meta", payload: { cwd: join(spec.runDir, "work") } };
    const thread_token_usage = { input_tokens: 5, cached_input_tokens: 2, output_tokens: 3 };
    const row = { type: "token_usage_record", payload: { thread_token_usage } };
    await writeFile(join(dir, last.name), `${JSON.stringify(meta)}\n${JSON.stringify(row)}\n`);
    expect(await runtime.readUsage?.(checkpoint)).toEqual({ inputTokens: 5, cachedTokens: 2, outputTokens: 3 });
  } finally {
    fake.dispose();
  }
});
