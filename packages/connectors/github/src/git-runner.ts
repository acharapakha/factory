import childProcess, { type ChildProcess, type SpawnOptions } from "node:child_process";
import { rmSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { debuglog } from "node:util";

export interface GitReply {
  readonly code: number | null;
  readonly stdout: string;
  readonly timedOut?: boolean;
  /** Git wrote more than is read of it. */
  readonly tooLong?: boolean;
}

export type GitExec = (command: {
  readonly args: readonly string[];
  readonly env: Readonly<Record<string, string>>;
  readonly cwd: string;
  readonly timeoutMs: number;
  readonly signal: AbortSignal;
  /** Gets the output instead of `stdout`, which then stays empty and has no limit. If it throws, the command fails. */
  readonly onOutput?: (bytes: Buffer) => void;
  /** What the command reads. Without it there is nothing to read. */
  readonly input?: string;
}) => Promise<GitReply>;

const groups = new Set<number>();
const authDirs = new Set<string>();
function killGroup(pid: number) {
  try {
    process.kill(-pid, "SIGKILL");
  } catch {
    // The group may already have exited.
  }
}
function onExit() {
  groups.forEach(killGroup);
  for (const dir of authDirs) {
    try {
      rmSync(dir, { recursive: true, force: true });
    } catch {
      // Still try to remove the other login folders.
    }
  }
}

function track<T>(active: Set<T>, value: T) {
  if (!groups.size && !authDirs.size) process.on("exit", onExit);
  active.add(value);
  return () => {
    active.delete(value);
    if (!groups.size && !authDirs.size) process.off("exit", onExit);
  };
}

export function trackAuthorizationDir(dir: string) {
  return track(authDirs, dir);
}

interface GitChild {
  readonly pid?: number | undefined;
  readonly stdin: ChildProcess["stdin"];
  readonly stdout: ChildProcess["stdout"];
  on(event: "error", listener: (error: Error) => void): void;
  once(event: "exit", listener: () => void): void;
  once(event: "close", listener: (code: number | null) => void): void;
}

type GitSpawn = (file: string, args: readonly string[], options: SpawnOptions) => GitChild;

export const gitExecutor =
  (spawn: GitSpawn = (...args) => childProcess.spawn(...args)): GitExec =>
  ({ args, env, cwd, timeoutMs, signal, onOutput, input }) =>
    new Promise((resolve) => {
      const failed = { code: null, stdout: "" };
      // Node's child-process debug output includes the entire environment.
      if (debuglog("child_process").enabled) return resolve(failed);
      let child: ReturnType<GitSpawn>;
      try {
        child = spawn("git", args, {
          cwd,
          env,
          detached: true,
          stdio: [input === undefined ? "ignore" : "pipe", "pipe", "ignore"],
        });
      } catch {
        return resolve(failed);
      }
      const { pid, stdout: pipe } = child;
      let stdout = "";
      let failure: GitReply | undefined;
      const deadline = AbortSignal.timeout(timeoutMs);
      const cancel = AbortSignal.any([signal, deadline]);

      function stop(tooLong?: unknown) {
        if (failure) return;
        failure = { ...failed, timedOut: deadline.aborted, ...(tooLong === true && { tooLong }) };
        pipe?.destroy();
        if (pid === undefined) return resolve(failure);
        killGroup(pid);
      }
      child.on("error", stop);
      child.stdin?.on("error", stop).end(input);
      pipe?.on("error", stop);
      if (pid === undefined) return stop();
      const forgetGroup = track(groups, pid);
      cancel.addEventListener("abort", stop);
      // Helpers can keep stdout open after Git exits. Reap the group, then drain the pipe.
      child.once("exit", () => {
        cancel.removeEventListener("abort", stop);
        if (!failure) killGroup(pid);
        forgetGroup();
      });
      child.once("close", (code) => resolve(failure ?? { code, stdout }));
      if (!pipe) return stop();
      if (onOutput) {
        pipe.on("data", (bytes: Buffer) => {
          try {
            if (!failure) onOutput(bytes);
          } catch {
            stop();
          }
        });
        return;
      }
      pipe.setEncoding("utf8").on("data", (chunk: string) => {
        stdout += chunk;
        if (stdout.length > 65536) stop(true);
      });
    });

const runGit = gitExecutor();

export type Command = (
  args: readonly string[],
  env: Readonly<Record<string, string>>,
  onOutput?: (bytes: Buffer) => void,
  input?: string,
) => Promise<GitReply>;

export function gitRunner(timeoutMs: number, execute: GitExec = runGit) {
  const controller = new AbortController();
  const { signal } = controller;
  const pending = new Set<Promise<unknown>>();

  async function dispose() {
    controller.abort();
    await Promise.allSettled(pending);
  }

  async function run<T>(operation: (exec: Command) => Promise<T>) {
    signal.throwIfAborted();
    const task = mkdtemp(join(tmpdir(), "github-git-")).then(async (cwd) => {
      try {
        return await operation((args, env, onOutput, input) => {
          signal.throwIfAborted();
          return execute({
            args,
            env,
            cwd,
            timeoutMs,
            signal,
            ...(onOutput && { onOutput }),
            ...(input !== undefined && { input }),
          });
        });
      } finally {
        // Cleanup cannot change a completed push receipt.
        await rm(cwd, { recursive: true, force: true }).catch(() => {});
      }
    });
    pending.add(task);
    return task.finally(() => pending.delete(task));
  }

  return { run, dispose, signal };
}
