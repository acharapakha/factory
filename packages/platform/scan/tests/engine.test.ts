// Black-box tests of the engine runner through its `./engine` entry, with stand-in
// executables, for the failures gitleaks itself cannot be made to show.

import { afterAll, expect, onTestFinished, test } from "bun:test";
import type { ChildProcess } from "node:child_process";
import { subscribe, unsubscribe } from "node:diagnostics_channel";
import { mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type EngineRun, runEngine } from "../src/engine.ts";

const dir = realpathSync(mkdtempSync(join(tmpdir(), "platform-scan-engine-")));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

function standIn(name: string, script: string): string {
  const path = join(dir, name);
  writeFileSync(path, `#!/bin/sh\n${script}\n`, { mode: 0o755 });
  return path;
}

const run = (executable: string, input: Uint8Array): EngineRun => ({
  executable,
  args: [],
  cwd: dir,
  env: {},
  input,
  timeoutMs: 10_000,
  maxOutputBytes: 1024,
});

test("an engine that stops reading stdin and exits 0 fails the run", async () => {
  // It closes stdin at once, so most of the 4 MiB input is never written.
  const engine = standIn("closes-stdin", "exec 0<&-\necho '[]'");
  const result = await runEngine(run(engine, new Uint8Array(4 * 1024 * 1024)));
  if (result.ok !== false) expect.unreachable();
  if ((!result.ok && result.error.kind) !== "stdin-failed") expect.unreachable();
});

test("the engine returns a private report and clears the stdout chunks", async () => {
  const engine = standIn("reads-all", "cat > /dev/null\necho '[]'");
  const chunks: Buffer[] = [];
  function observe(event: unknown) {
    const child = (event as { process: ChildProcess }).process;
    child.once("spawn", () => child.stdout?.on("data", (chunk: Buffer) => chunks.push(chunk)));
  }
  subscribe("child_process", observe);
  onTestFinished(() => {
    unsubscribe("child_process", observe);
  });
  const result = await runEngine(run(engine, new Uint8Array(4 * 1024 * 1024)));
  if (!result.ok) expect.unreachable();
  expect(result.value.toString("utf8")).toBe("[]\n");
  expect(result.value.buffer.byteLength).toBe(result.value.byteLength);
  expect(Buffer.concat(chunks)).toStrictEqual(Buffer.alloc(result.value.byteLength));
});

test("a non-zero exit fails the run", async () => {
  const engine = standIn("exits-3", "cat > /dev/null\nexit 3");
  expect(await runEngine(run(engine, new Uint8Array(16)))).toStrictEqual({
    ok: false,
    error: { kind: "engine-failed", exitCode: 3, signal: null },
  });
});
