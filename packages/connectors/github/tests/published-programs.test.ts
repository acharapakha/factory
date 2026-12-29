import { afterEach, beforeEach, describe, expect, it, spyOn } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { publishedTexts } from "@acharapakha/factory-connectors/github";
import { standInFor } from "@acharapakha/factory-testkit-processes";

const testCleanups: (() => unknown)[] = [];
function registerTestCleanup(cleanup: () => unknown): void {
  testCleanups.push(cleanup);
}

interface Edit {
  path: string;
  removed?: string[];
  added?: string[];
}

function repository(format: "sha1" | "sha256" = "sha1") {
  const root = mkdtempSync(join(tmpdir(), "github-published-"));
  registerTestCleanup(() => rmSync(root, { recursive: true, force: true }));
  const objects = join(root, ".git", "objects");
  mkdirSync(objects, { recursive: true });
  const commits = new Map<string, { message: string; parents: string[] }>();
  const diffs = new Map<string, Edit[]>();
  const ranges = new Map<string, string[]>();

  function commit(message: string, ...parents: string[]) {
    const id = (commits.size + 1).toString(16).padStart(format === "sha1" ? 40 : 64, "0");
    commits.set(id, { message, parents });
    return id;
  }
  function recordDiff(base: string, head: string, ...edits: Edit[]) {
    diffs.set(`${base}..${head}`, edits);
  }
  function recordRange(base: string, head: string, ...ids: string[]) {
    ranges.set(`${base}..${head}`, ids);
  }
  function getCommit(id: string) {
    const found = commits.get(id);
    if (!found) throw new Error(`Unknown commit: ${id}`);
    return found;
  }

  standInFor({
    git({ args, env, input }) {
      if (args[0] === "init") {
        expect(args).toStrictEqual(["init", "--bare", "--template=", `--object-format=${format}`]);
        return {};
      }
      expect(env.GIT_OBJECT_DIRECTORY).toBe(objects);
      expect(env.GIT_NO_REPLACE_OBJECTS).toBe("1");
      if (args.includes("rev-list")) {
        const ids = ranges.get(args.at(-2) ?? "");
        if (!ids) throw new Error(`Unknown range: ${args.join(" ")}`);
        return { stdout: ids.map((id) => `${[id, ...getCommit(id).parents].join(" ")}\n`).join("") };
      }
      if (args.includes("cat-file") && args.includes("--batch")) {
        return {
          stdout: input
            .trim()
            .split("\n")
            .map((id) => {
              const { message, parents } = getCommit(id);
              const bytes = `tree ${"0".repeat(id.length)}\n${parents.map((parent) => `parent ${parent}\n`).join("")}\n${message}\n`;
              return `${id} commit ${Buffer.byteLength(bytes)}\n${bytes}\n`;
            })
            .join(""),
        };
      }
      const ids = args.filter((arg) => /^[0-9a-f]{40,64}$/.test(arg));
      const pairs =
        args.includes("log") && args.includes("--diff-merges=first-parent")
          ? ids.map((id) => `${getCommit(id).parents[0]}..${id}`)
          : args.includes("diff") && ids.length === 2
            ? [ids.join("..")]
            : [];
      if (pairs.length === 0) throw new Error(`Unexpected Git arguments: ${args.join(" ")}`);
      const edits = pairs.flatMap((pair) => {
        const found = diffs.get(pair);
        if (!found) throw new Error(`Unknown diff: ${pair}`);
        return found;
      });
      if (args.includes("--name-only") && args.includes("-z")) {
        return { stdout: edits.map(({ path }) => `${path}\0`).join("") };
      }
      expect(args).toContain("--text");
      expect(args).toContain("--unified=0");
      return {
        stdout: edits
          .map(
            ({ path, removed = [], added = [] }) =>
              `--- ${removed.length ? path : "/dev/null"}\n+++ ${added.length ? path : "/dev/null"}${path.includes(" ") ? "\t" : ""}\n` +
              `@@ -${removed.length ? 1 : 0},${removed.length} +${added.length ? 1 : 0},${added.length} @@\n` +
              removed.map((line) => `-${line}\n`).join("") +
              added.map((line) => `+${line}\n`).join(""),
          )
          .join(""),
      };
    },
  });
  return { root, commit, recordDiff, recordRange };
}

describe("published programs", () => {
  beforeEach(() => {
    const kill = spyOn(process, "kill").mockReturnValue(true);
    registerTestCleanup(() => kill.mockRestore());
  });

  // Why: a push publishes every commit, so a text that a later commit removed is public, too. The final diff hides it.
  it("every commit's message, file names and added lines are read, also what a later commit removed", async () => {
    for (const format of ["sha1", "sha256"] as const) {
      const { root, commit, recordDiff, recordRange } = repository(format);
      const base = commit("root");
      const first = commit("First\n\nWith a body", base);
      const side = commit("Side", base);
      const second = commit("Second", first);
      const head = commit("Merge", second, side);
      const draft = ["a draft", "++ b/looks-like-a-header", "@@ -1 +1 @@"];
      recordRange(base, head, first, second, side, head);
      recordDiff(
        base,
        first,
        { path: "data.bin", added: ["\0\x01in binary\0"] },
        { path: "draft one.txt", added: draft },
        { path: "old.txt", removed: ["removed line"] },
      );
      recordDiff(first, second, { path: "draft one.txt", removed: draft });
      recordDiff(base, side, { path: "side.txt", added: ["from the side"] });
      recordDiff(second, head, { path: "side.txt", added: ["from the side", "only in the merge"] });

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

  it("a joined push shows what its earlier commits published and excludes main's files and lines", async () => {
    const { root, commit, recordDiff, recordRange } = repository();
    const start = commit("start");
    const first = commit("first", start);
    const pushed = commit("work", first);
    const baseSha = commit("others", start);
    const headSha = commit("Join", pushed, baseSha);
    recordRange(baseSha, headSha, first, pushed, headSha);
    recordDiff(start, first, { path: "ours", added: ["change"] }, { path: "removed", added: ["secret"] });
    recordDiff(first, pushed, { path: "removed", removed: ["secret"] });
    recordDiff(pushed, headSha, { path: "theirs", added: ["main only"] });
    recordDiff(baseSha, headSha, { path: "ours", added: ["change"] });
    const read = await publishedTexts({ mirrorPath: root, headSha, baseSha, joins: [headSha] });
    if (!read.ok) expect.unreachable();
    expect(read.value.commits.map(({ id }) => id)).toStrictEqual([first, pushed, headSha]);
    expect(read.value.names).toStrictEqual(["ours", "removed"]);
    expect(read.value.added).toStrictEqual([
      { path: "ours", text: "change\nchange" },
      { path: "removed", text: "secret" },
    ]);

    // A later push goes on top of that join, after main moved again.
    const later = commit("more", baseSha);
    const again = commit("Join", headSha, later);
    recordRange(later, again, first, pushed, headSha, again);
    recordDiff(headSha, again, { path: "newer", added: ["main only"] });
    recordDiff(later, again, { path: "ours", added: ["change"] });
    const both = await publishedTexts({ mirrorPath: root, headSha: again, baseSha: later, joins: [headSha, again] });
    if (!both.ok) expect.unreachable();
    expect(both.value.names).toStrictEqual(["ours", "removed"]);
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
