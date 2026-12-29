import { expect, onTestFinished, test } from "bun:test";
import { execFile, spawnSync } from "node:child_process";
import {
  chmodSync,
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readlinkSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const launcher = "deploy/local/factory.ts";
const folders = ["secrets", "logins", "runner", "data"];

function machine(parent = tmpdir()) {
  const HOME = realpathSync(mkdtempSync(join(parent, "first-home-")));
  onTestFinished(() => rmSync(HOME, { recursive: true, force: true }));
  const home = join(HOME, ".factory");
  const env: NodeJS.ProcessEnv & { HOME: string } = { HOME, PATH: HOME };
  const run = (...args: string[]) => spawnSync(process.execPath, args, { env, encoding: "utf8" });
  const up = () => {
    const { status, stderr } = run(launcher, "up");
    expect(status, stderr).toBe(1);
    return stderr;
  };
  return { home, env, run, up };
}

function checkFolders(home: string) {
  for (const path of [home, ...folders.map((name) => join(home, name))]) {
    const info = lstatSync(path);
    expect(info.isDirectory(), path).toBeTruthy();
    expect(info.mode & 0o7777, path).toBe(0o700);
  }
}

// The first run must leave room for the project file and list everything the owner still needs.
test("up makes private folders on a new machine under either umask", () => {
  for (const mask of [0o077, 0o022]) {
    const { home, up } = machine();
    const previous = process.umask(mask);
    try {
      const message = up();
      expect(message).toMatch(/The factory can't start yet/);
      for (const need of [/Docker does not answer/, /project\.yaml/]) expect(message).toMatch(need);
      expect(message).not.toMatch(/there is no folder/);
      checkFolders(home);
    } finally {
      process.umask(previous);
    }
  }
});

test("up writes factory data only in FACTORY_HOME", () => {
  const { env, home, up } = machine();
  env.FACTORY_HOME = join(env.HOME, "trial");
  expect(up()).toMatch(/Docker does not answer/);
  expect(!existsSync(home)).toBeTruthy();
  checkFolders(env.FACTORY_HOME);
});

test("up refuses a relative or empty FACTORY_HOME before writing", () => {
  for (const value of ["trial", ""]) {
    const { env, up } = machine();
    env.FACTORY_HOME = value;
    expect(up()).toBe("FACTORY_HOME must be an absolute path.\n");
    expect(readdirSync(env.HOME)).toStrictEqual([]);
  }
});

// A crash can leave a lock file and only some folders, and the desktop may have left hidden files too.
test("up finishes an interrupted first start", () => {
  const { home, up } = machine();
  mkdirSync(join(home, "runner"), { recursive: true, mode: 0o700 });
  writeFileSync(join(home, "start.lock"), "");
  writeFileSync(join(home, ".DS_Store"), "");
  expect(up()).not.toMatch(/there is no folder/);
  checkFolders(home);
});

// Replacing missing storage with an empty folder could hide a disconnected disk.
test("only the explicit secrets command fills a gap in a used home", () => {
  const { home, up, run } = machine();
  mkdirSync(home, { mode: 0o700 });
  for (const name of ["secrets", "logins", "runner", "projects"]) mkdirSync(join(home, name), { mode: 0o700 });
  expect(up()).toMatch(/there is no folder .*\/data\. .*check its disk.* run: pnpm factory:secrets/);
  expect(!existsSync(join(home, "data"))).toBeTruthy();
  expect(run(launcher, "secrets").status).toBe(0);
  checkFolders(home);
});

// A folder that someone else can open needs the owner's attention even during the first start.
test("up leaves wrong permissions alone", () => {
  for (const name of ["", "runner"]) {
    const { home, up } = machine();
    const path = join(home, name);
    mkdirSync(path, { recursive: true, mode: 0o700 });
    chmodSync(path, 0o755);
    expect(up().includes(`other users can open ${path}. Run: chmod 700`)).toBeTruthy();
    expect(lstatSync(path).mode & 0o7777).toBe(0o755);
  }
});

// A file at a folder's path may contain data the owner needs to keep.
test("up leaves files in place", () => {
  for (const name of ["", "logins"]) {
    const { home, up } = machine();
    if (name) mkdirSync(home, { mode: 0o700 });
    const file = join(home, name);
    writeFileSync(file, "keep");
    expect(up().includes(`${file} must be a real folder, not a link or a file`)).toBeTruthy();
    expect(lstatSync(file).isFile()).toBeTruthy();
  }
});

// Following a link could put private files elsewhere, even if its target does not exist yet.
test("up refuses linked homes and folders without touching their targets", () => {
  for (const name of ["", "secrets"]) {
    for (const dangling of [false, true]) {
      const { home, env, up } = machine();
      const target = join(env.HOME, "target");
      if (!dangling) mkdirSync(target, { mode: 0o700 });
      if (name) mkdirSync(home, { mode: 0o700 });
      const link = join(home, name);
      symlinkSync(target, link);
      expect(up()).toMatch(/must be a real folder, not a link or a file/);
      expect(readlinkSync(link)).toBe(target);
      if (dangling) expect(!existsSync(target)).toBeTruthy();
      else expect(readdirSync(target)).toStrictEqual([]);
    }
  }
});

// Hold the winner in its Git check until the other start has tried the same lock.
test("two first starts share the new home and only one gets past the lock", async () => {
  const { home, env } = machine();
  writeFileSync(
    join(env.HOME, "git"),
    `#!/bin/sh
while [ -f "$HOME/.factory/start.lock" ] && [ ! -f "$HOME/done" ]; do /bin/sleep 0.05; done
exit 1
`,
    { mode: 0o700 },
  );
  const start = () =>
    new Promise<string>((resolve) => {
      execFile(process.execPath, [launcher, "up"], { env }, (_, _out, stderr) => resolve(stderr));
    });
  const starts = [start(), start()];
  const first = await Promise.race(starts);
  writeFileSync(join(env.HOME, "done"), "");
  const messages = await Promise.all(starts);
  expect(first).toMatch(/Another start of the factory runs/);
  expect(messages.join("\n")).toMatch(/can't start yet/);
  checkFolders(home);
});

// A probe, restart or update cannot tell whether an absent installation is intentional.
test("only a regular start creates the home", () => {
  const { home, run } = machine();
  for (const args of [
    ["deploy/local/check.ts"],
    [launcher, "resume"],
    [launcher, "resume", "--maintenance"],
    [launcher, "up", "--after-update"],
    [launcher, "recovery"],
  ]) {
    const result = run(...args);
    expect(result.status, result.stderr).toBe(args.includes("--maintenance") ? 0 : 1);
    expect(!existsSync(home), args.join(" ")).toBeTruthy();
  }
});

// Private files must never end up in the checkout.
test("up refuses a home inside the repository before creating it", () => {
  const { home, up } = machine(import.meta.dirname);
  expect(up()).toMatch(/inside the repository/);
  expect(!existsSync(home)).toBeTruthy();
});
