import assert from "node:assert/strict";
import childProcess, { execFileSync } from "node:child_process";
import {
  chmodSync,
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import fs from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { type TestContext, test } from "node:test";
import { deflateSync, inflateSync } from "node:zlib";
import { digest } from "@acharapakha/factory-contracts/digest";
import { err, ok } from "@acharapakha/factory-contracts/kernel";
import * as session from "../src/activities/host/index.ts";

type Part = session.CompositionRequest["contributions"][number];

function fixture(t: TestContext, format = "sha1", folder = "") {
  const temporary = mkdtempSync(join(tmpdir(), "compose-"));
  t.after(() => rmSync(temporary, { recursive: true, force: true }));
  const root = join(temporary, folder);
  mkdirSync(root, { recursive: true });
  const source = join(root, "source");
  mkdirSync(source);
  const command = (cwd: string, args: string[], input?: Buffer) =>
    execFileSync(
      "git",
      ["-c", "core.hooksPath=/dev/null", "-c", "user.name=Test", "-c", "user.email=test@example.org", ...args],
      {
        cwd,
        input,
        encoding: "utf8",
        env: {
          PATH: "/usr/bin:/bin:/usr/local/bin:/opt/homebrew/bin",
          HOME: "/nonexistent",
          GIT_CONFIG_NOSYSTEM: "1",
          GIT_CONFIG_GLOBAL: "/dev/null",
          GIT_AUTHOR_DATE: "@1790000000 +0000",
          GIT_COMMITTER_DATE: "@1790000000 +0000",
        },
      },
    ).trim();
  const git = (cwd: string, ...args: string[]) => command(cwd, args);
  git(source, "init", "-q", "--template=", "--initial-branch=main", `--object-format=${format}`);
  let next = 0;
  function seal(index: number, startHead: string, files: Record<string, string | null>, executable?: string) {
    if (startHead) git(source, "checkout", "-q", "--detach", startHead);
    for (const [name, value] of Object.entries(files)) {
      const path = join(source, name);
      mkdirSync(dirname(path), { recursive: true });
      if (value === null) rmSync(path);
      else if (value.startsWith("link:")) symlinkSync(value.slice(5), path);
      else writeFileSync(path, value);
    }
    if (executable) chmodSync(join(source, executable), 0o755);
    git(source, "add", "-A");
    const journalId = `turn-${++next}`;
    git(source, "commit", "-qm", journalId, "--allow-empty");
    const headRevision = git(source, "rev-parse", "HEAD");
    git(root, "clone", "-q", "--bare", source, `${journalId}.git`);
    return { index, startHead, headRevision, journalId };
  }
  const base = seal(0, "", { old: "old", run: "script" });
  const { headRevision: w, journalId } = seal(0, base.headRevision, { writer: "kept" });
  const writer = { headRevision: w, journalId };
  // Build entries that can't be checked out portably.
  function extraEntry(mode: string, id: string, name: Buffer) {
    const listing = git(source, "ls-tree", w);
    const tree = command(
      source,
      ["mktree", "-z", "--missing"],
      Buffer.concat([Buffer.from(`${listing.replaceAll("\n", "\0")}\0${mode} ${id}\t`), name, Buffer.of(0)]),
    );
    const headRevision = git(source, "commit-tree", tree, "-p", w, "-m", "extra");
    const journalId = `turn-${++next}`;
    git(root, "clone", "-q", "--bare", source, `${journalId}.git`);
    return { index: 0, startHead: w, headRevision, journalId };
  }
  const itemId = "item";
  const host: session.CompositionHost = {
    projectId: "example",
    store: { list: async () => ok([]), get: async (name) => err({ kind: "not_found", name }) },
    activeValues: () => ({
      provider: [Buffer.from("synthetic-login")],
      rotated: [],
      runToken: Buffer.from("synthetic-token"),
    }),
    scanner: { scan: async () => ok([]) },
    quarantine: async () => {},
    contain: async () => {},
    policy: async () => ({
      repository: "repo",
      branch: "work",
      protectedPaths: ["private/**"],
      maskedPaths: ["masked"],
      contractTests: ["contract"],
      amendedTests: [],
      poc: [],
      labels: { untrusted: true, uSources: ["run"], sensitive: false, sSources: [] },
    }),
  };
  const run = (contributions: Part[], options: Partial<session.CompositionRequest> = {}) =>
    session.composeHelpers(host, {
      root,
      itemId,
      writerRunId: "writer",
      planDigest: digest("plan"),
      writer,
      contributions,
      ...options,
    });
  async function composed(parts: Part[], options: Partial<session.CompositionRequest> = {}) {
    const made = await run(parts, options);
    assert.ok(made.ok, JSON.stringify(made));
    const ref = made.value;
    assert.ok(ref.kind === "composed");
    return { ref, path: session.compositionPath(root, options.itemId ?? itemId, ref.key) };
  }
  const published = () =>
    readdirSync(join(root, "composed"), { recursive: true, encoding: "utf8" }).filter((path) => path.includes("/"));
  return { root, git, seal, extraEntry, base, w, writer, run, composed, published, host, itemId, source };
}

for (const format of ["sha1", "sha256"]) {
  // Why: retries, even concurrent ones, must pin the same bytes and only expose one complete copy.
  test(`reversed completion, simultaneous publication and a repeat agree in ${format}`, async (t) => {
    const { w, git, seal, composed, published, source, root } = fixture(t, format);
    const a = seal(0, w, { old: null, "data/file": "\0binary" }, "run");
    const b = seal(2, w, { shortcut: "link:data/file" });
    const [one, two] = await Promise.all([composed([b, a]), composed([a, b])]);
    assert.deepEqual(one, two);
    assert.deepEqual(await composed([a, b]), one);
    const {
      path,
      ref: { headRevision: id },
    } = one;
    assert.equal(published().filter((name) => name.split("/").length === 2).length, 1);
    const expected = seal(3, w, { old: null, "data/file": "\0binary", shortcut: "link:data/file" }, "run");
    assert.equal(git(path, "rev-parse", `${id}^{tree}`), git(source, "rev-parse", `${expected.headRevision}^{tree}`));
    assert.equal(git(path, "log", "-1", "--format=%P", id), w);
    assert.equal(git(path, "log", "-1", "--format=%s", id), "Combine helper changes");
    // A fresh build has the same commit, even under a different key.
    for (const options of [{ planDigest: digest("other") }, { writerRunId: "another" }]) {
      const other = await composed([b, a], options);
      assert.notEqual(other.path, path);
      assert.equal(other.ref.headRevision, id);
    }
    assert.ok(existsSync(join(root, `${a.journalId}.git`)));
  });
}

// Why: both arms inherit the same edit. Counting it twice would refuse the diamond or restore an unrelated file.
test("a diamond applies each pinned difference once and can itself be a start", async (t) => {
  const { w, seal, composed, git, source, run } = fixture(t);
  const a = seal(0, w, { old: "edited" });
  const b = seal(1, a.headRevision, { b: "two" });
  const c = seal(2, a.headRevision, { c: "three" });
  const { path, ref } = await composed([c, b, a]);
  git(source, "fetch", "-q", path, ref.headRevision);
  const d = seal(3, ref.headRevision, { d: "four" });
  assert.deepEqual(
    await run([d, c, a, b]),
    ok({ kind: "journal", journalId: d.journalId, headRevision: d.headRevision }),
  );
  assert.equal(git(path, "ls-tree", "--name-only", ref.headRevision), "b\nc\nold\nrun\nwriter");
  assert.equal(git(path, "show", `${ref.headRevision}:old`), "edited");
});

// Why: an empty round and a linear plan need no synthetic evidence.
test("no change returns the writer, including an intake base, and an exact head keeps its journal", async (t) => {
  const { w, writer, seal, run, root } = fixture(t);
  assert.deepEqual(await run([seal(0, w, {})]), ok({ kind: "writer", ...writer }));
  assert.deepEqual(
    await run([], { writer: { headRevision: w }, intakePath: join(root, `${writer.journalId}.git`) }),
    ok({ kind: "writer", headRevision: w }),
  );
  const a = seal(0, w, { a: "a" });
  const same = seal(1, a.headRevision, {});
  for (const parts of [[a], [same, a]])
    assert.deepEqual(await run(parts), ok({ kind: "journal", journalId: a.journalId, headRevision: a.headRevision }));
});

// Why: Git keeps its temporary pack where it reads. In a shared copy that vanishes under another reader.
test("a sealed copy is only read", async (t) => {
  const { root, w, writer, seal, composed } = fixture(t);
  const parts = [seal(0, w, { a: "a" }), seal(1, w, { b: "b" })];
  const folders = [writer, ...parts].flatMap(({ journalId }) =>
    ["objects", "objects/pack"].map((name) => join(root, `${journalId}.git`, name)),
  );
  for (const folder of folders) chmodSync(folder, 0o500);
  try {
    const { path } = await composed(parts);
    assert.ok(existsSync(path));
  } finally {
    for (const folder of folders) chmodSync(folder, 0o700);
  }
});

// Why: Git splits a list of folders at colons, and one part could then name the folder of everything imported before.
for (const folder of ["plain", 'a\u0001:objects:"b\\ü'])
  test(`an object that only another sealed copy has is missing below ${JSON.stringify(folder)}`, async (t) => {
    const { w, writer, seal, composed, run } = fixture(t, "sha1", folder);
    const a = seal(0, w, { a: "a" });
    const b = seal(1, w, { b: "b" });
    await composed([a, b]);
    const elsewhere = { ...a, index: 2, journalId: writer.journalId };
    assert.deepEqual(await run([a, b, elsewhere]), err({ kind: "missing_object" }));
  });

// Why: a good sibling or a cached result cannot stand in for a missing sealed input.
test("requires every mirror, object and ancestry proof within budget", async (t) => {
  const { root, w, base, seal, run, published, writer } = fixture(t);
  const a = seal(0, w, { a: "a" });
  const b = seal(1, w, { b: "b" });
  const foreign = seal(2, base.headRevision, { c: "c" });
  assert.deepEqual(await run([a], { writer: { ...writer, journalId: "missing" } }), err({ kind: "missing_mirror" }));
  assert.deepEqual(await run([a, { ...b, journalId: "missing" }]), err({ kind: "missing_mirror" }));
  mkdirSync(join(root, "empty.git"));
  assert.deepEqual(await run([a, { ...b, journalId: "empty" }]), err({ kind: "missing_mirror" }));
  assert.deepEqual(await run([{ ...a, headRevision: "1".repeat(w.length) }]), err({ kind: "missing_object" }));
  assert.deepEqual(await run([{ ...a, startHead: "2".repeat(w.length) }]), err({ kind: "missing_object" }));
  assert.deepEqual(await run([foreign]), err({ kind: "ancestry" }));
  assert.deepEqual(await run([{ ...foreign, startHead: w }]), err({ kind: "ancestry" }));
  assert.deepEqual(await run([{ ...a, startHead: base.headRevision }]), err({ kind: "ancestry" }));
  assert.deepEqual(await run([a, { ...b, startHead: a.headRevision }]), err({ kind: "ancestry" }));
  assert.deepEqual(await run([a, a]), err({ kind: "invalid_input" }));
  assert.deepEqual(await run([{ ...a, journalId: "../outside" }]), err({ kind: "invalid_input" }));
  const sizes = [writer, a].map(({ journalId }) => {
    const objects = join(root, `${journalId}.git`, "objects");
    return readdirSync(objects, { recursive: true, encoding: "utf8" }).reduce((sum, name) => {
      const item = lstatSync(join(objects, name));
      return sum + (item.isFile() ? item.size : 0);
    }, 0);
  });
  for (const maxBytes of [1, Math.max(...sizes)])
    assert.deepEqual(await run([a], { maxBytes }), err({ kind: "too_large" }));
  assert.deepEqual(published(), []);
});

// Why: Git can peel a tag while reading a commit. A pin must name the commit itself.
test("a tag cannot stand in for the writer's commit", async (t) => {
  const { root, git, writer, run } = fixture(t);
  const path = join(root, `${writer.journalId}.git`);
  git(path, "tag", "-am", "release", "release", writer.headRevision);
  const headRevision = git(path, "rev-parse", "release");
  assert.deepEqual(await run([], { writer: { ...writer, headRevision } }), err({ kind: "missing_object" }));
});

// Why: the checkout can fold names. Neither an identical edit nor a file replacing a directory makes overlap safe.
test("rejects equal and nested folded paths and stale old entries", async (t) => {
  const { w, seal, run, published } = fixture(t);
  const a = seal(0, w, { Straße: "one" });
  for (const name of ["Straße", "STRASSE", "strasse/file"]) {
    assert.deepEqual(await run([a, seal(1, w, { [name]: "one" })]), err({ kind: "overlap" }));
  }
  for (const pin of [seal(1, w, { old: "other" }), seal(1, w, {}, "old")])
    assert.deepEqual(await run([seal(2, pin.headRevision, { old: "later" })]), err({ kind: "old_entry" }));
  // Git's index would silently remove the writer's file when putting a child in its place.
  const removed = seal(1, w, { old: null });
  assert.deepEqual(await run([seal(2, removed.headRevision, { "old/file": "later" })]), err({ kind: "tree_mismatch" }));
  assert.deepEqual(published(), []);
});

// Why: links safe on separate arms can lead into a protected folder together. Reuse must pass inspection too.
test("checks links, masks, contract tests and secrets before releasing any result", async (t) => {
  const { w, seal, run, published, host } = fixture(t);
  const a = seal(0, w, { a: "link:b/file" });
  assert.deepEqual(await run([a, seal(1, w, { b: "link:private" })]), err({ kind: "protected_path" }));
  const calls: string[] = [];
  host.quarantine = async (bytes) => {
    calls.push(Buffer.from(bytes).includes("synthetic-login") ? "secret" : "other");
  };
  host.contain = async (reason) => {
    calls.push(reason);
  };
  for (const [name, text, kind] of [
    ["out", "link:../out", "protected_path"],
    ["masked/file", "x", "masked_path"],
    ["contract", "x", "contract_unamended"],
    ["secret", "synthetic-login", "exact_match"],
  ] as const) {
    assert.deepEqual(await run([seal(1, w, { [name]: text })]), err({ kind }));
  }
  assert.deepEqual(calls, ["secret", "exact_match"]);
  assert.deepEqual(published(), []);
});

// Why: a name alone proves nothing about the winner of a publication race.
test("a damaged publication is refused and never repaired", async (t) => {
  const { w, seal, composed, run } = fixture(t);
  const parts = [seal(0, w, { a: "a" }), seal(1, w, { b: "b" })];
  const { path } = await composed(parts);
  rmSync(join(path, "HEAD"));
  assert.deepEqual(await run(parts), err({ kind: "tree_mismatch" }));
  writeFileSync(join(path, "HEAD"), "ref: refs/heads/main\n");
  rmSync(join(path, "objects"), { recursive: true });
  assert.deepEqual(await run(parts), err({ kind: "tree_mismatch" }));
  assert.ok(!existsSync(join(path, "objects")));
  // POSIX rename can overwrite an empty directory.
  rmSync(path, { recursive: true });
  mkdirSync(path);
  assert.deepEqual(await run(parts), err({ kind: "tree_mismatch" }));
  assert.deepEqual(readdirSync(path), []);
});

// Why: a dead caller can leave a partial copy. Cleanup must retain all sources of an active item.
test("the item sweep removes finished and partial copies only after the item ends", async (t) => {
  const { root, w, seal, composed, itemId } = fixture(t);
  const parts = [seal(0, w, { a: "a" }), seal(1, w, { b: "b" })];
  const open = await composed(parts);
  const ended = await composed(parts, { itemId: "ended" });
  for (const { path } of [open, ended]) mkdirSync(`${path}.work-abandoned`);
  assert.deepEqual(await composed(parts), open);
  assert.deepEqual(
    (await session.removeEndedMirrors(root, async () => [])).sort(),
    parts
      .map((p) => p.journalId)
      .concat("turn-1", "turn-2")
      .sort(),
  );
  const starting = dirname(session.compositionPath(root, "starting", digest("key")));
  await session.removeEndedCompositions(root, async () => {
    mkdirSync(starting, { mode: 0o700 });
    return [itemId];
  });
  assert.ok(existsSync(starting));
  assert.ok(existsSync(open.path) && existsSync(`${open.path}.work-abandoned`));
  assert.ok(!existsSync(dirname(ended.path)));
  await session.removeEndedCompositions(root, async () => []);
  assert.ok(!existsSync(dirname(open.path)));
});

// Why: a sealed commit can refer to an unsupported entry or an absent blob.
test("distinguishes unsupported entries from missing objects", async (t) => {
  const { extraEntry, w, source, git, run, published } = fixture(t);
  for (const [part, kind] of [
    [extraEntry("160000 commit", w, Buffer.from("module")), "unsupported"],
    [extraEntry("100644 blob", git(source, "rev-parse", `${w}:old`), Buffer.of(255)), "unsupported"],
    [extraEntry("100644 blob", "3".repeat(w.length), Buffer.from("missing")), "missing_object"],
  ] as const) {
    assert.deepEqual(await run([part]), err({ kind }));
  }
  assert.deepEqual(published(), []);
});

// Why: every refusal withholds the bytes, but only an outage can be retried.
test("distinguishes scanner outages, limits and findings", async (t) => {
  const { w, seal, run, host, published } = fixture(t);
  const parts = [seal(0, w, { a: "one" }), seal(1, w, { b: "two" })];
  const reasons: string[] = [];
  host.contain = async (reason) => {
    reasons.push(reason);
  };
  const cases: [session.CompositionHost["scanner"]["scan"], string, string][] = [
    [
      async () => {
        throw new Error("unavailable");
      },
      "interrupted",
      "scan_failed",
    ],
    [async () => err({ kind: "timeout", limitMs: 1 }), "interrupted", "scan_failed"],
    [async () => err({ kind: "input-too-large", size: 2, limit: 1 }), "too_large", "scan_failed"],
    [
      async () => ok([{ kind: "rule", rule: "test", startLine: 1, endLine: 1, startColumn: 1, endColumn: 1 }]),
      "secret_detected",
      "secret_detected",
    ],
  ];
  for (const [scan, kind, reason] of cases) {
    host.scanner.scan = scan;
    assert.deepEqual(await run(parts), err({ kind }));
    assert.deepEqual(reasons.splice(0), [reason]);
  }
  host.scanner.scan = async () => ok([]);
  // The patch and raw blob fit individually, but together exceed the scan limit.
  assert.deepEqual(await run([seal(0, w, { large: "x".repeat(5 * 1024 ** 2) })]), err({ kind: "too_large" }));
  assert.deepEqual(reasons, ["scan_failed"]);
  assert.deepEqual(published(), []);
});

// Why: a link must never redirect a build or a sweep to another folder.
test("refuses links at both composition folders", async (t) => {
  const { root, itemId, run } = fixture(t);
  const folder = join(root, "composed");
  const item = dirname(session.compositionPath(root, itemId, digest("key")));
  const target = join(root, "target");
  mkdirSync(target, { mode: 0o700 });
  const keep = join(target, "a".repeat(64));
  mkdirSync(keep);
  for (const path of [folder, item]) {
    mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
    symlinkSync(target, path);
    assert.deepEqual(await run([]), err({ kind: "invalid_input" }));
    await assert.rejects(session.removeEndedCompositions(root, async () => []));
    assert.deepEqual(readdirSync(target), ["a".repeat(64)]);
    assert.ok(lstatSync(path).isSymbolicLink());
    rmSync(path);
  }
});

// Why: one stuck item must not keep every later item forever.
test("reports all removal failures once after trying every ended item", async (t) => {
  const { root } = fixture(t);
  const folder = join(root, "composed");
  for (const name of ["a", "b", "c"]) mkdirSync(join(folder, name.repeat(64)), { recursive: true, mode: 0o700 });
  const remove = fs.rm;
  const attempted: string[] = [];
  t.mock.method(fs, "rm", async (...args: Parameters<typeof remove>) => {
    attempted.push(String(args[0]));
    if (attempted.length <= 2) throw new Error("busy");
    return remove(...args);
  });
  await assert.rejects(
    session.removeEndedCompositions(root, async () => []),
    (error) => error instanceof AggregateError && error.errors.length === 2,
  );
  assert.equal(attempted.length, 3);
  assert.deepEqual(
    readdirSync(folder)
      .map((name) => join(folder, name))
      .sort(),
    attempted.slice(0, 2).sort(),
  );
});

// Why: every partial pack has to connect to the writer, including a start different from every selected head.
test("fsck checks the writer and every pinned start and head together", async (t) => {
  const { w, seal, run, git, source, root, itemId, host } = fixture(t);
  const start = seal(0, w, {});
  const a = seal(1, start.headRevision, { a: "one" });
  const b = seal(2, w, { b: "two" });
  const policy = host.policy;
  let packed = 0;
  host.policy = async (head) => {
    const folder = dirname(session.compositionPath(root, itemId, digest("key")));
    const work = readdirSync(folder).find((name) => name.includes(".work-"));
    assert.ok(work);
    const counts = git(join(folder, work), "count-objects", "-v");
    packed = Number(/^in-pack: (\d+)$/m.exec(counts)?.[1]);
    return policy(head);
  };
  const calls = t.mock.method(childProcess, "execFile");
  assert.ok((await run([a, b])).ok);
  // The arms add distinct objects, so the packs should contain the writer's history exactly once.
  assert.equal(packed, git(source, "rev-list", "--objects", a.headRevision, b.headRevision).split("\n").length);
  const check = calls.mock.calls.find(({ arguments: args }) => Array.isArray(args[1]) && args[1].includes("fsck"));
  const args = check?.arguments[1];
  assert.ok(Array.isArray(args));
  for (const id of [w, start.headRevision, a.headRevision, b.headRevision]) assert.ok(args.includes(id), id);
});

// Why: a killed process says nothing about a sealed object's existence.
test("Git interruptions during import, ancestry, inspection and publication can be retried", async (t) => {
  const { w, seal, run, composed } = fixture(t);
  const parts = [seal(0, w, { a: "one" }), seal(1, w, { b: "two" })];
  await composed(parts);
  let command = "";
  let remaining = 0;
  const execute = childProcess.execFile;
  t.mock.method(
    childProcess,
    "execFile",
    (
      file: string,
      args: string[],
      options: childProcess.ExecFileOptionsWithBufferEncoding,
      callback: (error: childProcess.ExecFileException | null, stdout: Buffer, stderr: Buffer) => void,
    ) => {
      if (args.includes(command) && --remaining === 0)
        return execute(process.execPath, ["-e", 'process.kill(process.pid, "SIGKILL")'], options, callback);
      return execute(file, args, options, callback);
    },
  );
  for (const [name, n] of [
    ["pack-objects", 2],
    ["fsck", 1],
    ["merge-base", 1],
    ["fsck", 2],
    ["fsck", 3],
  ] as const) {
    command = name;
    remaining = n;
    assert.deepEqual(await run(parts), err({ kind: "interrupted" }), `${name} #${n}`);
  }
});

// Why: an unreadable mirror can recover even when it has not changed.
test("a disk error reading a sealed mirror is retryable", async (t) => {
  const { root, writer, run } = fixture(t);
  const stat = fs.lstat;
  t.mock.method(fs, "lstat", async (...args: Parameters<typeof stat>) => {
    if (args[0] === join(root, `${writer.journalId}.git`))
      throw Object.assign(new Error("read failed"), { code: "EIO" });
    return stat(...args);
  });
  assert.deepEqual(await run([]), err({ kind: "interrupted" }));
});

// A failure while withholding the bytes cannot establish what the scan would have found.
for (const step of ["quarantine", "contain"] as const)
  test(`an outage during ${step} interrupts composition`, async (t) => {
    const { w, seal, host, run } = fixture(t);
    const parts = [seal(0, w, { a: "one" })];
    host.scanner.scan = async () => err({ kind: "timeout", limitMs: 1 });
    host[step] = async () => {
      throw new Error("unavailable");
    };
    assert.deepEqual(await run(parts), err({ kind: "interrupted" }));
    host.scanner.scan = async () => ok([]);
    assert.ok((await run(parts)).ok);
  });

test("a missing executable during import or publication does not prove a missing mirror", async (t) => {
  const { w, seal, composed, run } = fixture(t);
  const parts = [seal(0, w, { a: "one" }), seal(1, w, { b: "two" })];
  await composed(parts);
  const exec = childProcess.execFile;
  let folder = ".git";
  t.mock.method(
    childProcess,
    "execFile",
    (
      file: string,
      args: string[],
      options: childProcess.ExecFileOptionsWithBufferEncoding,
      callback: (error: childProcess.ExecFileException | null, stdout: Buffer, stderr: Buffer) => void,
    ) => {
      if (args.includes("pack-objects") && String(options.cwd).endsWith(`/${folder}`))
        throw Object.assign(new Error("command unavailable"), { code: "ENOENT" });
      return exec(file, args, options, callback);
    },
  );
  assert.deepEqual(await run(parts), err({ kind: "interrupted" }));
  folder = "verify";
  assert.deepEqual(await run(parts), err({ kind: "interrupted" }));
});

// Git can silently skip a pack when it cannot open either file.
for (const store of ["source", "publication"]) {
  for (const suffix of [".idx", ".pack"]) {
    test(`an unreadable ${suffix} in the ${store} interrupts composition until readable again`, async (t) => {
      const { root, git, w, seal, run, composed } = fixture(t);
      const a = seal(0, w, { a: "one" });
      const parts = [a, seal(1, w, { b: "two" })];
      const path = store === "source" ? join(root, `${a.journalId}.git`) : (await composed(parts)).path;
      if (store === "source") git(path, "repack", "-ad");
      const packs = join(path, "objects", "pack");
      const name = readdirSync(packs).find((file) => file.endsWith(suffix));
      assert.ok(name);
      const file = join(packs, name);
      const mode = lstatSync(file).mode;
      chmodSync(file, 0);
      try {
        assert.deepEqual(await run(parts), err({ kind: "interrupted" }));
      } finally {
        chmodSync(file, mode);
      }
      await composed(parts);
    });
  }
}

test("a superseded policy request interrupts composition without invalidating the inputs", async (t) => {
  const { w, seal, host, run } = fixture(t);
  const parts = [seal(0, w, { a: "one" })];
  const policy = host.policy;
  host.policy = async () => {
    throw new session.Refusal("attempt_superseded");
  };
  assert.deepEqual(await run(parts), err({ kind: "interrupted" }));
  host.policy = policy;
  assert.ok((await run(parts)).ok);
});

// A successful batch lookup can still warn that Git could not read the store.
test("a missing object needs a clean answer from cat-file", async (t) => {
  const { w, writer, run } = fixture(t);
  const exec = childProcess.execFile;
  t.mock.method(
    childProcess,
    "execFile",
    (
      file: string,
      args: string[],
      options: childProcess.ExecFileOptionsWithBufferEncoding,
      callback: (error: childProcess.ExecFileException | null, stdout: Buffer, stderr: Buffer) => void,
    ) => {
      if (args.includes("--batch-check"))
        return exec(file, args, options, (error, stdout) => callback(error, stdout, Buffer.from("read error")));
      return exec(file, args, options, callback);
    },
  );
  assert.deepEqual(
    await run([], { writer: { ...writer, headRevision: "1".repeat(w.length) } }),
    err({ kind: "interrupted" }),
  );
});

test("exhausting the exact comparison's decode budget is a size refusal", async (t) => {
  const { w, seal, run } = fixture(t);
  // A URL escape and a plus make two decoded views of the same long hex string.
  const encoded = `%41+${"41".repeat(100_000)}`;
  assert.deepEqual(await run([seal(0, w, { encoded })]), err({ kind: "too_large" }));
});

// With an intact header Git names the damaged commit as it does a missing one, but still finds it.
test("a damaged commit that Git still finds is not a missing one", async (t) => {
  const { root, w, seal, run } = fixture(t);
  const a = seal(0, w, { a: "one" });
  const id = a.headRevision;
  const file = join(root, `${a.journalId}.git`, "objects", id.slice(0, 2), id.slice(2));
  const content = inflateSync(readFileSync(file));
  content.write("x", content.indexOf(0) + 1);
  rmSync(file);
  writeFileSync(file, deflateSync(content));
  assert.deepEqual(await run([a]), err({ kind: "interrupted" }));
});
