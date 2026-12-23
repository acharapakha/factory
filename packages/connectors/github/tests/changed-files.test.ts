import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type TestContext, test } from "node:test";
import { changedFiles } from "@acharapakha/factory-connectors/github";

function repository(t: TestContext, format: "sha1" | "sha256") {
  const root = mkdtempSync(join(tmpdir(), "github-changed-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const git = (...args: string[]) =>
    execFileSync("git", ["-c", "user.name=Tester", "-c", "user.email=test@example.com", ...args], {
      cwd: root,
      env: { PATH: process.env.PATH, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1" },
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
  git("init", "--template=", "-b", "main", `--object-format=${format}`);
  const commit = () => {
    git("add", "--all");
    git("commit", "-m", "change");
    return git("rev-parse", "HEAD");
  };
  return { root, commit };
}

// Why: the rules judge by these names and texts. A side that is left out without a trace would look like no change.
test("every changed file is listed, with both texts where they are wanted and can be read", async (t) => {
  for (const format of ["sha1", "sha256"] as const) {
    const { root, commit } = repository(t, format);
    const at = (name: string) => join(root, name);
    mkdirSync(at("want"));
    writeFileSync(at("want/changed é\n.txt"), "old");
    writeFileSync(at("want/moved.txt"), "same");
    writeFileSync(at("want/linked.txt"), "text");
    writeFileSync(at("want/kept.txt"), "kept");
    writeFileSync(at("other.txt"), "old");
    // Attributes of the change must not alter what is read.
    writeFileSync(at(".gitattributes"), "* -diff filter=other\n");
    const base = commit();
    writeFileSync(at("want/changed é\n.txt"), "new\r\n");
    rmSync(at("want/moved.txt"));
    writeFileSync(at("want/moved-here.txt"), "same");
    rmSync(at("want/linked.txt"));
    symlinkSync("elsewhere", at("want/linked.txt"));
    writeFileSync(at("want/binary"), Buffer.from([0xff, 0xfe, 0]));
    writeFileSync(at("want/large"), "x".repeat(4 * 1024 * 1024 + 1));
    writeFileSync(at("other.txt"), "new");
    const head = commit();
    const wanted = (path: string) => path.startsWith("want/");
    const read = await changedFiles({ mirrorPath: root, baseSha: base, headSha: head }, wanted);
    assert.ok(read.ok, JSON.stringify(read));
    assert.deepEqual(
      new Map(read.value.map(({ path, ...file }) => [path, file])),
      new Map<string, object>([
        ["other.txt", { change: "changed" }],
        ["want/binary", { change: "added" }],
        ["want/changed é\n.txt", { change: "changed", before: "old", after: "new\r\n" }],
        ["want/large", { change: "added" }],
        ["want/linked.txt", { change: "changed", before: "text" }],
        ["want/moved-here.txt", { change: "added", after: "same" }],
        ["want/moved.txt", { change: "removed", before: "same" }],
      ]),
    );
    const same = await changedFiles({ mirrorPath: root, baseSha: head, headSha: head }, wanted);
    assert.deepEqual(same, { ok: true, value: [] });
    const unknown = await changedFiles({ mirrorPath: root, baseSha: base, headSha: "1".repeat(head.length) }, wanted);
    assert.equal(unknown.ok, false);
  }
});
