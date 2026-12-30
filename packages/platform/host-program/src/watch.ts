// The gate and watcher are in separate sessions. Neither depends on the runner getting a chance to clean up.
import { spawn } from "node:child_process";
import { once } from "node:events";
import { constants } from "node:fs";
import { access, stat } from "node:fs/promises";
import { Socket } from "node:net";
import { HostProblem } from "./problem.ts";
import type { Command } from "./process.ts";

/** Names Node copies into every child from its own environment. Named here as unset, they stay behind. */
const NOT_PASSED_ON = { NODE_V8_COVERAGE: undefined, NODE_OPTIONS: undefined };

type Start = Omit<Command, "input">;

// Closing 3 on the final exec itself leaves a copy open on macOS. Keep arguments out of the script.
const GATE = `
printf + >&3 || exit 1
read -r go <&3 && [ "$go" = go ] || exit 1
exec 3<&-
unset PWD OLDPWD _ SHLVL
exec "$@"
`;

// Only the runner can keep stdin open. Repeat because a group signal can miss a concurrent fork on macOS.
// Both dash and macOS sh take a negative group ID with this combination of -s and --.
const WATCH = `
printf +
exec 1>&-
read -r end && [ "$end" = done ] && exit 0
tries=100
while [ "$tries" -gt 0 ] && kill -s KILL -- "-$1" 2>/dev/null; do
  tries=$((tries - 1))
  sleep 0.05
done
`;

async function gate({ path, args, cwd, env, complaint }: Start) {
  try {
    await access(path, constants.X_OK);
    if (!(await stat(path)).isFile()) throw new Error();
    const child = spawn("/bin/sh", ["-c", GATE, "gate", path, ...args], {
      cwd,
      env: { ...NOT_PASSED_ON, ...env },
      detached: true,
      stdio: ["pipe", "pipe", complaint ? "pipe" : "ignore", "pipe"],
    });
    await once(child, "spawn");
    const startedAt = performance.timeOrigin + performance.now();
    const control = child.stdio[3];
    const { pid, stdin, stdout, stderr } = child;
    if (pid === undefined || !stdin || !stdout || !(control instanceof Socket)) {
      child.kill("SIGKILL");
      throw new Error();
    }
    control.on("error", () => {});
    return { child, pid, startedAt, stdin, stdout, stderr, control };
  } catch {
    throw new HostProblem("fatal", "launch_failed");
  }
}

function watcher(id: number) {
  return spawn("/bin/sh", ["-c", WATCH, "watch", String(id)], {
    cwd: "/",
    env: { ...NOT_PASSED_ON, PATH: "/usr/bin:/bin" },
    detached: true,
    stdio: ["pipe", "pipe", "ignore"],
  });
}

/** The gate can't start work until the watcher acknowledges the group. EOF alone never opens it. */
export async function watched(command: Start) {
  const { child, pid, startedAt, stdin, stdout, stderr, control } = await gate(command);
  let guard: ReturnType<typeof watcher> | undefined;
  try {
    guard = watcher(pid);
    await once(guard, "spawn");
    guard.stdin.on("error", () => {});
    const lost = new AbortController();
    guard.once("exit", () => lost.abort());
    // A write can succeed before either shell has run. Fail closed if either never answers.
    const closed = new AbortController();
    control.once("close", () => closed.abort());
    const signal = AbortSignal.any([lost.signal, closed.signal, AbortSignal.timeout(2_000)]);
    const [[waiting], [ready]] = await Promise.all([
      once(control, "data", { signal }),
      once(guard.stdout, "data", { signal }),
    ]);
    if (String(waiting) !== "+" || child.exitCode !== null || child.signalCode !== null)
      throw new HostProblem("fatal", "launch_failed");
    if (String(ready) !== "+" || signal.aborted) throw new Error();
    guard.stdout.destroy();
    guard.unref();
    const lifetime = guard.stdin;
    process.unref(lifetime);
    await new Promise<void>((resolve, reject) =>
      control.end("go\n", (error?: Error | null) => (error ? reject(error) : resolve())),
    );
    const finish = (clean: boolean) => {
      if (clean) lifetime.end("done\n");
      // Give a surviving group to the watcher now. Saving its ID until a later crash risks signalling a new group.
      else lifetime.destroy();
    };
    return { child, pid, startedAt, stdin, stdout, stderr, lost: lost.signal, finish };
  } catch (error) {
    guard?.kill("SIGKILL");
    child.kill("SIGKILL");
    if (control.destroyed || child.exitCode !== null || child.signalCode !== null)
      throw new HostProblem("fatal", "launch_failed");
    if (error instanceof HostProblem) throw error;
    throw new HostProblem("transient", "watcher_lost");
  } finally {
    control.destroy();
  }
}
