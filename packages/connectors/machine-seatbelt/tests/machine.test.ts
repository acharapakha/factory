import { expect, expectTypeOf, mock, test } from "bun:test";
import { PassThrough, Readable, Writable } from "node:stream";
import { text } from "node:stream/consumers";
import { checkMachine, endMarked, type MachineDeps, machineCommands, machineProfile } from "../src/index.ts";

const paths = { workspace: "/work", home: "/home", cache: "/cache", temp: "/tmp", marker: "/run/marker" };
const spec = { ...paths, toolchains: ["/tools"], apple: false, localPorts: [8000, 9000], env: { PATH: "/tools" } };
const scope = { kind: "sandbox", projectId: "test", runId: "test", assignmentId: "test" } as const;

test("only the named local ports open, and shared folders and services are opt-in", () => {
  const profile = machineProfile(spec);
  expect(profile).toContain("(deny system-fcntl (fcntl-command 80 110))");
  expect(profile.split("\n").filter((line) => line.includes("network-outbound"))).toEqual([
    '(allow network-outbound (remote tcp "localhost:8000"))',
    '(allow network-outbound (remote tcp "localhost:9000"))',
  ]);
  expect(profile).not.toMatch(/mach-lookup|private\/shared|subpath "\/Library\/Preferences"/);
  const apple = machineProfile({ ...spec, apple: true }, ["/private/shared", "/private/temp"]);
  expect(apple).toContain('(global-name-prefix "com.apple.cfprefsd")');
  expect(apple).toMatch(/file-write\*.*private\/shared/);
  expect(apple).not.toMatch(/file-write\*.*tools/);
});

test("writers cannot unlink or rename the roots that the host will reuse", () => {
  const writer = machineProfile(spec);
  for (const root of [spec.workspace, spec.home, spec.cache, spec.temp]) {
    const deny = `(deny file-write-unlink (literal "${root}"))`;
    expect(writer.indexOf(deny)).toBeGreaterThan(writer.lastIndexOf("file-write*"));
  }
  expect(machineProfile({ ...spec, localPorts: [], reader: {} })).not.toContain("file-write-unlink");
});

test("only writers can use pnpm's lock folders and they cannot unlink entries or create symlinks", () => {
  const regex =
    '(regex #"^/private/tmp/pnpm-(dir-locks|modules-swaps|store-operation-locks|verify-deps-install-locks)-[0-9]+(/|$)")';
  expect(machineProfile(spec)).toContain(
    `(allow file-read* file-write* ${regex})
(deny file-write-unlink ${regex})
(deny file-write-create (require-all ${regex} (vnode-type SYMLINK)))`,
  );
  expect(machineProfile({ ...spec, localPorts: [], reader: {} })).not.toContain("pnpm-");
  const locks = "/private/tmp/pnpm-dir-locks-501";
  expect(() => machineProfile({ ...spec, marker: `${locks}/marker` })).toThrow("Marker");
  expect(() => machineProfile({ ...spec, skills: `${locks}/skills` })).toThrow("Skills");
});

test("both profiles deny process arguments and restrict process info to the same sandbox", () => {
  const rules = (profile: string) => profile.split("\n").filter((line) => /sysctl-read|process-info/.test(line));
  const allow = "(allow process-exec process-fork sysctl-read user-preference-read)";
  const sameSandbox = "(allow process-info* (target same-sandbox))";
  const expected = [
    allow,
    '(deny sysctl-read (sysctl-name-prefix "kern.procargs"))',
    "(deny process-info*)",
    sameSandbox,
  ];
  expect(rules(machineProfile(spec))).toEqual(expected);
  expect(rules(machineProfile({ ...spec, localPorts: [], reader: {} }))).toEqual(expected);
});

