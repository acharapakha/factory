import { EventEmitter } from "node:events";
import { PassThrough } from "node:stream";
import type { CodexHost } from "@acharapakha/factory-connectors/runtime-codex";
import { HostProblem } from "@acharapakha/factory-platform/host-program";
import type { Control, Given, Launch } from "./fake.ts";
import { execute } from "./fake-codex.ts";

let nextPid = 1;
const running = new Map<number, Program>();
export const alive = (pid: number) => running.has(pid);

export class Program extends EventEmitter {
  readonly pid = nextPid++;
  readonly stdin = new PassThrough();
  readonly stdout = new PassThrough();
  readonly stderr = new PassThrough();
  readonly closed = new Promise<number | null>((resolve) => this.once("close", resolve));
  interruptCode = 1;
  ignoreInterrupt = false;
  ignoreSignals = false;
  readonly children: Program[] = [];

  constructor() {
    super();
    running.set(this.pid, this);
  }
  exit(code: number | null, signal: NodeJS.Signals | null = null) {
    if (!running.delete(this.pid)) return;
    for (const child of this.children) child.kill("SIGKILL");
    this.emit("exit", code, signal);
    this.stdin.end();
    this.stdout.end();
    this.stderr.end();
    this.emit("close", code, signal);
  }
  kill(signal: NodeJS.Signals) {
    if (this.ignoreSignals || (signal === "SIGINT" && this.ignoreInterrupt)) return;
    if (signal === "SIGINT") this.exit(this.interruptCode);
    else this.exit(null, signal);
  }
}

export function memoryHost(
  control: Control,
  started: (launch: Launch, child: Program) => void,
  record: (given: Given) => void,
  silent: () => void,
): CodexHost {
  const launch: NonNullable<CodexHost["launch"]> = async ({ args, env, cwd, input, killOnStop }) => {
    const child = new Program();
    const launch = { pid: child.pid, args, env, cwd };
    let complaint = "";
    child.stderr.setEncoding("utf8").on("data", (text: string) => {
      complaint += text.slice(0, 65536 - complaint.length);
    });
    const snapshot = structuredClone(control);
    const task = execute(child, launch, snapshot, record, silent);
    task.then(
      (code) => child.exit(code),
      (error) => {
        child.stdout.destroy(error);
        child.exit(1);
      },
    );
    if (input !== null) child.stdin.end(input);
    started(launch, child);
    return {
      output: child.stdout,
      send(value) {
        if (value === null) child.stdin.end();
        else child.stdin.write(value);
      },
      complaint: async () => complaint,
      ended: child.closed,
      requestPause: () => {
        if (!alive(child.pid)) return false;
        child.kill("SIGINT");
        return true;
      },
      stop: async () => {
        if (!killOnStop) child.kill("SIGINT");
        if (alive(child.pid)) child.kill("SIGKILL");
        if (alive(child.pid)) {
          child.stdout.end();
          throw new HostProblem("fatal", "process_left_behind");
        }
        await child.closed;
      },
    };
  };
  const answer: NonNullable<CodexHost["answer"]> = async (command, _timeout, maxBytes, signal) => {
    const process = await launch(command);
    const abort = () => void process.stop().catch(() => {});
    signal?.addEventListener("abort", abort, { once: true });
    try {
      if (signal?.aborted) abort();
      const parts: Uint8Array[] = [];
      let size = 0;
      for await (const part of process.output) {
        size += part.length;
        if (size > maxBytes) return { code: null, stdout: "", stopped: "output_limit" };
        parts.push(part);
      }
      return { code: signal?.aborted ? null : await process.ended, stdout: Buffer.concat(parts).toString() };
    } finally {
      signal?.removeEventListener("abort", abort);
      await process.stop();
    }
  };
  return {
    launch,
    answer,
    run: async (command, timeout, signal) => {
      const result = await answer(command, timeout, 16 * 1024 * 1024, signal);
      return result.code === 0 ? result.stdout : undefined;
    },
  };
}
