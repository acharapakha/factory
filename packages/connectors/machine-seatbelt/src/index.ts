import { execFile, execFileSync, spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempDisposableSync, realpathSync, writeFileSync } from "node:fs";
import { constants, tmpdir } from "node:os";
import { isAbsolute, join } from "node:path";
import type { Readable, Writable } from "node:stream";
import { finished, pipeline } from "node:stream/promises";
import { setTimeout as pause } from "node:timers/promises";
import { isDeepStrictEqual, promisify } from "node:util";
import type {
  ContainerRuntime,
  ContainerRuntimeError,
  ContainerRuntimeResult,
  ContainerScope,
  ExecHandle,
  ExecSpec,
} from "@acharapakha/factory-ports/container-runtime";
import { inside, type MachineSpec, machineProfile, systemFolders } from "./profile.ts";

export { type MachineSpec, machineProfile, systemFolders };

const sandbox = "/usr/bin/sandbox-exec";
const python = "/usr/bin/python3";

// The container-runtime port keeps SANDBOX_RUN_ENV_ALLOWLIST private.
const commandEnv = new Set([
  "HTTPS_PROXY",
  "HTTP_PROXY",
  "NO_PROXY",
  "no_proxy",
  "FACTORY_GATEWAY_URL",
  "FACTORY_RUN_TOKEN",
]);

interface Child {
  pid: number;
  stdin: Writable;
  stdout: Readable;
  stderr: Readable;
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
  spawn(profile, cwd, env, { argv }) {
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
    return { pid: child.pid ?? 0, stdin: child.stdin, stdout: child.stdout, stderr: child.stderr, exited, kill };
  },
};

// sys/resource.h, RUSAGE_INFO_V4. Sum Mach absolute times before rounding to hundredths of a second.
const measure = `
import errno
class Usage(c.Structure):
    _fields_ = [("uuid", c.c_uint8 * 16)] + [(name, c.c_uint64) for name in (
        "user_time", "system_time", "pkg_idle_wkups", "interrupt_wkups", "pageins",
        "wired_size", "resident_size", "phys_footprint", "proc_start_abstime", "proc_exit_abstime",
        "child_user_time", "child_system_time", "child_pkg_idle_wkups", "child_interrupt_wkups",
        "child_pageins", "child_elapsed_abstime", "diskio_bytesread", "diskio_byteswritten",
        "cpu_time_qos_default", "cpu_time_qos_maintenance", "cpu_time_qos_background",
        "cpu_time_qos_utility", "cpu_time_qos_legacy", "cpu_time_qos_user_initiated",
        "cpu_time_qos_user_interactive", "billed_system_time", "serviced_system_time",
        "logical_writes", "lifetime_max_phys_footprint", "instructions", "cycles",
        "billed_energy", "serviced_energy", "interval_max_phys_footprint", "runnable_time")]

class Timebase(c.Structure):
    _fields_ = [("numer", c.c_uint32), ("denom", c.c_uint32)]

lib = c.CDLL("/usr/lib/libSystem.B.dylib", use_errno=True)
lib.proc_pid_rusage.argtypes = [c.c_int, c.c_int, c.POINTER(Usage)]
lib.mach_timebase_info.argtypes = [c.POINTER(Timebase)]
base = Timebase()
if lib.mach_timebase_info(c.byref(base)) != 0: raise RuntimeError("Missing timebase")
time = writes = 0
found = False
for pid in members:
    usage = Usage()
    if lib.proc_pid_rusage(pid, 4, c.byref(usage)) != 0:
        if c.get_errno() == errno.ESRCH: continue
        raise OSError(c.get_errno(), "proc_pid_rusage")
    found = True
    time += usage.user_time + usage.system_time + usage.child_user_time + usage.child_system_time
    # macOS can defer physical I/O and charge it to another thread.
    # It omits reaped children's writes, so count reaping itself as activity.
    writes += usage.diskio_byteswritten + usage.logical_writes + usage.child_elapsed_abstime
if found:
    print(time * base.numer // (base.denom * 10_000_000), writes)
`;

