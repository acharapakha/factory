import { expect, onTestFinished, test } from "bun:test";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { publishedTexts } from "@acharapakha/factory-connectors/github";

function repository(format: "sha1" | "sha256" = "sha1") {
  const root = mkdtempSync(join(tmpdir(), "github-published-"));
  onTestFinished(() => rmSync(root, { recursive: true, force: true }));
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
test("every commit's message, file names and added lines are read, also what a later commit removed", async () => {
  for (const format of ["sha1", "sha256"] as const) {
    const { root, git, commit } = repository(format);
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
    git("merge", "-q", "--no-ff", "--no-commit", "side");
    writeFileSync(join(root, "side.txt"), "from the side\nonly in the merge\n");
    git("commit", "-q", "--all", "-m", "Merge");
    const head = git("rev-parse", "HEAD");

    const read = await publishedTexts({ mirrorPath: root, baseSha: base, headSha: head });
    if (!read.ok) expect.unreachable(JSON.stringify(read));
    const { commits, names, added } = read.value;
    const messages = new Map(commits.map(({ id, message }) => [id, message]));
    expect([first, second, side, head].map((id) => messages.get(id))).toStrictEqual([
      "First\n\nWith a body",
      "Second",
      "Side",
      "Merge",
    ]);
    if (commits.length !== 4) expect.unreachable();
    if (commits.at(-1)?.id !== head) expect.unreachable();
    expect([...names].sort()).toStrictEqual(["data.bin", "draft one.txt", "old.txt", "side.txt"]);
    const of = (path: string) => added.filter((entry) => entry.path === path).flatMap(({ text }) => text.split("\n"));
    expect(of("draft one.txt")).toStrictEqual(["a draft", "++ b/looks-like-a-header", "@@ -1 +1 @@"]);
    expect(of("data.bin").join()).toMatch(/in binary/);
    expect(of("old.txt")).toStrictEqual([]);
    if (!of("side.txt").includes("from the side")) expect.unreachable();
    if (!of("side.txt").includes("only in the merge")) expect.unreachable();
  }
});

// Why: Git pushes the bytes as they are, and a host may show them as the declared encoding says. Each can name the ticket.
test("a message is read as it is stored, and also as its declared encoding says", async () => {
  const { root, git, commit } = repository();
  const base = commit("root", {});
  git("-c", "i18n.commitEncoding=SHIFT_JIS", "commit", "--allow-empty", "-m", "fix \u2014EX-12");
  git("-c", "i18n.commitEncoding=x-unheard-of", "commit", "--allow-empty", "-m", "other");
  const read = await publishedTexts({ mirrorPath: root, baseSha: base, headSha: git("rev-parse", "HEAD") });
  if (!read.ok) expect.unreachable(JSON.stringify(read));
  const [first, second] = read.value.commits;
  if (first?.message !== "fix \u2014EX-12") expect.unreachable();
  if (first?.declared?.encoding !== "SHIFT_JIS") expect.unreachable();
  expect(first?.declared?.text ?? "").toMatch(/^fix .*X-12$/);
  expect(first?.declared?.text).not.toBe(first?.message);
  expect([second?.message, second?.declared]).toStrictEqual(["other", { encoding: "x-unheard-of", text: null }]);
});

// Why: only a line feed ends a header for Git and for a host. A stray return must not hide what they decode the message by.
test("a carriage return in another header doesn't hide the declared encoding", async () => {
  const { root, git, commit } = repository();
  const base = commit("root", {});
  const headers = ["author", "committer"].map((role) => `${role} Tester <test@example.com> 0 +0000`);
  const raw = join(root, ".git", "raw-commit");
  writeFileSync(
    raw,
    [
      `tree ${git("rev-parse", "HEAD^{tree}")}`,
      `parent ${base}`,
      ...headers,
      "note a\rencoding UTF-8",
      "encoding ISO-8859-1",
      "",
      "\u00e9EX-12",
    ].join("\n"),
  );
  const head = git("hash-object", "-t", "commit", "-w", "--literally", raw);
  const read = await publishedTexts({ mirrorPath: root, baseSha: base, headSha: head });
  if (!read.ok) expect.unreachable(JSON.stringify(read));
  expect(read.value.commits.map(({ message, declared }) => [message, declared])).toStrictEqual([
    ["\u00e9EX-12", { encoding: "ISO-8859-1", text: "\u00c3\u00a9EX-12" }],
  ]);
});

// Why: the owner reads these names. A name that Git wrote with escapes, or an old one left out, would mislead them.
test("old names and names with special characters are told as they are", async () => {
  const { root, git, commit } = repository();
  const odd = 'tab\there "quoted" \u00e9 back\\slash.txt';
  const base = commit("root", { "gone.txt": "gone\n", "before.txt": "same\n" });
  const head = commit("change", { "gone.txt": null, "before.txt": null, "after.txt": "same\n", [odd]: "odd\n" });
  const read = await publishedTexts({ mirrorPath: root, baseSha: base, headSha: head });
  if (!read.ok) expect.unreachable(JSON.stringify(read));
  expect([...read.value.names].sort()).toStrictEqual(["after.txt", "before.txt", "gone.txt", odd].sort());
  expect(read.value.added.find(({ text }) => text === "odd")?.path).toStrictEqual(odd);
  expect(git("status", "--short")).toBe("");
});

// Why: the check of a finished change lets a large file go, so the approval must not wait for ever for its old bytes.
test("the size of what is removed doesn't matter", async () => {
  const { root, commit } = repository();
  const large = Buffer.alloc(17 * 1024 * 1024);
  const base = commit("root", { "zero.bin": large, "lines.txt": `${"x".repeat(99)}\n`.repeat(180_000) });
  const head = commit("less", { "zero.bin": null, "lines.txt": "short\n" });
  const read = await publishedTexts({ mirrorPath: root, baseSha: base, headSha: head });
  if (!read.ok) expect.unreachable(JSON.stringify(read));
  expect(read.value.added).toStrictEqual([{ path: "lines.txt", text: "short" }]);
});

// Why: an unreadable or cut answer must never look like a change that says nothing.
test("what can't be read whole is an error", async () => {
  const { root, commit } = repository();
  const base = commit("root", {});
  const head = commit("large", { "large.txt": `${"x".repeat(99)}\n`.repeat(200_000) });
  const asked = { mirrorPath: root, baseSha: base, headSha: head };
  if ((await publishedTexts(asked)).ok !== false) expect.unreachable();
  if ((await publishedTexts({ ...asked, headSha: "f".repeat(40) })).ok !== false) expect.unreachable();
  if ((await publishedTexts({ ...asked, mirrorPath: join(root, "none") })).ok !== false) expect.unreachable();
});

test("a joined push shows what its earlier commits published and excludes main's files and lines", async () => {
  const { root, git, commit } = repository();
  const start = commit("start", {});
  const first = commit("first", { ours: "change\n", removed: "secret\n" });
  git("rm", "-q", "removed");
  const pushed = commit("work", {});
  git("checkout", "-qb", "target", start);
  const baseSha = commit("others", { theirs: "main only\n" });
  const tree = git("merge-tree", "--write-tree", pushed, baseSha);
  const headSha = git("commit-tree", tree, "-p", pushed, "-p", baseSha, "-m", "Join");
  const read = await publishedTexts({ mirrorPath: root, headSha, baseSha, joins: [headSha] });
  if (!read.ok) expect.unreachable();
  expect(read.value.commits.map(({ id }) => id)).toStrictEqual([first, pushed, headSha]);
  expect(read.value.names).toStrictEqual(["ours", "removed"]);
  expect(read.value.added).toStrictEqual([
    { path: "ours", text: "change\nchange" },
    { path: "removed", text: "secret" },
  ]);

  // A later push goes on top of that join, after main moved again.
  git("checkout", "-q", baseSha);
  const later = commit("more", { newer: "main only\n" });
  const next = git("merge-tree", "--write-tree", headSha, later);
  const again = git("commit-tree", next, "-p", headSha, "-p", later, "-m", "Join");
  const both = await publishedTexts({ mirrorPath: root, headSha: again, baseSha: later, joins: [headSha, again] });
  if (!both.ok) expect.unreachable();
  expect(both.value.names).toStrictEqual(["ours", "removed"]);
});
