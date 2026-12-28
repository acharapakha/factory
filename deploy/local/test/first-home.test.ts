import assert from "node:assert/strict";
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
import { type TestContext, test } from "node:test";

const launcher = "deploy/local/factory.ts";
const folders = ["secrets", "logins", "runner", "data"];

function machine(t: TestContext, parent = tmpdir()) {
  const HOME = realpathSync(mkdtempSync(join(parent, "first-home-")));
  t.after(() => rmSync(HOME, { recursive: true, force: true }));
  const home = join(HOME, ".factory");
  const env = { HOME, PATH: HOME };
  const run = (...args: string[]) => spawnSync(process.execPath, args, { env, encoding: "utf8" });
  const up = () => {
    const { status, stderr } = run(launcher, "up");
    assert.equal(status, 1, stderr);
    return stderr;
  };
  return { home, env, run, up };
}

function checkFolders(home: string) {
  for (const path of [home, ...folders.map((name) => join(home, name))]) {
    const info = lstatSync(path);
    assert.ok(info.isDirectory(), path);
    assert.equal(info.mode & 0o7777, 0o700, path);
  }
}

// The first run must leave room for the account and project files and list everything the owner still needs.
test("up makes private folders on a new machine under either umask", (t) => {
  for (const mask of [0o077, 0o022]) {
    const { home, up } = machine(t);
    const previous = process.umask(mask);
    try {
      const message = up();
      assert.match(message, /The factory can't start yet/);
      for (const need of [/Docker does not answer/, /runner\/account/, /project\.yaml/]) assert.match(message, need);
      assert.doesNotMatch(message, /there is no folder/);
      checkFolders(home);
    } finally {
      process.umask(previous);
    }
  }
});

// A crash can leave a lock file and only some folders, and the desktop may have left hidden files too.
test("up finishes an interrupted first start", (t) => {
  const { home, up } = machine(t);
  mkdirSync(join(home, "runner"), { recursive: true, mode: 0o700 });
  writeFileSync(join(home, "start.lock"), "");
  writeFileSync(join(home, ".DS_Store"), "");
  assert.doesNotMatch(up(), /there is no folder/);
  checkFolders(home);
});

// Replacing missing storage with an empty folder could hide a disconnected disk.
test("only the explicit secrets command fills a gap in a used home", (t) => {
  const { home, up, run } = machine(t);
  mkdirSync(home, { mode: 0o700 });
  for (const name of ["secrets", "logins", "runner", "projects"]) mkdirSync(join(home, name), { mode: 0o700 });
  assert.match(up(), /there is no folder .*\/data\. Run: pnpm factory:secrets/);
  assert.ok(!existsSync(join(home, "data")));
  assert.equal(run(launcher, "secrets").status, 0);
  checkFolders(home);
});

// A folder that someone else can open needs the owner's attention even during the first start.
test("up leaves wrong permissions alone", (t) => {
  for (const name of ["", "runner"]) {
    const { home, up } = machine(t);
    const path = join(home, name);
    mkdirSync(path, { recursive: true, mode: 0o700 });
    chmodSync(path, 0o755);
    assert.ok(up().includes(`other users can open ${path}. Run: chmod 700`));
    assert.equal(lstatSync(path).mode & 0o7777, 0o755);
    assert.ok(!existsSync(join(home, "data")));
  }
});

// A file at a folder's path may contain data the owner needs to keep.
test("up leaves files in place", (t) => {
  for (const name of ["", "logins"]) {
    const { home, up } = machine(t);
    if (name) mkdirSync(home, { mode: 0o700 });
    const file = join(home, name);
    writeFileSync(file, "keep");
    assert.ok(up().includes(`${file} must be a real folder, not a link or a file`));
    assert.ok(lstatSync(file).isFile());
  }
});

// Following a link could put private files elsewhere, even if its target does not exist yet.
test("up refuses linked homes and folders without touching their targets", (t) => {
  for (const name of ["", "secrets"]) {
    for (const dangling of [false, true]) {
      const { home, env, up } = machine(t);
      const target = join(env.HOME, "target");
      if (!dangling) mkdirSync(target, { mode: 0o700 });
      if (name) mkdirSync(home, { mode: 0o700 });
      const link = join(home, name);
      symlinkSync(target, link);
      assert.match(up(), /must be a real folder, not a link or a file/);
      assert.equal(readlinkSync(link), target);
      if (dangling) assert.ok(!existsSync(target));
      else assert.deepEqual(readdirSync(target), []);
    }
  }
});

// Hold the winner in its Git check until the other start has tried the same lock.
test("two first starts share the new home and only one gets past the lock", async (t) => {
  const { home, env } = machine(t);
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
  assert.match(first, /Another start of the factory runs/);
  assert.match(messages.join("\n"), /can't start yet/);
  checkFolders(home);
});

// A probe, restart or update cannot tell whether an absent installation is intentional.
test("only a regular start creates the home", (t) => {
  const { home, run } = machine(t);
  for (const args of [
    ["deploy/local/check.ts"],
    [launcher, "resume"],
    [launcher, "resume", "--maintenance"],
    [launcher, "up", "--after-update"],
    [launcher, "recovery"],
  ]) {
    const result = run(...args);
    assert.equal(result.status, args.includes("--maintenance") ? 0 : 1, result.stderr);
    assert.ok(!existsSync(home), args.join(" "));
  }
});

// Private files must never end up in the checkout.
test("up refuses a home inside the repository before creating it", (t) => {
  const { home, up } = machine(t, import.meta.dirname);
  assert.match(up(), /inside the repository/);
  assert.ok(!existsSync(home));
});