// Keep the undocumented variadic call here. Check both files immediately before signalling a PID.
function find(deps: MachineDeps, marker: string, action: "list" | "end" | "usage" = "list") {
  const script = `
import ctypes as c, os, signal, subprocess, sys, tempfile
check = c.CDLL("/usr/lib/libsandbox.dylib").sandbox_check
check.argtypes = [c.c_int, c.c_char_p, c.c_int]
marker = sys.argv[1]
members = []
if not os.path.isfile(marker): raise RuntimeError("Missing marker")
with tempfile.NamedTemporaryFile(dir=os.path.dirname(marker)) as other:
    def read(pid, path):
        return check(pid, b"file-read-data", 1, os.fsencode(path))
    pids = subprocess.check_output(["/bin/ps", "-xo", "pid="]).split()
    if str(os.getpid()).encode() not in pids: raise RuntimeError("Incomplete process list")
    for pid in map(int, pids):
        if pid <= 1 or pid == os.getpid(): continue
        if read(pid, marker) == 0 and read(pid, other.name) > 0:
            members.append(pid)
            if sys.argv[2] == "end":
                try: os.kill(pid, signal.SIGKILL)
                except ProcessLookupError: pass
${action === "usage" ? measure : "for pid in members: print(pid)"}
`;
  return deps.run(python, ["-I", "-c", script, marker, action]);
}

/** After a restart, kill processes identified by this marker and confirm none remain. */
export async function endMarked(marker: string, deps: MachineDeps = local): Promise<boolean> {
  try {
    // A process can fork after the ps snapshot and exit before its marker check.
    let empty = 0;
    for (let i = 0; i < 10; i++) {
      empty = (await find(deps, marker, "end")) ? 0 : empty + 1;
      if (empty === 2) return true;
      await pause(25);
    }
  } catch {
    return false;
  }
  return false;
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
    probe.stdin.on("error", () => {}).end();
    let alive = true;
    const exited = probe.exited.finally(() => {
      alive = false;
    });
    async function discover() {
      for (let i = 0; i < 10 && alive; i++) {
        const found = await find(deps, marker);
        if (found) return found;
        if (alive) await pause(25);
      }
      return "";
    }
    const [found, code] = await Promise.all([discover().finally(() => probe.kill()), exited]);
    if (code !== 137) return "This Mac could not start a command under sandbox-exec.";
    return found === String(probe.pid) && !(await find(deps, marker)) ? null : failure;
  } catch {
    return failure;
  }
}

const fail = (error: ContainerRuntimeError) => ({ ok: false, error }) as const;
interface MachineHandle extends Omit<ExecHandle, "cancel"> {
  /** Kill the run immediately, with no grace period. */
  cancel(): ReturnType<ExecHandle["cancel"]>;
}

interface Commands {
  /** Aborting the command also kills the run immediately. */
  exec(
    id: string,
    scope: ContainerScope,
    cmd: ExecSpec & { readonly stopTimeoutMs?: never },
  ): Promise<ContainerRuntimeResult<MachineHandle>>;
  stop(id: string, scope: ContainerScope): ReturnType<ContainerRuntime["stop"]>;
  endAll(): Promise<boolean>;
  /** `writes` tracks logical writes, physical disk writes and reaped children. */
  usage(): Promise<{ ticks: number; writes: number } | undefined>;
}

