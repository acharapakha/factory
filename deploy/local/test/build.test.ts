import { afterEach, describe, expect, it, mock, spyOn } from "bun:test";
import {
  chmodSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { GITLEAKS } from "../../../packages/platform/scan/src/pin.ts";
import { readBuild, readInstalledRelease, recordReleaseVersion, sameBuild, writeBuild } from "../build.ts";
import { offline, startCommand } from "./start-command.ts";

const testCleanups: (() => unknown)[] = [];
function registerTestCleanup(cleanup: () => unknown): void {
  testCleanups.push(cleanup);
}

const commit = "a".repeat(40);
const clean = { commit, build: commit.slice(0, 12) };

function folder() {
  const HOME = realpathSync(mkdtempSync(join(tmpdir(), "factory-build-")));
  registerTestCleanup(() => rmSync(HOME, { recursive: true, force: true }));
  const root = join(HOME, "release");
  const file = (name: string) => join(root, name);
  const put = (name: string, text = "") => {
    mkdirSync(dirname(file(name)), { recursive: true });
    writeFileSync(file(name), text);
  };
  const env = { HOME, PATH: process.env.PATH };
  const read = () => readBuild(env, root, async () => undefined);
  return { HOME, root, file, put, read, env };
}

describe("build", () => {
  afterEach(() => {
    mock.restore();
  });

  // Why: an open ticket must keep its build name when the same files are installed without Git.
  it("a clean checkout and its release agree, and only the release ignores the parent repository", async () => {
    const { HOME, root, file, put, env } = folder();
    put(".git/HEAD", commit);
    const read = () =>
      readBuild(env, root, async (command, args, settings, raw) => {
        expect(command).toBe("git");
        expect(args.slice(0, 2)).toStrictEqual(["-C", root]);
        if (args[2] === "rev-parse") return settings.GIT_CEILING_DIRECTORIES && statHead() ? commit : undefined;
        if (args[2] === "ls-files") {
          expect(raw).toBe(true);
          try {
            readFileSync(file("build.json"));
            return "build.json\0";
          } catch {
            return "";
          }
        }
        expect(args.slice(2)).toStrictEqual(["diff", "HEAD"]);
        return "";
      });
    const statHead = () => {
      try {
        return readFileSync(file(".git/HEAD"), "utf8") === commit;
      } catch {
        return false;
      }
    };
    const checkout = await read();
    if (!checkout) expect.unreachable();
    expect(checkout.build).toBe(checkout.commit.slice(0, 12));
    writeBuild(root, checkout.commit);
    expect((await read())?.build ?? "").toMatch(/^[0-9a-f]{12}-[0-9a-f]{12}$/);
    renameSync(file(".git"), join(HOME, "history"));
    expect(await read()).toStrictEqual(checkout);
    renameSync(join(HOME, "history"), join(HOME, ".git"));
    expect(await read()).toStrictEqual(checkout);
    mkdirSync(file(".git"));
    expect(await read()).toBe(undefined);
    rmSync(file(".git"), { recursive: true });
    writeFileSync(file("build.json"), "{");
    await expect(read).rejects.toThrow(/build\.json/);
  });

  // Why: even identical bytes can run differently when the executable bit or a link changes.
  it("the first changed, missing or added file is named", async () => {
    const { root, file, put, read } = folder();
    put("src/main.ts", "target");
    put("target", "target");
    symlinkSync("target", file("alias"));
    writeBuild(root, commit);
    expect(await read()).toStrictEqual(clean);
    put("src/main.ts", "edit");
    put("z.log");
    await expect(read).rejects.toThrow(/src\/main\.ts.*changed/);
    put("src/main.ts", "target");
    chmodSync(file("src/main.ts"), 0o755);
    await expect(read).rejects.toThrow(/src\/main\.ts.*changed/);
    rmSync(file("src/main.ts"));
    await expect(read).rejects.toThrow(/src\/main\.ts.*missing/);
    symlinkSync("target", file("src/main.ts"));
    await expect(read).rejects.toThrow(/src\/main\.ts.*changed/);
    rmSync(file("src/main.ts"));
    put("src/main.ts", "target");
    await expect(read).rejects.toThrow(/z\.log.*added/);
    rmSync(file("alias"));
    symlinkSync("src/main.ts", file("alias"));
    await expect(read).rejects.toThrow(/alias.*changed/);
  });

  // Why: the same bytes outside the installation must never satisfy a manifest entry.
  it("build.json cannot send the check outside the release or through a link", async () => {
    const { HOME, root, file, put, read } = folder();
    put("src/main.ts");
    writeBuild(root, commit);
    const build = readFileSync(file("build.json"), "utf8");
    renameSync(file("src"), join(HOME, "outside"));
    symlinkSync("../outside", file("src"));
    await expect(read).rejects.toThrow(/src.*changed/);
    rmSync(file("src"));
    for (const path of ["../outside/main.ts", join(HOME, "outside/main.ts")]) {
      put("build.json", build.replace("src/main.ts", path));
      await expect(read).rejects.toThrow(/build\.json/);
    }
    renameSync(join(HOME, "outside"), file("src"));
    for (const change of [{ version: 3 }, { commit: clean.build }, { files: [] }]) {
      put("build.json", JSON.stringify({ ...JSON.parse(build), ...change }));
      await expect(read).rejects.toThrow(/build\.json/);
    }
    const { archive: _, ...legacy } = JSON.parse(build);
    put("build.json", JSON.stringify({ ...legacy, version: 1 }));
    expect(await read()).toStrictEqual(clean);
    renameSync(file("build.json"), join(HOME, "manifest"));
    symlinkSync("../manifest", file("build.json"));
    await expect(read).rejects.toThrow(/build\.json/);
  });

  // Why: an ordinary start leaves Compose settings and scanner downloads beside the code.
  it("only the local settings, pinned scanner files and Finder metadata are exempt", async () => {
    const { root, file, put, read } = folder();
    put("code");
    writeBuild(root, commit);
    const cache = `packages/platform/scan/.cache/gitleaks-${GITLEAKS.version}`;
    put("deploy/local/.env");
    put("deploy/local/overlay.yaml");
    put(`${cache}/.fetch-abc/archive`);
    put("deploy/.DS_Store");
    put(".DS_Store");
    put(`${cache}/gitleaks`);
    put(`${cache}/${GITLEAKS.targets["darwin-arm64"].archive}`);
    expect(await read()).toStrictEqual(clean);
    put(`${cache}/extra`);
    await expect(read).rejects.toThrow(/extra.*added/);
    rmSync(file(cache), { recursive: true });
    symlinkSync("elsewhere", file(cache));
    await expect(read).rejects.toThrow(/gitleaks-.*added/);
  });

  // Why: a running factory asks again before each change of a project. An edit must read as another build, not as a
  // failure of the step that asked.
  it("an edited release is another build", async () => {
    const { root, file, put, env } = folder();
    put("code");
    writeBuild(root, commit);
    const said = spyOn(console, "error").mockImplementation(() => {});
    expect(await sameBuild(env, clean, root)).toBe(true);
    expect(await sameBuild(env, { ...clean, commit: "b".repeat(40) }, root)).toBe(false);
    expect(said.mock.calls.length).toBe(0);
    writeFileSync(file("code"), "edited");
    expect(await sameBuild(env, clean, root)).toBe(false);
    expect(String(said.mock.calls[0])).toMatch(/code changed/);
  });

  // Why: a different installation or a redirected workspace link can load different code.
  it("the installed lock, package names and workspace links count together", async () => {
    const { root, file, put, read } = folder();
    const lock = "node_modules/.pnpm/lock.yaml";
    const link = file("apps/api/node_modules/@scope/lib");
    put(lock, "first");
    mkdirSync(dirname(link), { recursive: true });
    symlinkSync("first", link);
    writeBuild(root, commit);
    expect(await read()).toStrictEqual(clean);
    put("node_modules/.pnpm-workspace-state-v1.json");
    expect(await read()).toStrictEqual(clean);
    put(lock, "second");
    await expect(read).rejects.toThrow(/node_modules.*changed/);
    put(lock, "first");
    mkdirSync(file("node_modules/.pnpm/extra@1"));
    await expect(read).rejects.toThrow(/node_modules.*changed/);
    rmSync(file("node_modules/.pnpm/extra@1"), { recursive: true });
    rmSync(link);
    symlinkSync("second", link);
    await expect(read).rejects.toThrow(/node_modules.*changed/);
  });

  // Why: the operator needs the offending filename from up itself, even without Git or a running stack.
  it("up refuses a changed release by name", async () => {
    const { HOME, root, put } = folder();
    put("entry.ts");
    writeBuild(root, commit);
    put("entry.ts", "edited");
    const result = await startCommand(["up"], { HOME, PATH: HOME }, { ...offline, repository: root });
    expect(result.status, result.stderr).toBe(1);
    expect(result.stderr).toMatch(/entry\.ts.*changed/);
  });

  // Why: an installed release archive carries its version in build.json and must verify integrity before reporting it.
  it("records and verifies the packaged release version and rejects checkouts or malformed versions", async () => {
    const { root, file, put } = folder();
    put("entry.ts", "export {};\n");
    expect(() => readInstalledRelease(root)).toThrow(/not an unpacked release/);

    writeBuild(root, commit);
    expect(() => readInstalledRelease(root)).toThrow(/no version in build\.json/);
    for (const bad of ["", "-1.0.0", "1.2.3\nbad", "1.2.3/bad", "1.2.3 bad"]) {
      expect(() => recordReleaseVersion(root, bad)).toThrow(/Invalid release version/);
    }

    recordReleaseVersion(root, "1.2.3-rc.1+4");
    expect(readInstalledRelease(root)).toStrictEqual({
      version: "1.2.3-rc.1+4",
      commit,
      build: commit.slice(0, 12),
    });
    expect(await readBuild({}, root, async () => undefined)).toStrictEqual({
      commit,
      build: commit.slice(0, 12),
      release: "1.2.3-rc.1+4",
    });

    const recorded = JSON.parse(readFileSync(file("build.json"), "utf8"));
    for (const invalid of [
      { ...recorded, release: "" },
      { ...recorded, release: 123 },
      { ...recorded, extra: true },
      { version: 1, release: "1.2.3", commit, files: recorded.files, modules: recorded.modules },
    ]) {
      put("build.json", JSON.stringify(invalid));
      expect(() => readInstalledRelease(root)).toThrow(/build\.json/);
    }

    put("build.json", `${JSON.stringify(recorded, null, 2)}\n`);
    mkdirSync(file(".git"));
    expect(() => readInstalledRelease(root)).toThrow(/not an unpacked release/);
    rmSync(file(".git"), { recursive: true });
    put("entry.ts", "changed\n");
    expect(() => readInstalledRelease(root)).toThrow(/entry\.ts.*changed/);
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
