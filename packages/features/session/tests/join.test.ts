import { afterEach, describe, expect, it } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { inspect } from "node:util";
import { err, ok } from "@acharapakha/factory-contracts/kernel";
import { type JoinRequest, joinBase, type PushHost } from "../src/activities/host/index.ts";
import { git, gitInput, runGit } from "./git.ts";
import { failRemovals, interruptGit } from "./interrupt-git.ts";

const testCleanups: (() => unknown)[] = [];
function registerTestCleanup(cleanup: () => unknown): void {
  testCleanups.push(cleanup);
}

type Files = Readonly<Record<string, string | null>>;
const NINE = "1\n2\n3\n4\n5\n6\n7\n8\n9\n";

/** A change and a target branch that both go on from one commit, each in a bare copy of its own as in the factory. */
function fixture(first: Files, changed: Files, moved: Files, format = "sha256") {
  const root = mkdtempSync(join(tmpdir(), "join-"));
  registerTestCleanup(() => rmSync(root, { recursive: true, force: true }));
  const source = join(root, "source");
  mkdirSync(source);
  git(source, "init", "-q", "--template=", "--initial-branch=main", `--object-format=${format}`);
  function commit(files: Files, message: string) {
    for (const [name, content] of Object.entries(files)) {
      const file = join(source, name);
      mkdirSync(dirname(file), { recursive: true });
      if (content === null) rmSync(file);
      else writeFileSync(file, content);
    }
    git(source, "add", "-A");
    git(source, "commit", "-qm", message, "--allow-empty");
    return git(source, "rev-parse", "HEAD");
  }
  const baseRevision = commit(first, "base");
  git(source, "checkout", "-qb", "work");
  const headRevision = commit(changed, "change");
  git(source, "checkout", "-q", "main");
  const revision = commit(moved, "others");
  const [change, main] = [join(root, "change.git"), join(root, "main.git")];
  git(root, "clone", "-q", "--bare", "--single-branch", "-b", "work", source, change);
  git(root, "clone", "-q", "--bare", "--single-branch", "-b", "main", source, main);

  let attempt = 0;
  const diffs: string[] = [];
  async function run(
    overrides: Partial<JoinRequest> = {},
    findings: string[] = [],
    host: Partial<Pick<PushHost, "runGit" | "scanner" | "stage">> = {},
    stays = false,
  ) {
    attempt += 1;
    const request: JoinRequest = {
      workPath: join(root, `work-${attempt}`),
      mirrorPath: join(root, `joined-${attempt}`),
      repository: "repo",
      branch: "factory/item",
      change: { path: change, baseRevision, headRevision },
      main: { path: main, revision },
      labels: { untrusted: true, uSources: ["run"], sensitive: false, sSources: [] },
      protectedPaths: [".github/**"],
      ...overrides,
    };
    const seen: string[] = [];
    const made = await joinBase(
      {
        runGit,
        scanner: {
          scan: async (bytes) => {
            const text = Buffer.from(bytes).toString("utf8");
            seen.push(text);
            const found = findings.filter((word) => text.includes(word));
            return ok(
              found.map(
                () => ({ kind: "rule", rule: "test", startLine: 1, startColumn: 1, endLine: 1, endColumn: 2 }) as const,
              ),
            );
          },
        },
        stage: async (_summary, diff) => {
          diffs.push(Buffer.from(diff).toString("utf8"));
        },
        ...host,
      },
      request,
    );
    expect(existsSync(request.workPath), "the work folder is gone").toBe(stays);
    expect(existsSync(request.mirrorPath), "only a joined change leaves a copy").toBe(made.variant === "joined");
    return { made, request, seen };
  }
  async function joined(overrides?: Partial<JoinRequest>) {
    const { made, request } = await run(overrides);
    if (!(made.variant === "joined")) expect.unreachable(JSON.stringify(made));
    return { ...made.summary, mirrorPath: request.mirrorPath, diff: diffs.at(-1) ?? "" };
  }
  return { root, source, change, main, baseRevision, headRevision, revision, git, commit, run, joined };
}

