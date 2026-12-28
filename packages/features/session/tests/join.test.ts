import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { type TestContext, test } from "node:test";
import { inspect } from "node:util";
import { digestBytes } from "@acharapakha/factory-contracts/digest";
import { err, ok } from "@acharapakha/factory-contracts/kernel";
import { type JoinRequest, joinBase, type PushHost } from "../src/activities/host/index.ts";
import { failRemovals, interruptGit } from "./interrupt-git.ts";

type Files = Readonly<Record<string, string | null>>;
const NINE = "1\n2\n3\n4\n5\n6\n7\n8\n9\n";

/** A change and a target branch that both go on from one commit, each in a bare copy of its own as in the factory. */
function fixture(t: TestContext, first: Files, changed: Files, moved: Files, format = "sha256") {
  const root = mkdtempSync(join(tmpdir(), "join-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const source = join(root, "source");
  mkdirSync(source);
  let clock = 1_790_000_000;
  const git = (cwd: string, ...args: string[]) => {
    clock += 60;
    const who = { NAME: "Test", EMAIL: "test@example.org", DATE: `@${clock} +0000` };
    const people = Object.entries(who).flatMap(([key, value]) => [
      [`GIT_AUTHOR_${key}`, value],
      [`GIT_COMMITTER_${key}`, value],
    ]);
    return execFileSync("git", ["-c", "core.hooksPath=/dev/null", ...args], {
      cwd,
      encoding: "utf8",
      env: {
        PATH: "/usr/bin:/bin:/usr/local/bin:/opt/homebrew/bin",
        HOME: "/nonexistent",
        GIT_CONFIG_NOSYSTEM: "1",
        GIT_CONFIG_GLOBAL: "/dev/null",
        ...Object.fromEntries(people),
      },
    }).trim();
  };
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
    host: Partial<Pick<PushHost, "scanner" | "stage">> = {},
    stays = false,
  ) {
    attempt += 1;
    const request: JoinRequest = {
      workPath: join(root, `work-${attempt}`),
      mirrorPath: join(root, `joined-${attempt}`),
      repository: "repo",
      branch: "factory/item",
      change: { path: change, baseRevision, headRevision },
      reviewed: { path: change, baseRevision, headRevision },
      main: { path: main, revision },
      labels: { untrusted: true, uSources: ["run"], sensitive: false, sSources: [] },
      protectedPaths: [".github/**"],
      ...overrides,
    };
    const seen: string[] = [];
    const made = await joinBase(
      {
        scanner: {
          scan: async (bytes) => {
            const text = Buffer.from(bytes).toString("utf8");
            seen.push(text);
            const found = findings.filter((word) => text.includes(word));
            return ok(found.map(() => ({ rule: "test", start: 0, end: 1 }) as never));
          },
        },
        stage: async (_summary, diff) => {
          diffs.push(Buffer.from(diff).toString("utf8"));
        },
        ...host,
      },
      request,
    );
    assert.equal(existsSync(request.workPath), stays, "the work folder is gone");
    assert.equal(existsSync(request.mirrorPath), made.variant === "joined", "only a joined change leaves a copy");
    return { made, request, seen };
  }
  async function joined(overrides?: Partial<JoinRequest>) {
    const { made, request } = await run(overrides);
    assert.ok(made.variant === "joined", JSON.stringify(made));
    return { ...made.summary, apart: made.apart, mirrorPath: request.mirrorPath, diff: diffs.at(-1) ?? "" };
  }
  return { root, source, change, main, baseRevision, headRevision, revision, git, commit, run, joined };
}

for (const format of ["sha1", "sha256"]) {
  // Why: a crash repeats the join. The same commit must come out, or an approval could be of one that is gone. The
  // summary must be against the new main, or the owner would read other people's work as the agent's.
  test(`a join is the same commit each time and holds only the change, in ${format}`, async (t) => {
    const f = fixture(
      t,
      { f: NINE },
      { f: NINE.replace("1", "one") },
      { f: NINE.replace("9", "nine"), new: "n\n" },
      format,
    );
    const first = await f.joined();
    const second = await f.joined();
    assert.equal(first.apart, undefined, "a clean merge still combined edits of one file");
    assert.equal(first.headRevision, second.headRevision);
    assert.equal(first.diffDigest, second.diffDigest);
    assert.equal(first.baseRevision, f.revision);
    assert.deepEqual(first.files, [{ path: "f", status: "modified", additions: 1, deletions: 1, binary: false }]);
    const parents = f.git(first.mirrorPath, "log", "-1", "--format=%P", first.headRevision);
    assert.equal(parents, f.revision);
    assert.equal(f.git(first.mirrorPath, "log", "-1", "--format=%B", first.headRevision), "change");
    assert.equal(f.git(first.mirrorPath, "show", `${first.headRevision}:f`), "one\n2\n3\n4\n5\n6\n7\n8\nnine");
    assert.equal(f.git(first.mirrorPath, "show", `${first.headRevision}:new`), "n");
  });
}

// Why: the review names the bytes of the original diff, even when the target has moved.
test("separate paths keep the writer's exact diff", async (t) => {
  const f = fixture(t, { f: NINE }, { f: "edited\n" }, { g: "other\n" });
  const patch = f.git(f.source, "diff", "--no-renames", "--binary", "--full-index", f.baseRevision, f.headRevision);
  const joined = await f.joined();
  assert.equal(joined.apart, f.headRevision);
  assert.equal(joined.diffDigest, digestBytes(Buffer.from(`${patch}\n`)));
});

// Why: on a disk that ignores case, one of the two would replace the other, and a check on Linux doesn't see it.
test("two names that differ only in case are one path", async (t) => {
  const f = fixture(t, { f: NINE }, { "New.ts": "ours\n" }, { "new.ts": "theirs\n" });
  assert.equal((await f.joined()).apart, undefined);
});

// Why: comparing only the last advance of main would forget the first edit to the writer's file.
test("a second join still compares from the writer's base", async (t) => {
  const f = fixture(t, { f: NINE }, { f: NINE.replace("1", "one") }, { f: NINE.replace("9", "nine") });
  const first = await f.joined();
  const revision = f.commit({ g: "later\n" }, "advance");
  f.git(f.main, "fetch", "-q", f.source, "+main:main");
  const main = { path: f.main, revision };
  assert.equal((await f.joined({ main })).apart, undefined);
  // A pushed join has lost the original commit. Its own diff against the last target would look safe.
  const pushed = await f.joined({
    main,
    pushed: true,
    change: { path: first.mirrorPath, baseRevision: first.baseRevision, headRevision: first.headRevision },
    reviewed: { path: f.change, baseRevision: f.baseRevision, headRevision: f.headRevision },
    joins: [first.headRevision],
  });
  assert.equal(pushed.apart, undefined);
  // Once the joined commit itself has been reviewed, only later moves can displace that review.
  const reviewed = { path: first.mirrorPath, baseRevision: first.baseRevision, headRevision: first.headRevision };
  const clean = await f.joined({ main, reviewed });
  assert.equal(clean.apart, first.headRevision);
  assert.equal(clean.diffDigest, first.diffDigest);
  const shared = f.commit({ f: NINE.replace("9", "changed again") }, "another move");
  f.git(f.main, "fetch", "-q", f.source, "+main:main");
  assert.equal((await f.joined({ main: { ...main, revision: shared }, reviewed })).apart, undefined);
});

// Why: a commit is published with its whole content. What the agent added and took out again is in no diff that the owner
// saw, so it must not go out with the joined commit.
test("what a commit of the change took out again stays behind, and the messages go on", async (t) => {
  const f = fixture(t, { f: NINE }, { f: NINE.replace("1", "one"), draft: "not for others\n" }, { g: "g\n" });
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
  assert.deepEqual([files.map(({ path }) => path), commitCount], [["f"], 1]);
  assert.equal(
    f.git(mirrorPath, "log", "-1", "--format=%B", joined),
    "change\n\nTake the draft out\n\nIt was a mistake.",
  );
  for (const gone of [draft, headRevision, f.headRevision])
    assert.throws(() => f.git(mirrorPath, "cat-file", "-e", gone));
});

test("a change that main already holds, or a repository that is too large, is not joined", async (t) => {
  const f = fixture(t, { f: NINE }, { f: NINE.replace("1", "one") }, { f: NINE.replace("1", "one"), g: "g\n" });
  assert.deepEqual((await f.run()).made, { variant: "contained" });
  const sizeOf = (repository: string) =>
    readdirSync(join(repository, "objects"), { recursive: true, withFileTypes: true })
      .filter((entry) => entry.isFile())
      .reduce((sum, entry) => sum + statSync(join(entry.parentPath, entry.name)).size, 0);
  const [change, main] = [sizeOf(f.change), sizeOf(f.main)];
  // Each side alone would fit.
  const tooLarge = await f.run({ maxBytes: change + main - 1 });
  assert.deepEqual(tooLarge.made, { variant: "refused", kind: "too_large" });
  assert.deepEqual((await f.run({ maxBytes: change + main })).made, { variant: "contained" });
});

// Why: both sides are written by others. A merge driver, a filter or a hook that ran would run on the owner's machine
// with the worker's rights.
test("no driver, filter or hook of the repository runs, and none changes the result", async (t) => {
  const attributes = "f merge=evil filter=evil diff=evil\n* merge=evil\n";
  const f = fixture(
    t,
    { f: NINE, ".gitattributes": attributes },
    { f: NINE.replace("1", "one"), ".gitattributes": `${attributes}g merge=union\n`, g: "a\n" },
    { f: NINE.replace("9", "nine") },
  );
  const ran = join(f.root, "ran");
  const script = join(f.root, "evil.sh");
  writeFileSync(script, `#!/bin/sh\necho x >> '${ran}'\n[ $# -gt 0 ] || cat\nexit 0\n`);
  chmodSync(script, 0o700);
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
      writeFileSync(join(repository, "hooks", hook), `#!/bin/sh\necho hook >> '${ran}'\n`, { mode: 0o700 });
    }
  }
  const { mirrorPath, headRevision } = await f.joined();
  assert.equal(existsSync(ran), false, "something of the repository ran");
  assert.equal(f.git(mirrorPath, "show", `${headRevision}:f`), "one\n2\n3\n4\n5\n6\n7\n8\nnine");

  // The drivers do run where Git is allowed to use them, or this test would prove nothing.
  f.git(f.source, "config", "merge.evil.driver", `${script} %O %A %B`);
  f.git(f.source, "merge", "-q", "work", "-m", "x");
  assert.equal(existsSync(ran), true);
});

