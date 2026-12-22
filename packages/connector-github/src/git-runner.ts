import { spawn } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { debuglog } from "node:util";

export interface GitReply {
  readonly code: number | null;
  readonly stdout: string;
  readonly timedOut?: boolean;
}

export type GitExec = (command: {
  readonly args: readonly string[];
  readonly env: Readonly<Record<string, string>>;
  readonly cwd: string;
  readonly timeoutMs: number;
  readonly signal: AbortSignal;
}) => Promise<GitReply>;

const runGit: GitExec = ({ args, env, cwd, timeoutMs, signal }) =>
  new Promise((resolve) => {
    // Node's child-process debug output includes the entire environment.
    if (debuglog("child_process").enabled) return resolve({ code: null, stdout: "" });
    const child = spawn("git", args, { cwd, env, detached: true, stdio: ["ignore", "pipe", "ignore"] });
    let stdout = "";
    let failure: GitReply | undefined;
    const deadline = AbortSignal.timeout(timeoutMs);
    const cancel = AbortSignal.any([signal, deadline]);

    function killGroup() {
      if (child.pid === undefined) return;
      try {
        process.kill(-child.pid, "SIGKILL");
      } catch {
        // The group may already have exited.
      }
    }
    function stop() {
      if (failure) return;
      failure = { code: null, stdout: "", timedOut: deadline.aborted };
      killGroup();
      child.stdout.destroy();
    }
    cancel.addEventListener("abort", stop);
    child.on("error", stop);
    child.stdout.on("error", stop);
    child.stdout.setEncoding("utf8").on("data", (chunk: string) => {
      stdout += chunk;
      if (stdout.length > 65536) stop();
    });
    // Helpers can keep stdout open after Git exits. Reap the group, then drain the pipe.
    child.once("exit", () => {
      cancel.removeEventListener("abort", stop);
      if (!failure) killGroup();
    });
    child.once("close", (code) => {
      cancel.removeEventListener("abort", stop);
      resolve(failure ?? { code, stdout });
    });
  });

// Keep the host's default signal behaviour after the last detached group is gone.
const active = new Set<() => Promise<void>>();
const signals = ["SIGTERM", "SIGINT", "SIGHUP"] as const;
async function shutdown(signal: NodeJS.Signals) {
  const propagate = process.listenerCount(signal) === 1;
  await Promise.all(Array.from(active, (dispose) => dispose()));
  if (propagate && !process.listenerCount(signal)) process.kill(process.pid, signal);
}

type Command = (args: readonly string[], env: Readonly<Record<string, string>>) => Promise<GitReply>;

export function gitRunner(timeoutMs: number, execute: GitExec = runGit) {
  const controller = new AbortController();
  const { signal } = controller;
  const pending = new Set<Promise<void>>();

  async function dispose() {
    controller.abort();
    await Promise.all(pending);
  }

  async function run<T>(operation: (exec: Command) => Promise<T>) {
    signal.throwIfAborted();
    if (!active.size) for (const name of signals) process.on(name, shutdown);
    active.add(dispose);
    const done = Promise.withResolvers<void>();
    pending.add(done.promise);
    try {
      const cwd = await mkdtemp(join(tmpdir(), "github-git-"));
      try {
        return await operation((args, env) => {
          signal.throwIfAborted();
          return execute({ args, env, cwd, timeoutMs, signal });
        });
      } finally {
        // Cleanup cannot change a completed push receipt.
        await rm(cwd, { recursive: true, force: true }).catch(() => {});
      }
    } finally {
      done.resolve();
      pending.delete(done.promise);
      if (!pending.size) active.delete(dispose);
      if (!active.size) for (const name of signals) process.off(name, shutdown);
    }
  }

  return { run, dispose, signal };
}
