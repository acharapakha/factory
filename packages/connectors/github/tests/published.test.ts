import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type TestContext, test } from "node:test";
import { publishedTexts } from "@acharapakha/factory-connectors/github";

function repository(t: TestContext, format: "sha1" | "sha256" = "sha1") {
  const root = mkdtempSync(join(tmpdir(), "github-published-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const identity = ["-c", "user.name=Tester", "-c", "user.email=test@example.com"];
  const git = (...args: string[]) =>
    execFileSync("git", [...identity, ...args], {
      cwd: root,
      env: { PATH: process.env.PATH, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1" },
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
  git("init", "--template=", "-b", "main", `--object-format=${format}`);
  const commit = (message: string, files: Readonly<Record<string, string | Buffer | null>>) => {
    for (const [name, content] of Object.entries(files)) {
      if (content === null) rmSync(join(root, name));
      else writeFileSync(join(root, name), content);
    }
    git("add", "--all");
    git("commit", "--allow-empty", "-m", message);
    return git("rev-parse", "HEAD");
  };
  return { root, git, commit };
}

// Why: a push publishes every commit, so a text that a later commit removed is public, too. The final diff hides it.
test("every commit's message, file names and added lines are read, also what a later commit removed", async (t) => {
  for (const format of ["sha1", "sha256"] as const) {
    const { root, git, commit } = repository(t, format);
    const base = commit("root", { "old.txt": "removed line\nkept\n" });
    const first = commit("First\n\nWith a body", {
      "old.txt": "kept\n",
      "draft one.txt": "a draft\n++ b/looks-like-a-header\n@@ -1 +1 @@\n",
      "data.bin": Buffer.from([0, 1, ...Buffer.from("in binary"), 0, 10]),
    });
    git("checkout", "-q", "-b", "side", base);
    const side = commit("Side", { "side.txt": "from the side\n" });
    git("checkout", "-q", "main");
    const second = commit("Second", { "draft one.txt": null });
    git("merge", "-q", "--no-ff", "-m", "Merge", "side");
    const head = git("rev-parse", "HEAD");

    const read = await publishedTexts({ mirrorPath: root, baseSha: base, headSha: head });
    assert.ok(read.ok, JSON.stringify(read));
    const { commits, names, added } = read.value;
    const messages = new Map(commits.map(({ id, message }) => [id, message]));
    assert.deepEqual(
      [first, second, side, head].map((id) => messages.get(id)),
      ["First\n\nWith a body", "Second", "Side", "Merge"],
    );
    assert.equal(commits.length, 4);
    assert.equal(commits.at(-1)?.id, head);
    assert.deepEqual([...names].sort(), ["data.bin", "draft one.txt", "old.txt", "side.txt"]);
    const of = (path: string) => added.filter((entry) => entry.path === path).flatMap(({ text }) => text.split("\n"));
    assert.deepEqual(of("draft one.txt"), ["a draft", "++ b/looks-like-a-header", "@@ -1 +1 @@"]);
    assert.match(of("data.bin").join(), /in binary/);
    assert.deepEqual(of("old.txt"), []);
    assert.ok(of("side.txt").includes("from the side"));
  }
});

// Why: an unreadable or cut answer must never look like a change that says nothing.
test("what can't be read whole is an error", async (t) => {
  const { root, commit } = repository(t);
  const base = commit("root", {});
  const head = commit("large", { "large.txt": `${"x".repeat(99)}\n`.repeat(200_000) });
  const asked = { mirrorPath: root, baseSha: base, headSha: head };
  assert.equal((await publishedTexts(asked)).ok, false);
  assert.equal((await publishedTexts({ ...asked, headSha: "f".repeat(40) })).ok, false);
  assert.equal((await publishedTexts({ ...asked, mirrorPath: join(root, "none") })).ok, false);
});
