import { execFile, execFileSync, spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempDisposableSync, realpathSync, writeFileSync } from "node:fs";
import { constants, tmpdir } from "node:os";
import { isAbsolute, join } from "node:path";
import { pipeline } from "node:stream/promises";
import { setTimeout as pause } from "node:timers/promises";
import { promisify } from "node:util";
import type {
  ContainerRuntime,
  ContainerRuntimeError,
  ExecHandle,
  ExecSpec,
} from "@acharapakha/factory-ports/container-runtime";
import { inside, type MachineSpec, machineProfile } from "./profile.ts";

export { type MachineSpec, machineProfile };

const sandbox = "/usr/bin/sandbox-exec";
const python = "/usr/bin/python3";

interface Child extends Pick<ExecHandle, "stdout" | "stderr"> {
  pid: number;
  exited: Promise<number>;
  kill(): void;
}
export interface MachineDeps {
  platform: string;
  exists(path: string): boolean;
  realpath(path: string): string;
  getconf(key: string): string;
  run(file: string, args: string[]): Promise<string>;
  spawn(profile: string, cwd: string, env: Record<string, string>, cmd: ExecSpec): Child;
}

const local: MachineDeps = {
  platform: process.platform,
  exists: existsSync,
  realpath: realpathSync.native,
  getconf: (key) => realpathSync.native(execFileSync("/usr/bin/getconf", [key], { encoding: "utf8" }).trim()),
  run: async (file, args) => (await promisify(execFile)(file, args, { timeout: 5000, env: {} })).stdout.trim(),
  spawn(profile, cwd, env, { argv, stdin }) {
    const child = spawn(sandbox, ["-p", profile, "--", ...argv], {
      cwd,
      detached: true,
      env: { NODE_V8_COVERAGE: undefined, ...env },
    });
    const exited = new Promise<number>((resolve, reject) => {
      child.once("error", reject);
      child.once("exit", (code, signal) => resolve(code ?? 128 + (signal ? constants.signals[signal] : 0)));
    });
    const kill = () => child.kill("SIGKILL");
    if (stdin && !(stdin instanceof Uint8Array)) void pipeline(stdin, child.stdin).catch(kill);
    else child.stdin.on("error", () => {}).end(stdin);
    return { pid: child.pid ?? 0, stdout: child.stdout, stderr: child.stderr, exited, kill };
  },
};

// Keep the undocumented variadic call here. Check both files immediately before signalling a PID.
function find(deps: MachineDeps, marker: string, end = false) {
  const script = `
import ctypes as c, os, signal, subprocess, sys, tempfile
check = c.CDLL("/usr/lib/libsandbox.dylib").sandbox_check
check.argtypes = [c.c_int, c.c_char_p, c.c_int]
marker = sys.argv[1]
if not os.path.isfile(marker): raise RuntimeError("Missing marker")
with tempfile.NamedTemporaryFile(dir=os.path.dirname(marker)) as other:
    def read(pid, path):
        return check(pid, b"file-read-data", 1, os.fsencode(path))
    pids = subprocess.check_output(["/bin/ps", "-xo", "pid="]).split()
    if str(os.getpid()).encode() not in pids: raise RuntimeError("Incomplete process list")
    for pid in map(int, pids):
        if pid <= 1 or pid == os.getpid(): continue
        if read(pid, marker) == 0 and read(pid, other.name) > 0:
            print(pid)
            if sys.argv[2] == "end":
                try: os.kill(pid, signal.SIGKILL)
                except ProcessLookupError: pass
`;
  return deps.run(python, ["-I", "-c", script, marker, end ? "end" : "list"]);
}

