import { describe, expect, it } from "bun:test";
import { EventEmitter } from "node:events";
import { PassThrough, Writable } from "node:stream";
import { type EngineRun, runEngine } from "@acharapakha/factory-platform/scan/engine";

const run = (input: Uint8Array): EngineRun => ({
  executable: "/engine",
  args: [],
  cwd: "/",
  env: {},
  input,
  timeoutMs: 10_000,
  maxOutputBytes: 1024,
});

function standIn(report: Buffer, code: number, closeEarly = false): NonNullable<Parameters<typeof runEngine>[1]> {
  return () => {
    const events = new EventEmitter();
    const stdout = new PassThrough();
    const stdin = new Writable({
      write(_chunk, _encoding, done) {
        done(closeEarly ? Object.assign(new Error("closed stdin"), { code: "EPIPE" }) : undefined);
      },
    });
    function close() {
      stdout.end(report);
      events.emit("close", code, null);
    }
    stdin.once(closeEarly ? "error" : "finish", close);
    return { stdin, stdout, on: events.on.bind(events), kill: () => events.emit("close", null, "SIGKILL") };
  };
}

describe("engine", () => {
  it("an engine that stops reading stdin and exits 0 fails the run", async () => {
    const result = await runEngine(run(new Uint8Array(4 * 1024 * 1024)), standIn(Buffer.from("[]\n"), 0, true));
    expect(result).toStrictEqual({ ok: false, error: { kind: "stdin-failed", code: "EPIPE" } });
  });

  it("the engine returns a private report and clears the stdout chunks", async () => {
    const chunk = Buffer.from("[]\n");
    const result = await runEngine(run(new Uint8Array(4 * 1024 * 1024)), standIn(chunk, 0));
    if (!result.ok) expect.unreachable();
    expect(result.value.toString("utf8")).toBe("[]\n");
    expect(result.value.buffer.byteLength).toBe(result.value.byteLength);
    expect(chunk).toStrictEqual(Buffer.alloc(result.value.byteLength));
  });

  it("a non-zero exit fails the run", async () => {
    expect(await runEngine(run(new Uint8Array(16)), standIn(Buffer.alloc(0), 3))).toStrictEqual({
      ok: false,
      error: { kind: "engine-failed", exitCode: 3, signal: null },
    });
  });
});
