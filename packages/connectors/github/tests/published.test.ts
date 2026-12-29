import { afterEach, describe, expect, it } from "bun:test";
import { mkdirSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type GitExec, publishedTexts } from "@acharapakha/factory-connectors/github";

const testCleanups: (() => unknown)[] = [];
function registerTestCleanup(cleanup: () => unknown): void {
  testCleanups.push(cleanup);
}

function repository(commits: readonly string[], names: readonly string[] = [], patch: readonly string[] = []) {
  const root = mkdtempSync(join(tmpdir(), "github-published-"));
  registerTestCleanup(() => rmSync(root, { recursive: true, force: true }));
  mkdirSync(join(root, "objects"));
  const baseSha = "a".repeat(40);
  const ids = commits.map((_, index) => String(index + 1).repeat(40));
  const headSha = ids.at(-1);
  if (!headSha) expect.unreachable();
  const execute: GitExec = async ({ args, env, input, onOutput }) => {
    if (args[0] === "init") return { code: 0, stdout: "" };
    expect(env.GIT_OBJECT_DIRECTORY).toBe(join(root, "objects"));
    const output = (text: string) => onOutput?.(Buffer.from(text));
    if (args.includes("rev-list")) {
      if (!args.includes(`${baseSha}..${headSha}`)) return { code: 128, stdout: "" };
      for (const [index, id] of ids.entries()) output(`${id} ${ids[index - 1] ?? baseSha}\n`);
    } else if (args.includes("--batch")) {
      expect(input).toBe(`${ids.join("\n")}\n`);
      for (const [index, raw] of commits.entries()) output(`${ids[index]} commit ${Buffer.byteLength(raw)}\n${raw}\n`);
    } else if (args.includes("--name-only")) {
      if (names.length) output(`${names.join("\0")}\0`);
    } else if (args.includes("--patch")) {
      for (const chunk of patch) output(chunk);
    } else expect.unreachable(args.join(" "));
    return { code: 0, stdout: "" };
  };
  return { range: { mirrorPath: root, baseSha, headSha }, execute };
}

describe("published", () => {
  // Why: Git pushes the bytes as they are, and a host may show them as the declared encoding says. Each can name the ticket.
  it("a message is read as it is stored, and also as its declared encoding says", async () => {
    const { range, execute } = repository([
      "encoding SHIFT_JIS\n\nfix \u2014EX-12\n",
      "encoding x-unheard-of\n\nother\n",
    ]);
    const read = await publishedTexts(range, execute);
    if (!read.ok) expect.unreachable(JSON.stringify(read));
    const [first, second] = read.value.commits;
    if (first?.message !== "fix \u2014EX-12") expect.unreachable();
    if (first?.declared?.encoding !== "SHIFT_JIS") expect.unreachable();
    expect(first?.declared?.text ?? "").toMatch(/^fix .*X-12$/);
    expect(first?.declared?.text).not.toBe(first?.message);
    expect([second?.message, second?.declared]).toStrictEqual(["other", { encoding: "x-unheard-of", text: null }]);
  });

  // Why: only a line feed ends a header for Git and for a host. A stray return must not hide what they decode the message by.
  it("a carriage return in another header doesn't hide the declared encoding", async () => {
    const { range, execute } = repository(["note a\rencoding UTF-8\nencoding ISO-8859-1\n\n\u00e9EX-12"]);
    const read = await publishedTexts(range, execute);
    if (!read.ok) expect.unreachable(JSON.stringify(read));
    expect(read.value.commits.map(({ message, declared }) => [message, declared])).toStrictEqual([
      ["\u00e9EX-12", { encoding: "ISO-8859-1", text: "\u00c3\u00a9EX-12" }],
    ]);
  });

  // Why: the owner reads these names. A name that Git wrote with escapes, or an old one left out, would mislead them.
  it("old names and names with special characters are told as they are", async () => {
    const odd = 'tab\there "quoted" \u00e9 back\\slash.txt';
    const { range, execute } = repository(
      ["\n\nchange\n"],
      ["after.txt", "before.txt", "gone.txt", odd],
      ['+++ "tab\\there \\"quoted\\" \\303\\251 back\\\\slash.txt"\n@@ -0,0 +1 @@\n+odd\n'],
    );
    const read = await publishedTexts(range, execute);
    if (!read.ok) expect.unreachable(JSON.stringify(read));
    expect([...read.value.names].sort()).toStrictEqual(["after.txt", "before.txt", "gone.txt", odd].sort());
    expect(read.value.added.find(({ text }) => text === "odd")?.path).toStrictEqual(odd);
    expect(readdirSync(range.mirrorPath)).toStrictEqual(["objects"]);
  });

  // Why: the check of a finished change lets a large file go, so the approval must not wait for ever for its old bytes.
  it("the size of what is removed doesn't matter", async () => {
    const megabyte = "\0".repeat(1024 * 1024);
    const removed = Array<string>(17).fill(megabyte);
    const lines = `-${"x".repeat(99)}\n`.repeat(1000);
    const { range, execute } = repository(
      ["\n\nless\n"],
      ["zero.bin", "lines.txt"],
      [
        "--- zero.bin\n+++ /dev/null\n@@ -1 +0,0 @@\n-",
        ...removed,
        "\n--- lines.txt\n+++ lines.txt\n@@ -1,180000 +1 @@\n",
        ...Array<string>(180).fill(lines),
        "+short\n",
      ],
    );
    const read = await publishedTexts(range, execute);
    if (!read.ok) expect.unreachable(JSON.stringify(read));
    expect(read.value.added).toStrictEqual([{ path: "lines.txt", text: "short" }]);
  });

  // Why: an unreadable or cut answer must never look like a change that says nothing.
  it("what can't be read whole is an error", async () => {
    const lines = `+${"x".repeat(99)}\n`.repeat(1000);
    const { range, execute } = repository(
      ["\n\nlarge\n"],
      ["large.txt"],
      ["+++ large.txt\n@@ -0,0 +1,200000 @@\n", ...Array<string>(200).fill(lines)],
    );
    if ((await publishedTexts(range, execute)).ok !== false) expect.unreachable();
    if ((await publishedTexts({ ...range, headSha: "f".repeat(40) }, execute)).ok !== false) expect.unreachable();
    if ((await publishedTexts({ ...range, mirrorPath: join(range.mirrorPath, "none") }, execute)).ok !== false)
      expect.unreachable();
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
