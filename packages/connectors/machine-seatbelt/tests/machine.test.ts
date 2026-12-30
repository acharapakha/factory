import { expect, mock, test } from "bun:test";
import { Readable } from "node:stream";
import { checkMachine, type MachineDeps, machineCommands, machineProfile } from "../src/index.ts";

const paths = { workspace: "/work", home: "/home", cache: "/cache", temp: "/tmp", marker: "/run/marker" };
const spec = { ...paths, toolchains: ["/tools"], apple: false, localPorts: [8000, 9000], env: { PATH: "/tools" } };
const scope = { kind: "sandbox", projectId: "test", runId: "test", assignmentId: "test" } as const;

test("only the named local ports open, and shared folders and services are opt-in", () => {
  const profile = machineProfile(spec);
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

test("paths and ports cannot inject rules or expose the marker", () => {
  for (const marker of ['/"', "/\\", "/\n", "relative", "/work/m", "/a/../work/m"])
    expect(() => machineProfile({ ...spec, marker })).toThrow();
  for (const n of [0, -1, 65536, 1.1, NaN]) expect(() => machineProfile({ ...spec, localPorts: [n] })).toThrow();
});

const empty = Readable.from([]);
const deps: MachineDeps = {
  platform: "darwin",
  exists: () => true,
  realpath: (p) => (p === "/work/link" ? "/outside" : p),
  getconf: (key) => `/private/${key}`,
  run: async () => "",
  spawn: () => ({ pid: 42, stdout: empty, stderr: empty, exited: Promise.resolve(137), kill() {} }),
};

test("only runs in the workspace with the explicit environment and stops permanently", async () => {
  const spawn = mock(deps.spawn);
  const commands = machineCommands(spec, { ...deps, spawn });
  const exec = (workdir: string) =>
    commands.exec("test", scope, { argv: ["git"], workdir, env: { LANG: "C", HOME: "/elsewhere" } });
  for (const path of ["/work/link", "/work2", "relative"]) expect((await exec(path)).ok).toBe(false);
  const result = await exec("/work/sub");
  expect(result.ok && (await result.value.wait()).ok).toBe(true);
  expect((await commands.stop("test", scope)).ok).toBe(true);
  expect((await exec("/work")).ok).toBe(false);
  expect(spawn).toHaveBeenCalledTimes(1);
  const env = { PATH: "/tools", LANG: "C", HOME: "/home", TMPDIR: "/tmp" };
  expect(spawn).toHaveBeenCalledWith(
    machineProfile(spec),
    "/work/sub",
    env,
    expect.objectContaining({ argv: ["git"] }),
  );
});

test("the probe must find its own pid and confirm it is gone", async () => {
  const answers = ["42", ""];
  expect(await checkMachine({ ...deps, run: async () => answers.shift() ?? "unexpected" })).toBeNull();
  expect(await checkMachine({ ...deps, run: async () => "42" })).toContain("finder");
  expect(await checkMachine({ ...deps, platform: "linux" })).toContain("macOS");
  const commands = machineCommands(spec, { ...deps, run: () => Promise.reject(new Error("finder failed")) });
  expect(await commands.endAll()).toBe(false);
  expect((await commands.stop("test", scope)).ok).toBe(false);
});

test("cleanup kills the direct child and repeats the search until no descendants remain", async () => {
  const exit = Promise.withResolvers<number>();
  const spawn = () => ({ pid: 7, stdout: empty, stderr: empty, exited: exit.promise, kill: () => exit.resolve(137) });
  const answers = ["8", "9", ""];
  const run = mock(async () => answers.shift() ?? "unexpected");
  const commands = machineCommands(spec, { ...deps, spawn, run });
  const started = await commands.exec("test", scope, { argv: ["git"] });
  expect(started.ok).toBe(true);
  expect(await commands.endAll()).toBe(true);
  expect(run).toHaveBeenCalledTimes(3);
  expect(run).toHaveBeenCalledWith("/usr/bin/python3", ["-I", "-c", expect.any(String), spec.marker, "end"]);
});