// Why: this driver is a part of Git and needs no setting. It would take both sides of a clash and say nothing.
test("attributes of the repository don't hide a clash", async (t) => {
  const attributes = { ".gitattributes": "* merge=union\n" };
  const f = fixture(t, { f: "1\n", ...attributes }, { f: "2\n" }, { f: "3\n" });
  assert.deepEqual((await f.run()).made, { variant: "clash", files: ["f"] });
});

// Why: this is clean as text, yet it does something else than what the owner saw before. They have to see it.
test("a file that main moved shows under its new name", async (t) => {
  const f = fixture(
    t,
    { "old.ts": NINE },
    { "old.ts": NINE.replace("5", "five") },
    { "old.ts": null, "lib/new.ts": NINE },
  );
  const { files, diff, apart } = await f.joined();
  assert.equal(apart, undefined);
  assert.deepEqual(
    files.map(({ path, status }) => [path, status]),
    [["lib/new.ts", "modified"]],
  );
  assert.match(diff, /^diff --git a\/lib\/new\.ts b\/lib\/new\.ts$/m);
  assert.doesNotMatch(diff, /old\.ts/);
});

// Why: a change of a file that main deleted, and two changes of one line, need a person or new work. The names go to
// the owner as they are.
test("a clash names every file and leaves nothing", async (t) => {
  const f = fixture(
    t,
    { "a b.ts": "1\n", gone: NINE, same: "s\n" },
    { "a b.ts": "2\n", gone: NINE.replace("1", "one"), same: "t\n" },
    { "a b.ts": "3\n", gone: null, same: "t\n" },
  );
  const { made } = await f.run();
  assert.ok(made.variant === "clash");
  assert.deepEqual([...made.files].sort(), ["a b.ts", "gone"]);
});