test("system reads under /usr are limited to the directories needed by tools, for writers and readers", () => {
  for (const profile of [machineProfile(spec), machineProfile({ ...spec, localPorts: [], reader: {} })]) {
    const reads = profile.split("\n").filter((line) => line.startsWith('(allow file-read* (literal "/")'));
    expect([...(reads.join(" ").match(/\(subpath "\/usr[^"]*"\)/g) ?? [])]).toEqual(
      ["bin", "sbin", "lib", "libexec", "share"].map((name) => `(subpath "/usr/${name}")`),
    );
  }
});

test("the range for test servers opens only when asked, and never a way out", () => {
  expect(machineProfile(spec)).not.toContain("open-port");
  const reader = machineProfile({ ...spec, localPorts: [], reader: {}, testPorts: true });
  expect(reader).toContain('(allow network-bind network-inbound (local tcp "localhost:*"))');
  expect(reader).toContain("(open-port 49152)");
  expect(reader).toContain('(remote tcp (string-append "localhost:" (number->string p)))');
  expect(reader).not.toContain('remote tcp "');
});

test("a reader has limited device access and no network, POSIX IPC or Mach lookup rules", () => {
  const profile = machineProfile({ ...spec, apple: true, localPorts: [], reader: { kept: "/kept" } });
  expect(profile).toContain("(deny system-fcntl (fcntl-command 80 110))");
  expect(profile).toMatch(/file-read\*.*"\/work".*"\/cache".*"\/home".*"\/kept"/);
  const reads = profile.split("\n").filter((line) => line.includes("file-read"));
  expect(reads.join(" ").match(/\(\w+ "\/dev[^"]*"\)/g)).toEqual([
    '(literal "/dev/null")',
    '(literal "/dev/zero")',
    '(literal "/dev/random")',
    '(literal "/dev/urandom")',
    '(subpath "/dev/fd")',
  ]);
  expect(profile).toContain(
    '(allow file-write* (subpath "/tmp") (literal "/dev/null") (literal "/dev/tty") (subpath "/dev/fd"))',
  );
  expect(profile).not.toMatch(/network-|ipc-posix-|mach-lookup|file-ioctl/);
  expect(() => machineProfile({ ...spec, localPorts: [], reader: {}, toolchains: ["/dev"] })).toThrow();
});

test("commands can read the skills but not write to them", () => {
  const reader = { ...spec, localPorts: [], reader: {} };
  for (const mode of [spec, reader]) {
    const lines = machineProfile({ ...mode, skills: "/run/skills" }).split("\n");
    const granting = lines.filter((line) => line.includes("/run/skills"));
    expect(granting).toEqual([expect.stringMatching(/^\(allow file-read\* .*\(subpath "\/run\/skills"\)/)]);
  }
  for (const skills of ["/tmp", "/tmp/skills"]) expect(() => machineProfile({ ...reader, skills })).toThrow("Skills");
  expect(() => machineProfile({ ...reader, temp: "/skills/tmp", skills: "/skills" })).toThrow("Skills");
  for (const skills of ["/work", "/work/skills", "/", "relative", '/"'])
    expect(() => machineProfile({ ...spec, skills })).toThrow();
  expect(() => machineProfile({ ...spec, home: "/run/skills/home", skills: "/run/skills" })).toThrow("Skills");
});

test("paths and ports cannot inject rules or expose the marker", () => {
  for (const marker of ['/"', "/\\", "/\n", "relative", "/work/m", "/a/../work/m"])
    expect(() => machineProfile({ ...spec, marker })).toThrow();
  for (const n of [0, -1, 65536, 1.1, NaN]) expect(() => machineProfile({ ...spec, localPorts: [n] })).toThrow();
});

function child() {
  const exit = Promise.withResolvers<number>();
  return {
    pid: 42,
    stdin: new PassThrough(),
    stdout: Readable.from([]).resume(),
    stderr: Readable.from([]).resume(),
    exited: exit.promise,
    exit: exit.resolve,
    kill: mock(() => exit.resolve(137)),
  };
}

const deps: MachineDeps = {
  platform: "darwin",
  exists: () => true,
  realpath: (p) => (p === "/work/link" ? "/outside" : p),
  getconf: (key) => `/private/${key}`,
  run: async () => "",
  spawn: () => ({ ...child(), exited: Promise.resolve(0) }),
};

test("only runs in the workspace with the explicit environment and stops permanently", async () => {
  const spawn = mock(deps.spawn);
  const commands = machineCommands(spec, { ...deps, spawn });
  const exec = (workdir: string) =>
    commands.exec("test", scope, { argv: ["git"], workdir, env: { NO_PROXY: "localhost" } });
  for (const path of ["/work/link", "/work2", "relative"]) expect((await exec(path)).ok).toBe(false);
  const result = await exec("/work/sub");
  expect(result.ok && (await result.value.wait()).ok).toBe(true);
  expect((await commands.stop("test", scope)).ok).toBe(true);
  expect(await exec("/work")).toMatchObject({ ok: false, error: { kind: "invalid_state" } });
  expect(spawn).toHaveBeenCalledTimes(1);
  const env = { PATH: "/tools", NO_PROXY: "localhost", HOME: "/home", TMPDIR: "/tmp" };
  expect(spawn).toHaveBeenCalledWith(
    machineProfile(spec),
    "/work/sub",
    env,
    expect.objectContaining({ argv: ["git"] }),
  );
});

test("a command cannot override PATH outside the sandbox allow list", async () => {
  const spawn = mock(deps.spawn);
  const commands = machineCommands(spec, { ...deps, spawn });
  const result = await commands.exec("test", scope, { argv: ["git"], env: { PATH: "/other" } });
  expect(result).toMatchObject({ ok: false, error: { kind: "policy_violation", rule: "env_allowlist" } });
  expect(spawn).not.toHaveBeenCalled();
});

test("the probe must find its own pid and confirm it is gone", async () => {
  const answers = ["42", ""];
  expect(await checkMachine({ ...deps, spawn: child, run: async () => answers.shift() ?? "unexpected" })).toBeNull();
  expect(await checkMachine({ ...deps, spawn: child, run: async () => "42" })).toContain("finder");
  expect(await checkMachine({ ...deps, platform: "linux" })).toContain("macOS");
  const commands = machineCommands(spec, { ...deps, run: () => Promise.reject(new Error("finder failed")) });
  expect(await commands.endAll()).toBe(false);
  expect((await commands.stop("test", scope)).ok).toBe(false);
});

test("the probe retries empty discovery while the child starts", async () => {
  const probe = child();
  const answers = ["", "42", ""];
  const run = mock(async () => answers.shift() ?? "unexpected");
  expect(await checkMachine({ ...deps, spawn: () => probe, run })).toBeNull();
  expect(probe.kill).toHaveBeenCalledTimes(1);
  expect(run).toHaveBeenCalledTimes(3);
});

test("after restart the marker search must come up empty twice in a row", async () => {
  const answers = ["", "9", "", ""];
  const run = mock(async () => answers.shift() ?? "unexpected");
  expect(await endMarked(spec.marker, { ...deps, run })).toBe(true);
  expect(run).toHaveBeenCalledTimes(4);
  expect(run).toHaveBeenCalledWith("/usr/bin/python3", ["-I", "-c", expect.any(String), spec.marker, "end"]);
  expect(await endMarked(spec.marker, { ...deps, run: async () => "8" })).toBe(false);
  expect(await endMarked(spec.marker, { ...deps, run: () => Promise.reject(new Error("failed")) })).toBe(false);
});

test("cleanup kills the direct child and repeats the search until no descendants remain", async () => {
  const spawn = () => child();
  const answers = ["8", "9"];
  const run = mock(async () => answers.shift() ?? "");
  const commands = machineCommands(spec, { ...deps, spawn, run });
  const started = await commands.exec("test", scope, { argv: ["git"] });
  expect(started.ok).toBe(true);
  expect(await commands.endAll()).toBe(true);
  expect(run).toHaveBeenCalledTimes(4);
  expect(run).toHaveBeenCalledWith("/usr/bin/python3", ["-I", "-c", expect.any(String), spec.marker, "end"]);
  expect((await commands.exec("test", scope, { argv: ["git"] })).ok).toBe(true);
  expect(await commands.endAll()).toBe(true);
});

const cmd = { argv: ["git"] };

test("wait reports the failed cleanup shared by abort and repeated cancellation", async () => {
  const running = child();
  const cleanup = Promise.withResolvers<string>();
  const run = mock(() => cleanup.promise);
  const signal = new AbortController();
  const commands = machineCommands(spec, { ...deps, spawn: () => running, run });
  const start = await commands.exec("test", scope, { ...cmd, signal: signal.signal });
  if (!start.ok) expect.unreachable();
  const done = start.value.wait();
  signal.abort();
  await running.exited;
  const pending = start.value.cancel();
  expect(start.value.cancel()).toBe(pending);
  cleanup.reject(new Error("finder failed"));
  expect(await pending).toMatchObject({ ok: false, error: { kind: "termination_unconfirmed" } });
  expect(await done).toMatchObject({ ok: false, error: { kind: "termination_unconfirmed" } });
  expect(start.value.cancel()).toBe(pending);
  expect(run).toHaveBeenCalledTimes(1);
  expect(await commands.exec("test", scope, cmd)).toMatchObject({ error: { kind: "invalid_state" } });
});

test("cancel kills immediately without a grace period and permanently closes the run", async () => {
  const running = child();
  const commands = machineCommands(spec, { ...deps, spawn: () => running });
  const start = await commands.exec("test", scope, cmd);
  if (!start.ok) expect.unreachable();
  expectTypeOf<Parameters<typeof commands.exec>[2]["stopTimeoutMs"]>().toEqualTypeOf<undefined>();
  expectTypeOf(start.value.cancel).parameters.toEqualTypeOf<[]>();
  const cancelled = start.value.cancel();
  expect(running.kill).toHaveBeenCalledTimes(1);
  expect(await commands.exec("test", scope, cmd)).toMatchObject({ error: { kind: "invalid_state" } });
  expect(await cancelled).toEqual({ ok: true, value: { terminated: true, method: "container_kill" } });
  expect(await commands.exec("test", scope, cmd)).toMatchObject({ error: { kind: "invalid_state" } });
});

test("child exit starts cleanup while wait still drains both output streams", async () => {
  const stdout = new PassThrough();
  const stderr = new PassThrough();
  const running = child();
  const searched = Promise.withResolvers<void>();
  const commands = machineCommands(spec, {
    ...deps,
    spawn: () => ({ ...running, stdout, stderr }),
    run: async () => {
      searched.resolve();
      return "";
    },
  });
  const start = await commands.exec("test", scope, cmd);
  if (!start.ok) expect.unreachable();
  const out = text(start.value.stdout);
  const err = text(start.value.stderr);
  const done = start.value.wait();
  running.exit(0);
  await searched.promise;
  expect(running.kill).not.toHaveBeenCalled();
  expect(await Promise.race([done, "pending"])).toBe("pending");
  stdout.end("late output");
  expect(await out).toBe("late output");
  expect(await Promise.race([done, "pending"])).toBe("pending");
  stderr.end("late error");
  expect(await err).toBe("late error");
  expect(await done).toMatchObject({ ok: true, value: { exitCode: 0 } });
});

test("wait redacts a streaming input failure even though the child exits on kill", async () => {
  const running = child();
  async function* input() {
    yield Buffer.from("partial");
    throw new Error("private input");
  }
  const commands = machineCommands(spec, { ...deps, spawn: () => running });
  const start = await commands.exec("test", scope, { ...cmd, stdin: input() });
  if (!start.ok) expect.unreachable();
  expect(await start.value.wait()).toEqual({
    ok: false,
    error: { kind: "exec_failed", id: "test", reason: "Machine command could not run" },
  });
  expect(running.kill).toHaveBeenCalledTimes(1);
});

test("a command can close stdin early and exit successfully", async () => {
  const running = child();
  const stdin = new Writable({
    write(_chunk, _encoding, callback) {
      callback(Object.assign(new Error("closed"), { code: "EPIPE" }));
    },
  });
  stdin.on("close", () => running.exit(0));
  const commands = machineCommands(spec, { ...deps, spawn: () => ({ ...running, stdin }) });
  const start = await commands.exec("test", scope, { ...cmd, stdin: Readable.from([Buffer.from("data")]) });
  if (!start.ok) expect.unreachable();
  expect(await start.value.wait()).toMatchObject({ ok: true, value: { exitCode: 0 } });
  expect(running.kill).not.toHaveBeenCalled();
});

test("exec and stop require the first container id and full scope", async () => {
  const spawn = mock(deps.spawn);
  const commands = machineCommands(spec, { ...deps, spawn });
  const start = await commands.exec("test", scope, cmd);
  if (!start.ok) expect.unreachable();
  await start.value.wait();
  const denied = { ok: false, error: { kind: "policy_violation" } };
  expect(await commands.exec("other", scope, cmd)).toMatchObject(denied);
  expect(await commands.stop("other", scope)).toMatchObject(denied);
  for (const key of ["projectId", "runId", "assignmentId"]) {
    const wrong = { ...scope, [key]: "other" };
    expect(await commands.exec("test", wrong, cmd)).toMatchObject(denied);
    expect(await commands.stop("test", wrong)).toMatchObject(denied);
  }
  expect(spawn).toHaveBeenCalledTimes(1);
  expect((await commands.stop("test", { ...scope })).ok).toBe(true);
});