describe("join", () => {
  describe("proof of the base-relative change", () => {
    const base = "a".repeat(40);
    const approved = "b".repeat(40);
    const target = "c".repeat(40);
    const joined = "d".repeat(40);
    const tree = "e".repeat(40);
    const patch = (hunks: string, blobs = "abc..def") =>
      `diff --git a/f b/f\nindex ${blobs} 100644\n--- a/f\n+++ b/f\n${hunks}`;
    const first = "@@ -1 +1 @@\n-1\n+one\n";
    const last = "@@ -9 +9 @@\n-9\n+nine\n";
    const executable = patch(first).replace(
      "index abc..def 100644",
      "old mode 100644\nnew mode 100755\nindex abc..def",
    );
    const binary = (blob: string, literal: string) =>
      [
        "diff --git a/bin b/bin",
        `index 82a60be24cca2564698a3dcb697f3a4e6ee59a39..${blob} 100644`,
        "GIT binary patch",
        literal,
        "",
        "literal 5",
        "McmZR`&q?6|00Y+nN&o-=",
        "\n",
      ].join("\n");
    for (const [name, before, after, valid] of [
      ["the target absorbed one of two hunks", patch(first + last), patch(last, "f01..def"), false],
      ["an unchanged line shifted the hunk", patch(first), patch("@@ -2 +2 @@\n-1\n+one\n", "f01..f02"), true],
      ["the target absorbed a mode change", executable, patch(first).replace("100644", "100755"), false],
      [
        "the binary blob changed",
        binary("843f4dc3361ee83756fe8121154cd4b9b69b9b5a", "literal 5\nMcmZR`OD*RD00ZO!RR910") + patch(first),
        binary("7ffbf0db2db859d66fa8533dd04572ebfb6709e0", "literal 9\nQcmZQb&PdElPfg(h01g5I)c^nh") + patch(first),
        false,
      ],
      ["the change removed the final newline", patch(first), patch(`${first}\\ No newline at end of file\n`), false],
    ] as const) {
      it(`checks whether ${name}`, async () => {
        const root = mkdtempSync(join(tmpdir(), "join-proof-"));
        registerTestCleanup(() => rmSync(root, { recursive: true, force: true }));
        const change = join(root, "change");
        const main = join(root, "main");
        for (const repo of [change, main]) mkdirSync(join(repo, "objects"), { recursive: true });
        const made = await joinBase(
          {
            scanner: { scan: async () => ok([]) },
            stage: async () => {},
            runGit: ({ args, cwd }, done) => {
              if (args.includes("init")) mkdirSync(join(cwd, "objects"));
              const outputs: Record<string, string> = {
                init: "",
                "pack-objects": "",
                fsck: "",
                "rev-list": args.includes("--parents") ? `${joined} ${target}\n` : "",
                "merge-tree": `${tree}\0`,
                "rev-parse": args.includes(`${joined}^{tree}`) ? tree : target,
                log: args.includes("--format=%ct") ? "123\n" : "A change\0",
                "commit-tree": `${joined}\n`,
                "cat-file": args.includes("-t") ? "commit\n" : "content\n",
                "merge-base": "",
                "hash-object": base,
                "ls-tree": `100644 blob ${joined}\tf\0`,
                "patch-id": `${tree} ${"0".repeat(40)}\n`,
              };
              let output: string;
              if (args.includes("diff")) {
                if (args.includes("--raw")) output = `:100644 100644 ${target} ${joined} M\0f\0${1}\t1\tf\0`;
                else {
                  expect(args).toContain("--binary");
                  const range = args.slice(-3, -1);
                  if (args.includes("-U0") && range[0] === base) {
                    expect(range).toEqual([base, approved]);
                    output = before;
                  } else {
                    expect(range).toEqual([target, joined]);
                    output = after;
                  }
                }
              } else {
                const step = args.find((arg) => Object.hasOwn(outputs, arg));
                output = (step && outputs[step]) ?? expect.unreachable(`Unexpected Git command: ${args}`);
              }
              done(null, Buffer.from(output), Buffer.alloc(0));
            },
          },
          {
            workPath: join(root, "work"),
            mirrorPath: join(root, "mirror"),
            repository: "repo",
            branch: "factory/item",
            change: { path: change, baseRevision: base, headRevision: approved },
            main: { path: main, revision: target },
            labels: { untrusted: true, uSources: ["run"], sensitive: false, sSources: [] },
            protectedPaths: [".github/**"],
          },
        );
        if (made.variant !== "joined") expect.unreachable(JSON.stringify(made));
        expect(made.proof).toEqual(valid ? { approved, target, joined } : undefined);
      });
    }
  });

  it("only Git's clean tree proves the join, even one extra byte loses the proof", async () => {
    const f = fixture({ f: "a" }, { f: "b" }, { g: "c" });
    const clean = (await f.run()).made;
    if (clean.variant !== "joined") expect.unreachable();
    expect(clean.proof).toStrictEqual({
      approved: f.headRevision,
      target: f.revision,
      joined: clean.summary.headRevision,
    });

    const altered = (
      await f.run({}, [], {
        runGit: (request, done) => {
          const index = request.args.indexOf("commit-tree");
          if (index < 0) return runGit(request, done);
          const args = [...request.args];
          const blob = gitInput(request.cwd, "b!", "hash-object", "-w", "--stdin");
          const tree = git(request.cwd, "ls-tree", args[index + 1] ?? "").replace(
            /^100644 blob [a-f0-9]+\tf$/m,
            `100644 blob ${blob}\tf`,
          );
          args[index + 1] = gitInput(request.cwd, `${tree}\n`, "mktree");
          return runGit({ ...request, args }, done);
        },
      })
    ).made;
    if (altered.variant !== "joined") expect.unreachable();
    expect(altered.summary.headRevision).not.toBe(clean.summary.headRevision);
    expect(altered.proof).toBeUndefined();
  });

  for (const format of ["sha1", "sha256"]) {
    // Why: a crash repeats the join. The same commit must come out, or an approval could be of one that is gone. The
    // summary must be against the new main, or the owner would read other people's work as the agent's.
    it(`a join is the same commit each time and holds only the change, in ${format}`, async () => {
      const f = fixture(
        { f: NINE },
        { f: NINE.replace("1", "one") },
        { f: NINE.replace("9", "nine"), new: "n\n" },
        format,
      );
      const first = await f.joined();
      const second = await f.joined();
      expect(first.headRevision).toBe(second.headRevision);
      expect(first.diffDigest).toBe(second.diffDigest);
      expect(first.baseRevision).toBe(f.revision);
      expect(first.files).toStrictEqual([{ path: "f", status: "modified", additions: 1, deletions: 1, binary: false }]);
      const parents = f.git(first.mirrorPath, "log", "-1", "--format=%P", first.headRevision);
      expect(parents).toBe(f.revision);
      expect(f.git(first.mirrorPath, "log", "-1", "--format=%B", first.headRevision)).toBe("change");
      expect(f.git(first.mirrorPath, "show", `${first.headRevision}:f`)).toBe("one\n2\n3\n4\n5\n6\n7\n8\nnine");
      expect(f.git(first.mirrorPath, "show", `${first.headRevision}:new`)).toBe("n");
    });
  }

  // Why: a commit is published with its whole content. What the agent added and took out again is in no diff that the owner
  // saw, so it must not go out with the joined commit.
  it("what a commit of the change took out again stays behind, and the messages go on", async () => {
    const f = fixture({ f: NINE }, { f: NINE.replace("1", "one"), draft: "not for others\n" }, { g: "g\n" });
    const draft = f.git(f.source, "rev-parse", "work:draft");
    f.git(f.source, "checkout", "-q", "work");
    const headRevision = f.commit({ draft: null }, "Take the draft out\n\nIt was a mistake.");
    f.git(f.change, "fetch", "-q", f.source, "+work:work");
    const {
      files,
      commitCount,
      mirrorPath,
      headRevision: joined,
    } = await f.joined({
      change: { path: f.change, baseRevision: f.baseRevision, headRevision },
    });
    expect([files.map(({ path }) => path), commitCount]).toStrictEqual([["f"], 1]);
    expect(f.git(mirrorPath, "log", "-1", "--format=%B", joined)).toBe(
      "change\n\nTake the draft out\n\nIt was a mistake.",
    );
    for (const gone of [draft, headRevision, f.headRevision])
      expect(() => f.git(mirrorPath, "cat-file", "-e", gone)).toThrow();
  });

  it("a change that main already holds, or a repository that is too large, is not joined", async () => {
    const f = fixture({ f: NINE }, { f: NINE.replace("1", "one") }, { f: NINE.replace("1", "one"), g: "g\n" });
    expect((await f.run()).made).toStrictEqual({ variant: "contained" });
    const sizeOf = (repository: string) =>
      readdirSync(join(repository, "objects"), { recursive: true, withFileTypes: true })
        .filter((entry) => entry.isFile())
        .reduce((sum, entry) => sum + statSync(join(entry.parentPath, entry.name)).size, 0);
    const [change, main] = [sizeOf(f.change), sizeOf(f.main)];
    // Each side alone would fit.
    const tooLarge = await f.run({ maxBytes: change + main - 1 });
    expect(tooLarge.made).toStrictEqual({ variant: "refused", kind: "too_large" });
    expect((await f.run({ maxBytes: change + main })).made).toStrictEqual({ variant: "contained" });
  });

  // Why: both sides are written by others. A merge driver, a filter or a hook that ran would run on the owner's machine
  // with the worker's rights.
  it("no driver, filter or hook of the repository runs, and none changes the result", async () => {
    const attributes = "f merge=evil filter=evil diff=evil\n* merge=evil\n";
    const f = fixture(
      { f: NINE, ".gitattributes": attributes },
      { f: NINE.replace("1", "one"), ".gitattributes": `${attributes}g merge=union\n`, g: "a\n" },
      { f: NINE.replace("9", "nine") },
    );
    const script = join(f.root, "untrusted-driver");
    for (const repository of [f.change, f.main]) {
      const settings = {
        "merge.evil.driver": `${script} %O %A %B`,
        "filter.evil.clean": script,
        "filter.evil.smudge": script,
        "filter.evil.required": "true",
        "diff.evil.command": `${script} x`,
        "diff.evil.textconv": `${script} x`,
        "core.hooksPath": f.root,
        "core.fsmonitor": script,
        "uploadpack.packObjectsHook": script,
      };
      for (const [key, value] of Object.entries(settings)) f.git(repository, "config", key, value);
      for (const hook of ["reference-transaction", "pre-merge-commit", "post-index-change"]) {
        mkdirSync(join(repository, "hooks"), { recursive: true });
        writeFileSync(join(repository, "hooks", hook), "untrusted");
      }
    }
    const { mirrorPath, headRevision } = await f.joined();
    expect(f.git(mirrorPath, "show", `${headRevision}:f`)).toBe("one\n2\n3\n4\n5\n6\n7\n8\nnine");
  });

  // Why: this driver is a part of Git and needs no setting. It would take both sides of a clash and say nothing.
  it("attributes of the repository don't hide a clash", async () => {
    const attributes = { ".gitattributes": "* merge=union\n" };
    const f = fixture({ f: "1\n", ...attributes }, { f: "2\n" }, { f: "3\n" });
    expect((await f.run()).made).toStrictEqual({ variant: "clash", files: ["f"] });
  });

  // Why: this is clean as text, yet it does something else than what the owner saw before. They have to see it.
  it("a file that main moved shows under its new name", async () => {
    const f = fixture(
      { "old.ts": NINE },
      { "old.ts": NINE.replace("5", "five") },
      { "old.ts": null, "lib/new.ts": NINE },
    );
    const { files, diff } = await f.joined();
    expect(files.map(({ path, status }) => [path, status])).toStrictEqual([["lib/new.ts", "modified"]]);
    expect(diff).toMatch(/^diff --git a\/lib\/new\.ts b\/lib\/new\.ts$/m);
    expect(diff).not.toMatch(/old\.ts/);
  });

  // Why: a change of a file that main deleted, and two changes of one line, need a person or new work. The names go to
  // the owner as they are.
  it("a clash names every file and leaves nothing", async () => {
    const f = fixture(
      { "a b.ts": "1\n", gone: NINE, same: "s\n" },
      { "a b.ts": "2\n", gone: NINE.replace("1", "one"), same: "t\n" },
      { "a b.ts": "3\n", gone: null, same: "t\n" },
    );
    const { made } = await f.run();
    if (!(made.variant === "clash")) expect.unreachable();
    expect([...made.files].sort()).toStrictEqual(["a b.ts", "gone"]);
  });

  // Why: somebody took a commit out of main, perhaps for what was in it. A join would bring it back as the agent's work.
  it("a main that dropped the commit the change is built on is not joined", async () => {
    const f = fixture({ f: NINE }, { f: NINE.replace("1", "one") }, { g: "g\n" });
    f.git(f.source, "checkout", "-q", "--orphan", "clean");
    const revision = f.commit({ f: NINE }, "clean");
    f.git(f.main, "fetch", "-q", f.source, "+clean:main");
    const { made } = await f.run({ main: { path: f.main, revision } });
    expect(made).toStrictEqual({ variant: "rewritten" });
  });

  // Why: the joined commit is new content. What stops a push must stop it, too, and the store must get none of it.
  it("the joined commit is scanned and checked like a push", async () => {
    const f = fixture({ f: NINE }, { f: NINE.replace("1", "synthetic") }, { g: "g\n" });
    const { made } = await f.run({}, ["synthetic"]);
    expect(made).toStrictEqual({ variant: "refused", kind: "secret_detected" });
    const link = fixture({ f: NINE }, { f: NINE.replace("1", "one") }, { ".gitmodules": '[submodule "x"]\n' });
    // A submodule of main is data like the rest: nothing is fetched for it.
    if ((await link.joined()).files.length !== 1) expect.unreachable();
    expect(readdirSync(link.root).filter((name) => name.startsWith("work-"))).toStrictEqual([]);
  });

  // Why: the pushed commit is a join, which the agent's next commit doesn't hold. The correction changes the same line
  // again, so a merge of the two would clash. Only the correction's own message is new.
  it("a correction goes on top of the pushed join, and one that adds nothing or fits no push is refused", async () => {
    const line = (word: string) => ({ f: NINE.replace("1", word) });
    const f = fixture({ f: NINE }, line("wrong"), { f: NINE.replace("9", "nine") });
    const first = await f.joined();
    f.git(f.source, "checkout", "-q", "work");
    const headRevision = f.commit(line("right"), "correction");
    f.git(f.change, "fetch", "-q", f.source, "+work:work");
    f.git(f.source, "checkout", "-q", "main");
    const revision = f.commit({ ".github/main": "main only\n" }, "more");
    f.git(f.main, "fetch", "-q", f.source, "+main:main");
    const { baseRevision, mirrorPath: path } = first;
    const onto = { path, baseRevision, headRevision: first.headRevision, from: f.headRevision };
    const change = { path: f.change, baseRevision: f.baseRevision, headRevision };
    const main = { path: f.main, revision };
    const next = await f.joined({ change, main, onto });
    const show = (...args: string[]) => f.git(next.mirrorPath, ...args);
    expect(show("log", "-1", "--format=%P %B", next.headRevision)).toBe(`${first.headRevision} ${revision} correction`);
    expect(show("show", `${next.headRevision}:f`)).toBe("right\n2\n3\n4\n5\n6\n7\n8\nnine");
    expect(next.files.map(({ path }) => path)).toStrictEqual(["f"]);
    const same = { ...change, headRevision: f.headRevision };
    expect((await f.run({ change: same, main, onto })).made).toStrictEqual({ variant: "contained" });
    const { path: _, ...unknown } = onto;
    expect((await f.run({ change, main, onto: unknown })).made).toStrictEqual({
      variant: "refused",
      kind: "non_fast_forward",
    });
  });

  it("a join after a push keeps that commit first and checks the change against main", async () => {
    const f = fixture({}, { ours: "work\n" }, { ".github/main": "main only\n" });
    const { made, request, seen } = await f.run({ pushed: true }, ["main only"]);
    if (!(made.variant === "joined")) expect.unreachable(JSON.stringify(made));
    const { headRevision, files } = made.summary;
    expect(f.git(request.mirrorPath, "log", "-1", "--format=%P", headRevision)).toBe(`${f.headRevision} ${f.revision}`);
    expect(files.map(({ path }) => path)).toStrictEqual(["ours"]);
    if (!seen.some((text) => text.includes("+work"))) expect.unreachable();
    expect(f.git(request.mirrorPath, "diff", "--name-only", f.revision, headRevision)).toBe("ours");
  });

  it("a missing change object gives a fixed explanation", async () => {
    const { change, baseRevision, run } = fixture({}, { a: "one" }, {});
    await expect(
      run({ change: { path: change, baseRevision, headRevision: "1".repeat(baseRevision.length) } }),
    ).rejects.toMatchObject({
      message: "A Git object is missing",
    });
  });

  // Why: an interrupted check must leave the same folders available to the activity retry.
  it("a killed fsck leaves no copy and the same join succeeds on retry", async () => {
    const f = fixture({}, { ours: "a" }, { theirs: "b" });
    interruptGit("fsck");
    const paths = { workPath: join(f.root, "work"), mirrorPath: join(f.root, "mirror") };
    await expect(f.run(paths)).rejects.toMatchObject({ message: "fsck: killed" });
    if (!(!existsSync(paths.workPath) && !existsSync(paths.mirrorPath))) expect.unreachable();
    await f.joined(paths);
  });

  // Why: a stopped ancestry check says nothing about whether a correction would rewrite the last push.
  it("a merge-base that cannot start interrupts the join", async () => {
    const f = fixture({}, { ours: "a" }, { theirs: "b" });
    interruptGit("merge-base", 1, "missing");
    const onto = { baseRevision: f.baseRevision, headRevision: f.baseRevision, from: f.baseRevision };
    await expect(f.run({ onto })).rejects.toMatchObject({ message: "merge-base: spawn failed" });
  });

  // Why: Git reports a full disk with the exit code of a broken object. Neither may its message, which holds a path, go on.
  for (const command of ["init", "pack-objects", "fsck", "merge-base"]) {
    it(`a disk that is full during ${command} interrupts the join`, async () => {
      const f = fixture({}, { ours: "a" }, { theirs: "b" });
      interruptGit(command, 1, "full");
      await expect(f.run()).rejects.toMatchObject({ message: `${command}: resources` });
      await f.joined();
    });
  }

  // Why: Git tells of memory in its own words, and the stored failure of an activity includes the stack.
  for (const cause of ["memory", "diskspace", "quota"] as const) {
    it(`a machine without ${cause} interrupts the join and names no folder`, async () => {
      const f = fixture({}, { ours: "a" }, { theirs: "b" });
      interruptGit("fsck", 1, cause);
      await expect(f.run()).rejects.toMatchObject({ message: "fsck: resources", stack: "fsck: resources" });
    });
  }

  // Why: a source that Git can't read fails before the check begins. That failure is stored too.
  it("a failure while the join is made names only Git's step", async () => {
    const f = fixture({}, { ours: "a" }, { theirs: "b" });
    interruptGit("pack-objects", 1, "broken");
    await expect(f.run()).rejects.toMatchObject({
      message: "Git failed: pack-objects",
      stack: "Git failed: pack-objects",
    });
  });

  // Why: a folder that stays is removed later. Its error would replace what was found, and a refusal would be tried again.
  it("a work folder that cannot be removed hides no finding", async () => {
    const f = fixture({}, { ours: "synthetic" }, { theirs: "b" });
    failRemovals(1, "work-");
    expect((await f.run({}, ["synthetic"], {}, true)).made).toStrictEqual({
      variant: "refused",
      kind: "secret_detected",
    });
  });

  // Why: a folder that can't be made is retried, and Node's own message would carry its path into the stored failure.
  it("a folder that cannot be made gives only the code", async () => {
    const f = fixture({}, { ours: "a" }, { theirs: "b" });
    await expect(f.run({ workPath: join(f.root, "missing", "work") })).rejects.toMatchObject({
      message: "The file system failed: ENOENT",
    });
  });

  // Why: another attempt would produce the same invalid summary. Only the step may go in the reason.
  it("an invalid summary refuses the join and names the step", async () => {
    const f = fixture({}, { ours: "a" }, { theirs: "b" });
    const { made } = await f.run({ repository: "invalid id" });
    expect(made).toStrictEqual({ variant: "refused", kind: "untrusted_fetch:summary" });
  });

  // Why: content that a push must never hold stays refused. Taken for an interruption, it would be tried for hours.
  it("a join of a change that declares a submodule is refused at once", async () => {
    const f = fixture({}, { ".gitmodules": '[submodule "x"]\n path = x\n url = ../x\n' }, { theirs: "b" });
    const { made } = await f.run();
    expect(made).toStrictEqual({ variant: "refused", kind: "untrusted_fetch:object" });
  });

  // Why: the activity can repeat an unfinished scan or write, but a finding must end it.
  it("a scan timeout and a failed write interrupt a join, a finding refuses it", async () => {
    const f = fixture({}, { ours: "synthetic" }, { theirs: "b" });
    const scanner = { scan: async () => err({ kind: "timeout" as const, limitMs: 1 }) };
    await expect(f.run({}, [], { scanner })).rejects.toThrow(
      expect.toSatisfy((error: Error) => {
        if (error.message !== "scan: timeout") expect.unreachable();
        expect(inspect(error, { showHidden: true, depth: 9 })).not.toContain("synthetic");
        expect(error.stack).toBe("scan: timeout");
        return true;
      }),
    );
    const exited = { scan: async () => err({ kind: "engine-failed" as const, exitCode: 2, signal: null }) };
    await expect(f.run({}, [], { scanner: exited })).rejects.toMatchObject({ message: "scan: engine-failed" });
    for (const error of [
      { kind: "workspace-failed" as const, code: "ENOSPC" },
      { kind: "binary-unreadable" as const, code: "EMFILE" },
    ])
      await expect(f.run({}, [], { scanner: { scan: async () => err(error) } })).rejects.toMatchObject({
        message: `scan: ${error.code}`,
      });
    const missing = { scan: async () => err({ kind: "binary-unreadable" as const, code: "ENOENT" }) };
    expect((await f.run({}, [], { scanner: missing })).made).toStrictEqual({ variant: "refused", kind: "scan_failed" });
    const stage = async () => {
      throw new Error("private location");
    };
    await expect(f.run({}, [], { stage })).rejects.toMatchObject({ message: "stage: failed" });
    expect((await f.run({}, ["synthetic"])).made).toStrictEqual({ variant: "refused", kind: "secret_detected" });
    expect(readdirSync(f.root).filter((name) => /^(work|joined)-/.test(name))).toStrictEqual([]);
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