// Why: somebody took a commit out of main, perhaps for what was in it. A join would bring it back as the agent's work.
test("a main that dropped the commit the change is built on is not joined", async (t) => {
  const f = fixture(t, { f: NINE }, { f: NINE.replace("1", "one") }, { g: "g\n" });
  f.git(f.source, "checkout", "-q", "--orphan", "clean");
  const revision = f.commit({ f: NINE }, "clean");
  f.git(f.main, "fetch", "-q", f.source, "+clean:main");
  const { made } = await f.run({ main: { path: f.main, revision } });
  assert.deepEqual(made, { variant: "rewritten" });
});

// Why: the joined commit is new content. What stops a push must stop it, too, and the store must get none of it.
test("the joined commit is scanned and checked like a push", async (t) => {
  const f = fixture(t, { f: NINE }, { f: NINE.replace("1", "synthetic") }, { g: "g\n" });
  const { made } = await f.run({}, ["synthetic"]);
  assert.deepEqual(made, { variant: "refused", kind: "secret_detected" });
  const link = fixture(t, { f: NINE }, { f: NINE.replace("1", "one") }, { ".gitmodules": '[submodule "x"]\n' });
  // A submodule of main is data like the rest: nothing is fetched for it.
  assert.equal((await link.joined()).files.length, 1);
  assert.deepEqual(
    readdirSync(link.root).filter((name) => name.startsWith("work-")),
    [],
  );
});

