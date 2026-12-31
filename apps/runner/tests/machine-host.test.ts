import { expect, test } from "bun:test";
import {
  existsSync,
  mkdirSync,
  mkdtempDisposableSync,
  readdirSync,
  readFileSync,
  readlinkSync,
  realpathSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import type { MachineSpec } from "@acharapakha/factory-connectors/machine-seatbelt";
import { machineHost } from "../src/bindings/machine.ts";

function fixture(ended: (name: string) => boolean = () => true) {
  const root = mkdtempDisposableSync(join(tmpdir(), "machine-host-"));
  const base = realpathSync(root.path);
  function folder(name: string) {
    const path = join(base, name);
    mkdirSync(path, { recursive: true });
    return path;
  }
  const settings = {
    home: folder("user"),
    private: [folder("data"), folder("proxy")],
    path: "/usr/bin",
    // Without developer tools there, so that this computer's own don't change what a test sees.
    developer: join(base, "developer"),
  };
  const input = { scratch: folder("data/scratch"), workspace: folder("work"), skills: join(base, "skills"), env: {} };
  const specs: MachineSpec[] = [];
  const calls: string[] = [];
  const deps = {
    machineCommands(spec: MachineSpec) {
      specs.push(spec);
      return {
        async exec() {
          throw new Error("Unexpected command");
        },
        async stop() {
          throw new Error("Unexpected stop");
        },
        usage: async () => undefined,
        async endAll() {
          calls.push("direct");
          return ended("direct");
        },
      };
    },
    async endMarked(marker: string) {
      calls.push(marker);
      return ended(marker);
    },
  };
  return { base, folder, settings, input, specs, calls, deps, [Symbol.dispose]: () => root.remove() };
}

test("writers and recovery readers share home and cache but each reader has its own writable temp", async () => {
  using f = fixture();
  const host = machineHost(f.settings, f.deps);
  const root = join(f.input.scratch, "machine");
  const env = { HTTPS_PROXY: "http://token:@127.0.0.1:9123" };
  const writer = await host.open({ ...f.input, env, proxyPort: 9123 });
  const skills = f.folder("skills");
  const kept = f.folder("kept");
  const reader = await host.open({ ...f.input, kept, proxyPort: 9123 });
  await host.open({ ...f.input, kept });
  const [write, read] = f.specs;
  if (!write || !read) expect.unreachable();
  expect(writer.containerId).toMatch(/^machine-[a-f0-9-]{36}$/);
  expect(reader.containerId).not.toBe(writer.containerId);
  expect(statSync(root).mode & 0o777).toBe(0o700);
  expect(write).toMatchObject({
    workspace: f.input.workspace,
    home: join(root, "home"),
    cache: join(root, "cache"),
    temp: join(root, "temp"),
    apple: false,
    localPorts: [9123],
  });
  expect(write.env).toEqual({
    PATH: `/usr/bin:${join(root, "missing")}`,
    NODE_USE_ENV_PROXY: "1",
    GIT_CONFIG_COUNT: "1",
    GIT_CONFIG_KEY_0: "credential.helper",
    GIT_CONFIG_VALUE_0: "",
    ...env,
  });
  expect(write.skills).toBeUndefined();
  expect(write.reader).toBeUndefined();
  expect(read).toMatchObject({
    home: write.home,
    cache: write.cache,
    skills,
    reader: { kept },
    localPorts: [],
    apple: false,
    testPorts: false,
  });
  expect(write.testPorts).toBe(false);
  expect(read.env?.HTTPS_PROXY).toBeUndefined();
  expect(new Set(f.specs.map((s) => s.marker)).size).toBe(3);
  expect(new Set(f.specs.map((s) => s.temp)).size).toBe(3);
  for (const spec of f.specs) {
    expect(dirname(spec.marker)).toBe(root);
    expect(spec.marker).toMatch(/\/marker-[a-f0-9-]{36}$/);
    expect(statSync(spec.marker).isFile()).toBe(true);
    for (const path of [spec.home, spec.cache, spec.temp]) {
      expect(dirname(path)).toBe(root);
      expect(statSync(path).isDirectory()).toBe(true);
    }
  }
  expect(f.calls).toEqual([]);
});

test("the range for test servers is off unless a run asks for it", async () => {
  using f = fixture();
  const host = machineHost(f.settings, f.deps);
  await host.open(f.input);
  await host.open({ ...f.input, kept: f.folder("kept"), testPorts: true });
  expect(f.specs.map((s) => s.testPorts)).toEqual([false, true]);
});

test("a reader refuses a link or file in place of the parked workspace", async () => {
  using f = fixture();
  const host = machineHost(f.settings, f.deps);
  const link = join(f.base, "link");
  symlinkSync(f.settings.home, link);
  const file = join(f.base, "file");
  writeFileSync(file, "");
  for (const kept of ["", link, `${link}/`, file]) {
    await expect(host.open({ ...f.input, kept })).rejects.toThrow("Kept work");
  }
  expect(f.specs).toEqual([]);
  const kept = f.folder("user/kept");
  await host.open({ ...f.input, kept: join(link, "kept") });
  expect(f.specs[0]?.reader).toEqual({ kept });
});

test("commands read only Homebrew's tool parts and what the owner names", async () => {
  using f = fixture();
  const bin = f.folder("brew/bin");
  const cellar = f.folder("brew/Cellar");
  f.folder("brew/etc");
  f.folder("brew/var");
  f.folder("brew/config");
  symlinkSync(f.folder("brew/etc/conf"), join(f.base, "brew/opt"));
  const node = f.folder("user/.nvm/v26/bin");
  const rc = join(f.base, "user/toolrc");
  writeFileSync(rc, "");
  const settings = { ...f.settings, homebrew: [join(f.base, "brew")], readable: ["~/.nvm/v26", "~/toolrc"] };
  settings.path = [bin, "/usr/bin", node].join(":");
  await machineHost(settings, f.deps).open(f.input);
  const [spec] = f.specs;
  const missing = join(f.input.scratch, "machine/missing");
  expect(spec?.toolchains).toEqual([bin, cellar, dirname(node), rc, missing]);
  expect(spec?.env?.PATH).toBe([bin, "/usr/bin", node, missing].join(":"));
});

test("a program elsewhere gets a stand-in that says what to name, and private folders get none", async () => {
  using f = fixture();
  const elsewhere = f.folder("tomcat/bin");
  f.folder("tomcat/conf");
  writeFileSync(join(elsewhere, "catalina"), "", { mode: 0o700 });
  writeFileSync(join(elsewhere, "notes"), "", { mode: 0o600 });
  const login = f.folder("user/.claude/bin");
  writeFileSync(join(login, "claude"), "", { mode: 0o700 });
  f.settings.path = [elsewhere, login].join(":");
  await machineHost({ ...f.settings, homebrew: [] }, f.deps).open(f.input);
  const missing = join(f.input.scratch, "machine/missing");
  expect(f.specs[0]?.toolchains).toEqual([missing]);
  expect(f.specs[0]?.env?.PATH).toBe(missing);
  expect(readdirSync(missing)).toEqual(["catalina"]);
  expect(readFileSync(join(missing, "catalina"), "utf8")).toContain(
    `Name ${elsewhere} in environment.readable in the project file. If it also needs the rest of its install, name ${dirname(elsewhere)}.`,
  );
});

test("the real Git stands before Apple's stub on the command PATH", async () => {
  using f = fixture();
  const real = join(f.folder("developer/usr/bin"), "git");
  writeFileSync(real, "", { mode: 0o700 });
  await machineHost({ ...f.settings, homebrew: [] }, f.deps).open(f.input);
  const links = join(f.input.scratch, "machine/git");
  expect(f.specs[0]?.env?.PATH).toBe([links, "/usr/bin", join(f.input.scratch, "machine/missing")].join(":"));
  expect(f.specs[0]?.toolchains).toContain(links);
  expect(readlinkSync(join(links, "git"))).toBe(real);
});

test("a factory folder where every command reads is refused", () => {
  using f = fixture();
  expect(() => machineHost({ ...f.settings, private: ["/usr/share"] }, f.deps)).toThrow("Move the factory's folder");
});

test("a named path that is missing or holds a login is refused", () => {
  using f = fixture();
  f.folder("user/.ssh");
  f.folder("user/.m2/repository");
  writeFileSync(join(f.base, "user/.pgpass"), "");
  const own = f.folder("elsewhere/factory/secrets");
  // Holding Homebrew's settings would open them, though the start says they stay closed.
  f.folder("brew/etc");
  const brew = join(f.base, "brew");
  const settings = { ...f.settings, private: [dirname(own)], homebrew: [brew] };
  for (const readable of [
    brew,
    "~/absent",
    "~/.ssh",
    "~/.m2",
    "~/.pgpass",
    f.settings.home,
    "relative",
    own,
    dirname(dirname(own)),
  ])
    expect(() => machineHost({ ...settings, readable: [readable] }, f.deps)).toThrow("environment.readable");
});

test("a fresh binding can end every marker, including readers, and unused folders need no cleanup", async () => {
  using f = fixture();
  const first = machineHost(f.settings, f.deps);
  await first.open(f.input);
  await first.open({ ...f.input, kept: f.folder("kept") });
  const second = machineHost(f.settings, f.deps);
  expect(await second.end(join(f.base, "absent"))).toBe(true);
  expect(await second.end(f.folder("unused"))).toBe(true);
  expect(await second.end(f.input.scratch)).toBe(true);
  expect(await second.end(f.input.scratch)).toBe(true);
  expect(f.calls.sort()).toEqual(f.specs.map((s) => s.marker).sort());
  for (const spec of f.specs) expect(existsSync(spec.marker)).toBe(false);
});

test("cleanup ends direct children first and retains all markers and instances until every stop succeeds", async () => {
  let failure: string | undefined;
  using f = fixture((name) => {
    if (failure === "error") throw new Error("finder unavailable");
    return name !== failure;
  });
  const host = machineHost(f.settings, f.deps);
  await host.open(f.input);
  await host.open({ ...f.input, kept: f.folder("kept") });
  const markers = f.specs.map((s) => s.marker).sort();
  for (failure of ["direct", markers[0], "error", undefined]) {
    f.calls.length = 0;
    expect(await host.end(f.input.scratch)).toBe(failure === undefined);
    expect(f.calls.slice(0, 2)).toEqual(["direct", "direct"]);
    expect(f.calls.slice(2).sort()).toEqual(markers);
    for (const marker of markers) expect(existsSync(marker)).toBe(failure !== undefined);
  }
  f.calls.length = 0;
  expect(await host.end(f.input.scratch)).toBe(true);
  expect(f.calls).toEqual([]);
});
