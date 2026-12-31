import { expect, test } from "bun:test";
import {
  existsSync,
  mkdirSync,
  mkdtempDisposableSync,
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
  const settings = { home: folder("user"), private: [folder("data"), folder("proxy")], path: "/usr/bin" };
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
    PATH: "/usr/bin",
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
  });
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

test("PATH uses real tool folders in order without granting credentials, private trees or their parents", async () => {
  using f = fixture();
  const brew = f.folder("opt/homebrew/sbin");
  const libexec = f.folder("opt/homebrew/libexec");
  const node = f.folder("user/.nvm/versions/node/v26/bin");
  const lib = f.folder("user/.nvm/versions/node/v26/lib");
  // A global npm setting can hold a registry token.
  f.folder("user/.nvm/versions/node/v26/etc");
  const cargo = f.folder("user/.cargo/bin");
  const bin = f.folder("user/bin");
  const other = f.folder("tools");
  const link = join(f.base, "linked");
  symlinkSync(node, link);
  const secret = join(f.base, "secret");
  symlinkSync(f.folder("user/.ssh/bin"), secret);
  f.settings.private.push(f.folder("shared/private"));
  const sharedLib = f.folder("shared/lib");
  // A private folder beside them does not close the public parts of an install.
  const shared = f.folder("shared/bin");
  f.settings.path = [
    "/",
    f.base,
    f.settings.home,
    ".",
    "relative",
    join(f.base, "missing"),
    brew,
    "/usr/bin",
    link,
    cargo,
    bin,
    secret,
    f.folder("user/.claude"),
    f.folder("user/.codex/bin"),
    f.folder("user/.gemini/bin"),
    f.folder("user/.factory/bin"),
    f.folder("data/bin"),
    f.folder("proxy"),
    f.folder('bad"path/bin'),
    f.folder("bad\\path"),
    shared,
    other,
  ].join(":");
  await machineHost(f.settings, f.deps).open(f.input);
  const [spec] = f.specs;
  if (!spec) expect.unreachable();
  expect(spec.localPorts).toEqual([]);
  expect(spec.env?.PATH).toBe([brew, "/usr/bin", node, cargo, bin, shared, other].join(":"));
  expect(spec.toolchains).toEqual([
    brew,
    libexec,
    node,
    lib,
    cargo,
    bin,
    shared,
    sharedLib,
    other,
    ...(existsSync("/Library/Java") ? [realpathSync("/Library/Java")] : []),
  ]);
});

test("bin and sbin alone or in a project grant only the PATH entry", async () => {
  using f = fixture();
  const entries = [f.folder("user/projects/service/bin")];
  for (const marker of [".git", "package.json", ".env"]) {
    const project = `user/projects/with-${marker}`;
    f.folder(`${project}/lib`);
    writeFileSync(join(f.base, project, marker), "");
    entries.push(f.folder(`${project}/sbin`));
  }
  f.settings.path = entries.join(":");
  await machineHost(f.settings, f.deps).open(f.input);
  const [spec] = f.specs;
  expect(spec?.env?.PATH).toBe(f.settings.path);
  expect(spec?.toolchains.filter((path) => path.startsWith(f.base))).toEqual(entries);
});

test("an install with var opens only its own tool parts and public certificates, never through a link", async () => {
  using f = fixture();
  const bin = f.folder("brew/bin");
  f.folder("brew/.git");
  f.folder("brew/config");
  const cellar = f.folder("brew/Cellar");
  const certs = f.folder("brew/etc/ca-certificates");
  const publicCerts = f.folder("brew/etc/openssl@3/certs");
  const keys = f.folder("brew/etc/openssl@3/private");
  const pem = join(f.base, "brew/etc/openssl@3/cert.pem");
  const config = join(f.base, "brew/etc/openssl@3/openssl.cnf");
  writeFileSync(pem, "");
  writeFileSync(config, "");
  const other = f.folder("brew/etc/openssl");
  symlinkSync(keys, join(other, "certs"));
  const key = join(keys, "key.pem");
  writeFileSync(key, "");
  symlinkSync(key, join(other, "openssl.cnf"));
  const service = f.folder("brew/etc/service");
  symlinkSync(service, join(f.base, "brew/service"));
  symlinkSync(service, join(f.base, "brew/etc/openssl-link"));
  const external = f.folder("external");
  symlinkSync(external, join(f.base, "brew/opt"));
  symlinkSync(join(f.base, "brew/config"), join(f.base, "brew/conf"));
  symlinkSync(f.folder("brew/var/log"), join(f.base, "brew/log"));
  symlinkSync(f.folder("user/.gemini"), join(f.base, "brew/login"));
  f.settings.path = bin;
  await machineHost(f.settings, f.deps).open(f.input);
  const [spec] = f.specs;
  if (!spec) expect.unreachable();
  expect(spec.env?.PATH).toBe(bin);
  expect(spec.toolchains.filter((path) => path.startsWith(f.base)).sort()).toEqual(
    [bin, cellar, certs, publicCerts, pem, config].sort(),
  );
});

test("a part that holds the install's linked etc stays closed", async () => {
  using f = fixture();
  const bin = f.folder("brew/bin");
  f.folder("brew/var");
  symlinkSync(f.folder("brew/conf"), join(f.base, "brew/etc"));
  f.settings.path = bin;
  await machineHost(f.settings, f.deps).open(f.input);
  expect(f.specs[0]?.toolchains.filter((path) => path.startsWith(f.base))).toEqual([bin]);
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
