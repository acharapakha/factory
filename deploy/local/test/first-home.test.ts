import { afterEach, describe, expect, it } from "bun:test";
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
import { offline, startCommand } from "./start-command.ts";

const testCleanups: (() => unknown)[] = [];
function registerTestCleanup(cleanup: () => unknown): void {
  testCleanups.push(cleanup);
}

const folders = ["secrets", "logins", "runner", "data"];

function machine(parent = tmpdir()) {
  const HOME = realpathSync(mkdtempSync(join(parent, "first-home-")));
  registerTestCleanup(() => rmSync(HOME, { recursive: true, force: true }));
  const home = join(HOME, ".factory");
  const env: NodeJS.ProcessEnv & { HOME: string } = { HOME, PATH: HOME };
  const run = (...args: string[]) => startCommand(args, env);
  const up = async () => {
    const { status, stderr } = await run("up");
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

describe("first home", () => {
  // The first run must leave room for the project file and list everything the owner still needs.
  it("up makes private folders on a new machine under either umask", async () => {
    for (const mask of [0o077, 0o022]) {
      const { home, up } = machine();
      const previous = process.umask(mask);
      try {
        const message = await up();
        expect(message).toMatch(/The factory can't start yet/);
        for (const need of [/Docker does not answer/, /project\.yaml/]) expect(message).toMatch(need);
        expect(message).not.toMatch(/there is no folder/);
        checkFolders(home);
      } finally {
        process.umask(previous);
      }
    }
  });

  it("up writes factory data only in FACTORY_HOME", async () => {
    const { env, home, up } = machine();
    env.FACTORY_HOME = join(env.HOME, "trial");
    expect(await up()).toMatch(/Docker does not answer/);
    expect(!existsSync(home)).toBeTruthy();
    checkFolders(env.FACTORY_HOME);
  });

  it("up refuses a relative or empty FACTORY_HOME before writing", async () => {
    for (const value of ["trial", ""]) {
      const { env, up } = machine();
      env.FACTORY_HOME = value;
      expect(await up()).toBe("FACTORY_HOME must be an absolute path.\n");
      expect(readdirSync(env.HOME)).toStrictEqual([]);
    }
  });

  // A crash can leave a lock file and only some folders, and the desktop may have left hidden files too.
  it("up finishes an interrupted first start", async () => {
    const { home, up } = machine();
    mkdirSync(join(home, "runner"), { recursive: true, mode: 0o700 });
    writeFileSync(join(home, "start.lock"), "");
    writeFileSync(join(home, ".DS_Store"), "");
    expect(await up()).not.toMatch(/there is no folder/);
    checkFolders(home);
  });

  // Replacing missing storage with an empty folder could hide a disconnected disk.
  it("only the explicit secrets command fills a gap in a used home", async () => {
    const { home, up, run } = machine();
    mkdirSync(home, { mode: 0o700 });
    for (const name of ["secrets", "logins", "runner", "projects"]) mkdirSync(join(home, name), { mode: 0o700 });
    expect(await up()).toMatch(/there is no folder .*\/data\. .*check its disk.* run: pnpm factory:secrets/);
    expect(!existsSync(join(home, "data"))).toBeTruthy();
    expect((await run("secrets")).status).toBe(0);
    checkFolders(home);
  });

  // A folder that someone else can open needs the owner's attention even during the first start.
  it("up leaves wrong permissions alone", async () => {
    for (const name of ["", "runner"]) {
      const { home, up } = machine();
      const path = join(home, name);
      mkdirSync(path, { recursive: true, mode: 0o700 });
      chmodSync(path, 0o755);
      expect((await up()).includes(`other users can open ${path}. Run: chmod 700`)).toBeTruthy();
      expect(lstatSync(path).mode & 0o7777).toBe(0o755);
    }
  });

  // A file at a folder's path may contain data the owner needs to keep.
  it("up leaves files in place", async () => {
    for (const name of ["", "logins"]) {
      const { home, up } = machine();
      if (name) mkdirSync(home, { mode: 0o700 });
      const file = join(home, name);
      writeFileSync(file, "keep");
      expect((await up()).includes(`${file} must be a real folder, not a link or a file`)).toBeTruthy();
      expect(lstatSync(file).isFile()).toBeTruthy();
    }
  });

  // Following a link could put private files elsewhere, even if its target does not exist yet.
  it("up refuses linked homes and folders without touching their targets", async () => {
    for (const name of ["", "secrets"]) {
      for (const dangling of [false, true]) {
        const { home, env, up } = machine();
        const target = join(env.HOME, "target");
        if (!dangling) mkdirSync(target, { mode: 0o700 });
        if (name) mkdirSync(home, { mode: 0o700 });
        const link = join(home, name);
        symlinkSync(target, link);
        expect(await up()).toMatch(/must be a real folder, not a link or a file/);
        expect(readlinkSync(link)).toBe(target);
        if (dangling) expect(!existsSync(target)).toBeTruthy();
        else expect(readdirSync(target)).toStrictEqual([]);
      }
    }
  });

  // Hold the winner in its Git check until the other start has tried the same lock.
  it("two first starts share the new home and only one gets past the lock", async () => {
    const { home, env } = machine();
    const entered = Promise.withResolvers<void>();
    const done = Promise.withResolvers<void>();
    const winner = startCommand(["up"], env, {
      ...offline,
      firstProject: async () => {
        entered.resolve();
        await done.promise;
        return "There is no project file yet.";
      },
    });
    await entered.promise;
    try {
      expect((await startCommand(["up"], env)).stderr).toMatch(/Another start of the factory runs/);
    } finally {
      done.resolve();
    }
    expect((await winner).stderr).toMatch(/can't start yet/);
    checkFolders(home);
  });

  // A probe, restart or update cannot tell whether an absent installation is intentional.
  it("only a regular start creates the home", async () => {
    const { home, run } = machine();
    for (const args of [["check"], ["resume"], ["resume", "--maintenance"], ["up", "--after-update"], ["recovery"]]) {
      const result = await run(...args);
      expect(result.status, result.stderr).toBe(args.includes("--maintenance") ? 0 : 1);
      expect(!existsSync(home), args.join(" ")).toBeTruthy();
    }
  });

  // Private files must never end up in the checkout.
  it("up refuses a home inside the repository before creating it", async () => {
    const { home, up } = machine(import.meta.dirname);
    expect(await up()).toMatch(/inside the repository/);
    expect(!existsSync(home)).toBeTruthy();
  });
});

afterEach(async () => {
  const errors: unknown[] = [];
  for (const cleanup of testCleanups.splice(0).reverse()) {
    try {
      await cleanup();
    } catch (error) {
      errors.push(error);
    }
  }
  if (errors.length) throw new AggregateError(errors, "Test cleanup failed");
});