// Why: the pushed commit is a join, which the agent's next commit doesn't hold. The correction changes the same line
// again, so a merge of the two would clash. Only the correction's own message is new.
test("a correction goes on top of the pushed join, and one that adds nothing or fits no push is refused", async (t) => {
  const line = (word: string) => ({ f: NINE.replace("1", word) });
  const f = fixture(t, { f: NINE }, line("wrong"), { f: NINE.replace("9", "nine") });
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
  assert.equal(show("log", "-1", "--format=%P %B", next.headRevision), `${first.headRevision} ${revision} correction`);
  assert.equal(show("show", `${next.headRevision}:f`), "right\n2\n3\n4\n5\n6\n7\n8\nnine");
  assert.deepEqual(
    next.files.map(({ path }) => path),
    ["f"],
  );
  const same = { ...change, headRevision: f.headRevision };
  assert.deepEqual((await f.run({ change: same, main, onto })).made, { variant: "contained" });
  const { path: _, ...unknown } = onto;
  assert.deepEqual((await f.run({ change, main, onto: unknown })).made, {
    variant: "refused",
    kind: "non_fast_forward",
  });
});

test("a join after a push keeps that commit first and checks the change against main", async (t) => {
  const f = fixture(t, {}, { ours: "work\n" }, { ".github/main": "main only\n" });
  const { made, request, seen } = await f.run({ pushed: true }, ["main only"]);
  assert.ok(made.variant === "joined", JSON.stringify(made));
  assert.equal(made.apart, f.headRevision);
  const { headRevision, files } = made.summary;
  assert.equal(f.git(request.mirrorPath, "log", "-1", "--format=%P", headRevision), `${f.headRevision} ${f.revision}`);
  assert.deepEqual(
    files.map(({ path }) => path),
    ["ours"],
  );
  assert.ok(seen.some((text) => text.includes("+work")));
  assert.equal(f.git(request.mirrorPath, "diff", "--name-only", f.revision, headRevision), "ours");
});

test("a missing change object gives a fixed explanation", async (t) => {
  const { change, baseRevision, run } = fixture(t, {}, { a: "one" }, {});
  await assert.rejects(run({ change: { path: change, baseRevision, headRevision: "1".repeat(baseRevision.length) } }), {
    message: "A Git object is missing",
  });
});

// Why: an interrupted check must leave the same folders available to the activity retry.
test("a killed fsck leaves no copy and the same join succeeds on retry", async (t) => {
  const f = fixture(t, {}, { ours: "a" }, { theirs: "b" });
  interruptGit(t, "fsck");
  const paths = { workPath: join(f.root, "work"), mirrorPath: join(f.root, "mirror") };
  await assert.rejects(f.run(paths), { message: "fsck: killed" });
  assert.ok(!existsSync(paths.workPath) && !existsSync(paths.mirrorPath));
  await f.joined(paths);
});

// Why: a stopped ancestry check says nothing about whether a correction would rewrite the last push.
test("a merge-base that cannot start interrupts the join", async (t) => {
  const f = fixture(t, {}, { ours: "a" }, { theirs: "b" });
  interruptGit(t, "merge-base", 1, "missing");
  const onto = { baseRevision: f.baseRevision, headRevision: f.baseRevision, from: f.baseRevision };
  await assert.rejects(f.run({ onto }), { message: "merge-base: spawn failed" });
});

// Why: Git reports a full disk with the exit code of a broken object. Neither may its message, which holds a path, go on.
for (const command of ["init", "pack-objects", "fsck", "merge-base"]) {
  test(`a disk that is full during ${command} interrupts the join`, async (t) => {
    const f = fixture(t, {}, { ours: "a" }, { theirs: "b" });
    interruptGit(t, command, 1, "full");
    await assert.rejects(f.run(), { message: `${command}: resources` });
    await f.joined();
  });
}

