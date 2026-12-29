// Runs an executable with bytes on stdin and reads its stdout, under a time and output limit.
// The scanner runs gitleaks through it; it is its own entry so its failure handling can be
// tested with in-memory streams. Every way the exchange can go wrong fails the run:
// a timeout, too much output, a spawn error, a non-zero exit, or stdin not fully written.

import { spawn } from "node:child_process";
import type { Readable, Writable } from "node:stream";
import { err, ok, type Result } from "@acharapakha/factory-contracts/kernel";

export interface EngineRun {
  /** Absolute path of the executable. */
  readonly executable: string;
  readonly args: readonly string[];
  readonly cwd: string;
  readonly env: Readonly<Record<string, string>>;
  readonly input: Uint8Array;
  readonly timeoutMs: number;
  readonly signal?: AbortSignal;
  readonly maxOutputBytes: number;
}

export type EngineError =
  | { readonly kind: "aborted" }
  | { readonly kind: "timeout"; readonly limitMs: number }
  | { readonly kind: "report-too-large"; readonly limit: number }
  | { readonly kind: "spawn-failed"; readonly code: string }
  | { readonly kind: "stdin-failed"; readonly code: string }
  | { readonly kind: "engine-failed"; readonly exitCode: number | null; readonly signal: string | null };

interface EngineProcess {
  stdin: Writable;
  stdout: Readable;
  kill(signal: "SIGKILL"): void;
  on(event: "error", handler: (error: Error) => void): void;
  on(event: "close", handler: (code: number | null, signal: string | null) => void): void;
}
type Start = (run: EngineRun) => EngineProcess;
const startEngine: Start = (run) =>
  spawn(run.executable, [...run.args], {
    cwd: run.cwd,
    env: { ...run.env },
    stdio: ["pipe", "pipe", "ignore"],
    windowsHide: true,
  });
/** Resolves with stdout once the process has exited and stdin is settled. stderr is discarded. */
export function runEngine(run: EngineRun, start: Start = startEngine): Promise<Result<Buffer, EngineError>> {
  return new Promise((resolve) => {
    if (run.signal?.aborted) return resolve(err({ kind: "aborted" }));
    const child = start(run);
    const chunks: Buffer[] = [];
    let size = 0;
    let failure: EngineError | undefined;
    const fail = (error: EngineError): void => {
      failure ??= error;
      child.kill("SIGKILL");
    };
    const abort = () => fail({ kind: "aborted" });
    run.signal?.addEventListener("abort", abort, { once: true });
    const timer = setTimeout(() => fail({ kind: "timeout", limitMs: run.timeoutMs }), run.timeoutMs);

    const stdinSettled = new Promise<void>((settle) => {
      child.stdin.on("error", (error) => {
        // The engine stopped reading before it had all the input: what it scanned is partial.
        failure ??= { kind: "stdin-failed", code: errorCode(error) };
        settle();
      });
      child.stdin.on("finish", () => settle());
      child.stdin.on("close", () => settle());
    });
    const exited = new Promise<{ code: number | null; signal: string | null } | { spawnError: string }>((settle) => {
      child.on("error", (error) => settle({ spawnError: errorCode(error) }));
      child.on("close", (code, signal) => settle({ code, signal }));
    });

    child.stdout.on("data", (chunk: Buffer) => {
      size += chunk.byteLength;
      if (size > run.maxOutputBytes) {
        chunk.fill(0);
        fail({ kind: "report-too-large", limit: run.maxOutputBytes });
      } else chunks.push(chunk);
    });
    child.stdin.end(run.input);

    void exited.then(async (exit) => {
      if (!("spawnError" in exit)) await stdinSettled;
      run.signal?.removeEventListener("abort", abort);
      clearTimeout(timer);
      if ("spawnError" in exit) resolve(err({ kind: "spawn-failed", code: exit.spawnError }));
      else if (failure !== undefined) resolve(err(failure));
      else if (exit.code !== 0) resolve(err({ kind: "engine-failed", exitCode: exit.code, signal: exit.signal }));
      else {
        // Keep the report out of the shared Buffer pool.
        const output = Buffer.alloc(size);
        let offset = 0;
        for (const chunk of chunks) offset += chunk.copy(output, offset);
        resolve(ok(output));
      }
      // An extraction report carries secret bytes. Clear the pipe buffers even on failure.
      for (const chunk of chunks) chunk.fill(0);
    });
  });
}

function errorCode(error: unknown): string {
  if (typeof error === "object" && error !== null && "code" in error && typeof error.code === "string") {
    return error.code;
  }
  return "UNKNOWN";
}
