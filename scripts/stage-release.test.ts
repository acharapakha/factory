import { expect, onTestFinished, test } from "bun:test";
import { execFileSync } from "node:child_process";
import {
  chmodSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  readlinkSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { readBuild } from "../deploy/local/build.ts";
import { stageRelease } from "./stage-release.ts";

function fixture() {
  const root = mkdtempSync(join(tmpdir(), "stage-release-"));
  onTestFinished(() => rmSync(root, { recursive: true, force: true }));
  const checkout = join(root, "checkout");
  const release = join(root, "release");
  mkdirSync(checkout);
  mkdirSync(release);
  const git = (...args: string[]) =>
    execFileSync("git", args, { cwd: checkout, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
  git("init");
  git("config", "user.name", "Release Test");
  git("config", "user.email", "release@example.test");
  git("config", "commit.gpgsign", "false");
  writeFileSync(join(checkout, "tracked.txt"), "committed\n");
  git("add", "tracked.txt");
  git("commit", "-m", "Add tracked file");
  writeFileSync(join(checkout, ".git", "info", "exclude"), ".env\n");
  writeFileSync(join(checkout, ".env"), "LOCAL_ONLY=example\n");
  writeFileSync(join(checkout, "untracked.txt"), "untracked\n");
  return { checkout, release, git };
}

test("stages the commit and records the installed release", async () => {
  const { checkout, release, git } = fixture();
  const commit = git("rev-parse", "HEAD");

  stageRelease(release, {
    checkout,
    install(folder) {
      expect(folder).toBe(release);
      expect(readdirSync(folder)).toStrictEqual(["tracked.txt"]);
      expect(readFileSync(join(folder, "tracked.txt"), "utf8")).toBe("committed\n");
      mkdirSync(join(folder, "node_modules"));
      writeFileSync(join(folder, "node_modules", "installed"), "");
    },
  });

  expect(readdirSync(release).sort()).toStrictEqual(["build.json", "node_modules", "tracked.txt"]);
  expect(await readBuild(process.env, release)).toStrictEqual({ commit, build: commit.slice(0, 12) });
});

test("exports committed files verbatim despite archive and conversion attributes", () => {
  const { checkout, release, git } = fixture();
  writeFileSync(join(checkout, ".gitattributes"), "tracked.txt export-subst eol=crlf\n.gitattributes export-ignore\n");
  writeFileSync(join(checkout, "tracked.txt"), "$Format:%H$\n");
  chmodSync(join(checkout, "tracked.txt"), 0o755);
  symlinkSync("tracked.txt", join(checkout, "tracked-link"));
  git("add", ".gitattributes", "tracked.txt", "tracked-link");
  git("commit", "-m", "Set archive attributes");

  stageRelease(release, { checkout, install: () => {} });

  expect(readdirSync(release).sort()).toStrictEqual([".gitattributes", "build.json", "tracked-link", "tracked.txt"]);
  expect(readFileSync(join(release, "tracked.txt"), "utf8")).toBe("$Format:%H$\n");
  expect(statSync(join(release, "tracked.txt")).mode & 0o100).toBeTruthy();
  expect(readlinkSync(join(release, "tracked-link"))).toBe("tracked.txt");
});

test("refuses a destination with content", () => {
  const { checkout, release } = fixture();
  const existing = join(release, ".keep");
  writeFileSync(existing, "keep\n");
  expect(() => stageRelease(release, { checkout, install: () => expect.unreachable("installed") })).toThrow(
    /not empty/i,
  );
  expect(readdirSync(release)).toStrictEqual([".keep"]);
  expect(readFileSync(existing, "utf8")).toBe("keep\n");
});

test("refuses both unstaged and staged changes", () => {
  const { checkout, release, git } = fixture();
  const options = { checkout, install: () => expect.unreachable("installed") };
  writeFileSync(join(checkout, "tracked.txt"), "changed\n");
  expect(() => stageRelease(release, options)).toThrow(/uncommitted changes/i);
  git("add", "tracked.txt");
  expect(git("diff", "--name-only")).toBe("");
  expect(git("diff", "--cached", "--name-only")).toBe("tracked.txt");
  expect(() => stageRelease(release, options)).toThrow(/uncommitted changes/i);
  expect(readdirSync(release)).toStrictEqual([]);
});

test("leaves the release without a manifest when installation fails", () => {
  const { checkout, release } = fixture();
  expect(() =>
    stageRelease(release, {
      checkout,
      install: () => {
        throw new Error("Install failed");
      },
    }),
  ).toThrow(/Install failed/);
  expect(readdirSync(release)).toStrictEqual(["tracked.txt"]);
});