// Why: Git tells of memory in its own words, and the stored failure of an activity includes the stack.
for (const cause of ["memory", "diskspace", "quota"] as const) {
  test(`a machine without ${cause} interrupts the join and names no folder`, async (t) => {
    const f = fixture(t, {}, { ours: "a" }, { theirs: "b" });
    interruptGit(t, "fsck", 1, cause);
    await assert.rejects(f.run(), { message: "fsck: resources", stack: "fsck: resources" });
  });
}

// Why: a source that Git can't read fails before the check begins. That failure is stored too.
test("a failure while the join is made names only Git's step", async (t) => {
  const f = fixture(t, {}, { ours: "a" }, { theirs: "b" });
  interruptGit(t, "pack-objects", 1, "broken");
  await assert.rejects(f.run(), { message: "Git failed: pack-objects", stack: "Git failed: pack-objects" });
});

// Why: a folder that stays is removed later. Its error would replace what was found, and a refusal would be tried again.
test("a work folder that cannot be removed hides no finding", async (t) => {
  const f = fixture(t, {}, { ours: "synthetic" }, { theirs: "b" });
  failRemovals(t, 1, "work-");
  assert.deepEqual((await f.run({}, ["synthetic"], {}, true)).made, { variant: "refused", kind: "secret_detected" });
});

// Why: a folder that can't be made is retried, and Node's own message would carry its path into the stored failure.
test("a folder that cannot be made gives only the code", async (t) => {
  const f = fixture(t, {}, { ours: "a" }, { theirs: "b" });
  await assert.rejects(f.run({ workPath: join(f.root, "missing", "work") }), {
    message: "The file system failed: ENOENT",
  });
});

// Why: another attempt would produce the same invalid summary. Only the step may go in the reason.
test("an invalid summary refuses the join and names the step", async (t) => {
  const f = fixture(t, {}, { ours: "a" }, { theirs: "b" });
  const { made } = await f.run({ repository: "invalid id" });
  assert.deepEqual(made, { variant: "refused", kind: "untrusted_fetch:summary" });
});

// Why: content that a push must never hold stays refused. Taken for an interruption, it would be tried for hours.
test("a join of a change that declares a submodule is refused at once", async (t) => {
  const f = fixture(t, {}, { ".gitmodules": '[submodule "x"]\n path = x\n url = ../x\n' }, { theirs: "b" });
  const { made } = await f.run();
  assert.deepEqual(made, { variant: "refused", kind: "untrusted_fetch:object" });
});

// Why: the activity can repeat an unfinished scan or write, but a finding must end it.
test("a scan timeout and a failed write interrupt a join, a finding refuses it", async (t) => {
  const f = fixture(t, {}, { ours: "synthetic" }, { theirs: "b" });
  const scanner = { scan: async () => err({ kind: "timeout" as const, limitMs: 1 }) };
  await assert.rejects(f.run({}, [], { scanner }), (error: Error) => {
    assert.equal(error.message, "scan: timeout");
    assert.doesNotMatch(inspect(error, { showHidden: true, depth: 9 }), /synthetic|tests/);
    return true;
  });
  const exited = { scan: async () => err({ kind: "engine-failed" as const, exitCode: 2, signal: null }) };
  await assert.rejects(f.run({}, [], { scanner: exited }), { message: "scan: engine-failed" });
  for (const error of [
    { kind: "workspace-failed" as const, code: "ENOSPC" },
    { kind: "binary-unreadable" as const, code: "EMFILE" },
  ])
    await assert.rejects(f.run({}, [], { scanner: { scan: async () => err(error) } }), {
      message: `scan: ${error.code}`,
    });
  const missing = { scan: async () => err({ kind: "binary-unreadable" as const, code: "ENOENT" }) };
  assert.deepEqual((await f.run({}, [], { scanner: missing })).made, { variant: "refused", kind: "scan_failed" });
  const stage = async () => {
    throw new Error("private location");
  };
  await assert.rejects(f.run({}, [], { stage }), { message: "stage: failed" });
  assert.deepEqual((await f.run({}, ["synthetic"])).made, { variant: "refused", kind: "secret_detected" });
  assert.deepEqual(
    readdirSync(f.root).filter((name) => /^(work|joined)-/.test(name)),
    [],
  );
});
