import { afterEach, describe, expect, it } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { changedFiles, type GitExec } from "@acharapakha/factory-connectors/github";

describe("changed files", () => {
  const roots: string[] = [];
  afterEach(() => {
    const errors: unknown[] = [];
    for (const root of roots.splice(0).reverse()) {
      try {
        rmSync(root, { recursive: true, force: true });
      } catch (error) {
        errors.push(error);
      }
    }
    if (errors.length) throw new AggregateError(errors, "Test cleanup failed");
  });

  // Why: the rules judge by these names and texts. A side that is left out without a trace would look like no change.
  it("every changed file is listed, with both texts where they are wanted and can be read", async () => {
    for (const format of ["sha1", "sha256"] as const) {
      const root = mkdtempSync(join(tmpdir(), "github-changed-"));
      roots.push(root);
      const objects = join(root, "objects");
      mkdirSync(objects);
      const length = format === "sha1" ? 40 : 64;
      const id = (digit: string) => digit.repeat(length);
      const [base, head] = [id("a"), id("b")];
      const blobs = new Map([
        [id("2"), Buffer.from("old")],
        [id("3"), Buffer.from("new\r\n")],
        [id("4"), Buffer.from("same")],
        [id("5"), Buffer.from("text")],
        [id("6"), Buffer.from([0xff, 0xfe, 0])],
        [id("7"), Buffer.alloc(4 * 1024 * 1024 + 1, "x")],
      ]);
      const entries = [
        ["100644", "100644", "8", "9", "M", "other.txt"],
        ["000000", "100644", "0", "6", "A", "want/binary"],
        ["100644", "100644", "2", "3", "M", "want/changed é\n.txt"],
        ["000000", "100644", "0", "7", "A", "want/large"],
        ["100644", "120000", "5", "8", "T", "want/linked.txt"],
        ["000000", "100644", "0", "4", "A", "want/moved-here.txt"],
        ["100644", "000000", "4", "0", "D", "want/moved.txt"],
      ] as const;
      const execute: GitExec = async ({ args, env, input, onOutput }) => {
        if (args[0] === "init") {
          expect(args).toContain(`--object-format=${format}`);
          return { code: 0, stdout: "" };
        }
        expect(env.GIT_OBJECT_DIRECTORY).toBe(objects);
        expect(env.GIT_CONFIG_GLOBAL).toBe("/dev/null");
        switch (true) {
          case args.includes("diff-tree"):
            expect(args).toContain("--no-renames");
            expect(args).toContain("--no-ext-diff");
            if (args.at(-2) !== head) return { code: 128, stdout: "" };
            if (args.at(-3) !== head)
              onOutput?.(
                Buffer.from(
                  entries
                    .map(
                      ([before, after, old, next, status, path]) =>
                        `:${before} ${after} ${id(old)} ${id(next)} ${status}\0${path}\0`,
                    )
                    .join(""),
                ),
              );
            break;
          case args.includes("cat-file"):
            for (const sha of input?.trim().split("\n").filter(Boolean) ?? []) {
              const blob = blobs.get(sha);
              if (!blob) expect.unreachable(`Unexpected blob ${sha}`);
              onOutput?.(Buffer.from(`${sha} blob ${blob.length}\n`));
              if (args.includes("--batch")) {
                expect(blob.length).toBeLessThanOrEqual(4 * 1024 * 1024);
                onOutput?.(blob);
                onOutput?.(Buffer.from("\n"));
              }
            }
            break;
          default:
            expect.unreachable(args.join(" "));
        }
        return { code: 0, stdout: "" };
      };
      const wanted = (path: string) => path.startsWith("want/");
      const read = await changedFiles({ mirrorPath: root, baseSha: base, headSha: head }, wanted, execute);
      if (!read.ok) expect.unreachable(JSON.stringify(read));
      expect<unknown>(new Map(read.value.map(({ path, ...file }) => [path, file]))).toStrictEqual(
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
      const same = await changedFiles({ mirrorPath: root, baseSha: head, headSha: head }, wanted, execute);
      expect(same).toStrictEqual({ ok: true, value: [] });
      const unknown = await changedFiles(
        { mirrorPath: root, baseSha: base, headSha: "1".repeat(head.length) },
        wanted,
        execute,
      );
      if (unknown.ok !== false) expect.unreachable();
    }
  });
});