export function machineCommands(spec: MachineSpec, deps: MachineDeps = local): Commands {
  const profile = machineProfile(
    spec,
    spec.apple && !spec.reader
      ? [deps.getconf("DARWIN_USER_TEMP_DIR"), deps.getconf("DARWIN_USER_CACHE_DIR")]
      : undefined,
  );
  const { workspace, marker, home, temp } = spec;
  const active = new Set<Child>();
  let stopped = false;
  let stopResult: Awaited<ReturnType<Commands["stop"]>> | undefined;
  let owner: { id: string; scope: ContainerScope } | undefined;

  function checkOwner(id: string, scope: ContainerScope) {
    owner ??= { id, scope: { ...scope } };
    if (id !== owner.id || !isDeepStrictEqual(scope, owner.scope))
      return fail({ kind: "policy_violation", rule: "ownership", reason: "Expected the same container and scope" });
  }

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
      return endMarked(marker, deps);
    } catch {
      return false;
    }
  }
  const unconfirmed = (id: string) =>
    fail({ kind: "termination_unconfirmed", id, reason: "Could not confirm cleanup" });
  return {
    endAll,
    async usage() {
      try {
        const match = /^(\d+) (\d+)$/.exec(await find(deps, marker, "usage"));
        if (!match) return undefined;
        const ticks = Number(match[1]);
        const writes = Number(match[2]);
        if (Number.isSafeInteger(ticks) && Number.isSafeInteger(writes)) return { ticks, writes };
      } catch {
        // A failed measurement tells us nothing about activity.
      }
      return undefined;
    },
    async stop(id, scope) {
      const denied = checkOwner(id, scope);
      if (denied) return denied;
      if (stopResult) return stopResult;
      stopped = true;
      if (!(await endAll())) return unconfirmed(id);
      stopResult = { ok: true, value: { exitCode: 0, oomKillSeen: false, error: null } };
      return stopResult;
    },
    async exec(id, scope, cmd) {
      const denied = checkOwner(id, scope);
      if (denied) return denied;
      if (stopped) return fail({ kind: "invalid_state", id, expected: "running", actual: "stopped" });
      const failed = fail({ kind: "exec_failed", id, reason: "Machine command could not run" });
      if (cmd.signal?.aborted) {
        stopped = true;
        return (await endAll()) ? failed : unconfirmed(id);
      }
      if (sweeping || !cmd.argv[0] || !deps.exists(marker)) return failed;
      if (cmd.outputScanner)
        return fail({ kind: "unsupported", capability: "outputScanner", reason: "Machine output is unscanned" });
      try {
        const cwd = deps.realpath(cmd.workdir ?? workspace);
        if (!isAbsolute(cmd.workdir ?? workspace) || !inside(workspace, cwd)) {
          return fail({ kind: "invalid_spec", field: "workdir", reason: "Expected a workspace directory" });
        }
        const overrides = { ...cmd.env };
        for (const key of Object.keys(overrides)) {
          if (!commandEnv.has(key))
            return fail({ kind: "policy_violation", rule: "env_allowlist", reason: "Disallowed environment key" });
        }
        const env = { ...spec.env, ...overrides, HOME: home, TMPDIR: temp };
        const child = deps.spawn(profile, cwd, env, cmd);
        active.add(child);
        async function terminate(): ReturnType<MachineHandle["cancel"]> {
          stopped = true;
          const running = active.has(child);
          if (!(await endAll())) return unconfirmed(id);
          return { ok: true, value: { terminated: true, method: running ? "container_kill" : "exited_naturally" } };
        }
        let cancellation: ReturnType<MachineHandle["cancel"]> | undefined;
        const cancel = () => (cancellation ??= terminate());
        const abort = () => void cancel();
        cmd.signal?.addEventListener("abort", abort);
        let inputFailed = false;
        const { stdin } = cmd;
        if (stdin && !(stdin instanceof Uint8Array)) {
          // A command may close its pipe early. Only a failure of the source invalidates its exit code.
          async function* input(source: AsyncIterable<Uint8Array>) {
            try {
              yield* source;
            } catch {
              inputFailed = true;
              child.kill();
            }
          }
          void pipeline(input(stdin), child.stdin).catch(() => {});
        } else child.stdin.on("error", () => {}).end(stdin);
        const exited = child.exited.finally(() => {
          active.delete(child);
          // Descendants can hold the output pipes open after the direct child exits.
          if (child.pid) return endAll();
        });
        const done = Promise.allSettled([
          exited,
          finished(child.stdout, { writable: false }),
          finished(child.stderr, { writable: false }),
        ]).finally(() => cmd.signal?.removeEventListener("abort", abort));
        async function wait(): ReturnType<MachineHandle["wait"]> {
          const [exit, out, err] = await done;
          if (cancellation) {
            const result = await cancellation;
            if (!result.ok) return result;
          }
          if (inputFailed || exit.status === "rejected" || out.status === "rejected" || err.status === "rejected")
            return failed;
          return { ok: true, value: { exitCode: exit.value, oomKilledDuringExec: false } };
        }
        if (!child.pid) return failed;
        return {
          ok: true,
          value: { id: String(child.pid), stdout: child.stdout, stderr: child.stderr, wait, cancel },
        };
      } catch {
        return failed;
      }
    },
  };
}
