import assert from "node:assert/strict";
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
import { type TestContext, test } from "node:test";
import { readBuild } from "../deploy/local/build.ts";
import { stageRelease } from "./stage-release.ts";

function fixture(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), "stage-release-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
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

test("stages the commit and records the installed release", async (t) => {
  const { checkout, release, git } = fixture(t);
  const commit = git("rev-parse", "HEAD");

  stageRelease(release, {
    checkout,
    install(folder) {
      assert.equal(folder, release);
      assert.deepEqual(readdirSync(folder), ["tracked.txt"]);
      assert.equal(readFileSync(join(folder, "tracked.txt"), "utf8"), "committed\n");
      mkdirSync(join(folder, "node_modules"));
      writeFileSync(join(folder, "node_modules", "installed"), "");
    },
  });

  assert.deepEqual(readdirSync(release).sort(), ["build.json", "node_modules", "tracked.txt"]);
  assert.deepEqual(await readBuild(process.env, release), { commit, build: commit.slice(0, 12) });
});

test("exports committed files verbatim despite archive and conversion attributes", (t) => {
  const { checkout, release, git } = fixture(t);
  writeFileSync(join(checkout, ".gitattributes"), "tracked.txt export-subst eol=crlf\n.gitattributes export-ignore\n");
  writeFileSync(join(checkout, "tracked.txt"), "$Format:%H$\n");
  chmodSync(join(checkout, "tracked.txt"), 0o755);
  symlinkSync("tracked.txt", join(checkout, "tracked-link"));
  git("add", ".gitattributes", "tracked.txt", "tracked-link");
  git("commit", "-m", "Set archive attributes");

  stageRelease(release, { checkout, install: () => {} });

  assert.deepEqual(readdirSync(release).sort(), [".gitattributes", "build.json", "tracked-link", "tracked.txt"]);
  assert.equal(readFileSync(join(release, "tracked.txt"), "utf8"), "$Format:%H$\n");
  assert.ok(statSync(join(release, "tracked.txt")).mode & 0o100);
  assert.equal(readlinkSync(join(release, "tracked-link")), "tracked.txt");
});

test("refuses a destination with content", (t) => {
  const { checkout, release } = fixture(t);
  const existing = join(release, ".keep");
  writeFileSync(existing, "keep\n");
  assert.throws(() => stageRelease(release, { checkout, install: () => assert.fail("installed") }), /not empty/i);
  assert.deepEqual(readdirSync(release), [".keep"]);
  assert.equal(readFileSync(existing, "utf8"), "keep\n");
});

test("refuses both unstaged and staged changes", (t) => {
  const { checkout, release, git } = fixture(t);
  const options = { checkout, install: () => assert.fail("installed") };
  writeFileSync(join(checkout, "tracked.txt"), "changed\n");
  assert.throws(() => stageRelease(release, options), /uncommitted changes/i);
  git("add", "tracked.txt");
  assert.equal(git("diff", "--name-only"), "");
  assert.equal(git("diff", "--cached", "--name-only"), "tracked.txt");
  assert.throws(() => stageRelease(release, options), /uncommitted changes/i);
  assert.deepEqual(readdirSync(release), []);
});

test("leaves the release without a manifest when installation fails", (t) => {
  const { checkout, release } = fixture(t);
  assert.throws(
    () =>
      stageRelease(release, {
        checkout,
        install: () => {
          throw new Error("Install failed");
        },
      }),
    /Install failed/,
  );
  assert.deepEqual(readdirSync(release), ["tracked.txt"]);
});