export async function checkMachine(deps: MachineDeps = local): Promise<string | null> {
  if (deps.platform !== "darwin") return "Machine commands require macOS.";
  if (!deps.exists(sandbox)) return "This Mac is missing sandbox-exec.";
  if (!deps.exists(python) || !deps.exists("/bin/ps")) return "The process finder requires Python 3 and ps.";
  const failure = "The process finder could not verify cleanup on this version of macOS.";
  try {
    using root = mkdtempDisposableSync(join(realpathSync(tmpdir()), "seatbelt-"));
    const marker = join(root.path, "marker");
    const dir = join(root.path, "work");
    writeFileSync(marker, "");
    mkdirSync(dir);
    const paths = { workspace: dir, home: dir, cache: dir, temp: dir, marker };
    const profile = machineProfile({ ...paths, localPorts: [], toolchains: [], apple: false });
    const probe = deps.spawn(profile, dir, {}, { argv: ["/bin/sleep", "10"] });
    const [found, code] = await Promise.all([find(deps, marker).finally(() => probe.kill()), probe.exited]);
    if (code !== 137) return "This Mac could not start a command under sandbox-exec.";
    return found === String(probe.pid) && !(await find(deps, marker)) ? null : failure;
  } catch {
    return failure;
  }
}

const fail = (error: ContainerRuntimeError) => ({ ok: false, error }) as const;
type Commands = Pick<ContainerRuntime, "exec" | "stop"> & { endAll(): Promise<boolean> };

export function machineCommands(spec: MachineSpec, deps: MachineDeps = local): Commands {
  const profile = machineProfile(
    spec,
    spec.apple ? [deps.getconf("DARWIN_USER_TEMP_DIR"), deps.getconf("DARWIN_USER_CACHE_DIR")] : undefined,
  );
  const { workspace, marker, home, temp } = spec;
  const active = new Set<Child>();
  let stopped = false;

  let sweeping: Promise<boolean> | undefined;
  const endAll = () =>
    (sweeping ??= sweep().finally(() => {
      sweeping = undefined;
    }));

  async function sweep() {
    try {
      // A newly spawned sandbox-exec may not have installed the profile yet.
      for (const child of active) child.kill();
      const exited = Promise.all([...active].map((child) => child.exited));
      if (!(await Promise.race([exited, pause(5000, false, { ref: false })]))) return false;
      for (let i = 0; i < 10; i++) {
        if (!(await find(deps, marker, true))) return true;
        await pause(25);
      }
    } catch {
      return false;
    }
    return false;
  }
  const unconfirmed = (id: string) =>
    fail({ kind: "termination_unconfirmed", id, reason: "Could not confirm cleanup" });
  return {
    endAll,
    async stop(id) {
      stopped = true;
      return (await endAll()) ? { ok: true, value: { exitCode: 0, oomKillSeen: false, error: null } } : unconfirmed(id);
    },
    async exec(id, _scope, cmd) {
      const failed = fail({ kind: "exec_failed", id, reason: "Machine command could not run" });
      if (stopped || sweeping || cmd.signal?.aborted || !cmd.argv[0] || !deps.exists(marker)) return failed;
      if (cmd.outputScanner)
        return fail({ kind: "unsupported", capability: "outputScanner", reason: "Machine output is unscanned" });
      try {
        const cwd = deps.realpath(cmd.workdir ?? workspace);
        if (!isAbsolute(cmd.workdir ?? workspace) || !inside(workspace, cwd)) {
          return fail({ kind: "invalid_spec", field: "workdir", reason: "Expected a workspace directory" });
        }
        const env = { ...spec.env, ...cmd.env, HOME: home, TMPDIR: temp };
        const child = deps.spawn(profile, cwd, env, cmd);
        active.add(child);
        const cancel: ExecHandle["cancel"] = async () => {
          const running = active.has(child);
          if (running && !(await endAll())) return unconfirmed(id);
          return { ok: true, value: { terminated: true, method: running ? "container_kill" : "exited_naturally" } };
        };
        const abort = () => void cancel();
        cmd.signal?.addEventListener("abort", abort);
        const done = child.exited
          .finally(() => {
            active.delete(child);
            cmd.signal?.removeEventListener("abort", abort);
          })
          .then(
            (exitCode) => ({ ok: true, value: { exitCode, oomKilledDuringExec: null } }) as const,
            () => failed,
          );
        if (!child.pid) return failed;
        return {
          ok: true,
          value: { id: String(child.pid), stdout: child.stdout, stderr: child.stderr, wait: () => done, cancel },
        };
      } catch {
        return failed;
      }
    },
  };
}
