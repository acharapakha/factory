import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { type TestContext, test } from "node:test";
import { digest } from "@acharapakha/factory-contracts/digest";
import { err, ok } from "@acharapakha/factory-contracts/kernel";
import * as session from "../src/activities/host/index.ts";

type Part = session.CompositionRequest["contributions"][number];

function fixture(t: TestContext, format = "sha1") {
  const root = mkdtempSync(join(tmpdir(), "compose-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const source = join(root, "source");
  mkdirSync(source);
  const git = (cwd: string, ...args: string[]) =>
    execFileSync(
      "git",
      ["-c", "core.hooksPath=/dev/null", "-c", "user.name=Test", "-c", "user.email=test@example.org", ...args],
      {
        cwd,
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
  return { root, git, seal, base, w, writer, run, composed, published, host, itemId, source };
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
    const other = await composed([b, a], { planDigest: digest("other") });
    assert.notEqual(other.path, path);
    assert.equal(other.ref.headRevision, id);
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
  assert.deepEqual(await run([a]), ok({ kind: "journal", journalId: a.journalId, headRevision: a.headRevision }));
});

// Why: a good sibling or a cached result cannot stand in for a missing sealed input.
test("requires every mirror, object and ancestry proof within budget", async (t) => {
  const { w, base, seal, run, published, writer } = fixture(t);
  const a = seal(0, w, { a: "a" });
  const b = seal(1, w, { b: "b" });
  const foreign = seal(2, base.headRevision, { c: "c" });
  assert.deepEqual(await run([a], { writer: { ...writer, journalId: "missing" } }), err({ kind: "missing_mirror" }));
  assert.deepEqual(await run([a, { ...b, journalId: "missing" }]), err({ kind: "missing_mirror" }));
  assert.deepEqual(await run([{ ...a, headRevision: "1".repeat(w.length) }]), err({ kind: "missing_object" }));
  assert.deepEqual(await run([{ ...a, startHead: "2".repeat(w.length) }]), err({ kind: "missing_object" }));
  assert.deepEqual(await run([foreign]), err({ kind: "ancestry" }));
  assert.deepEqual(await run([{ ...foreign, startHead: w }]), err({ kind: "ancestry" }));
  assert.deepEqual(await run([{ ...a, startHead: base.headRevision }]), err({ kind: "ancestry" }));
  assert.deepEqual(await run([a, { ...b, startHead: a.headRevision }]), err({ kind: "ancestry" }));
  assert.deepEqual(await run([a, a]), err({ kind: "invalid_input" }));
  assert.deepEqual(await run([{ ...a, journalId: "../outside" }]), err({ kind: "invalid_input" }));
  assert.deepEqual(await run([a], { maxBytes: 1 }), err({ kind: "too_large" }));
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
  const pin = seal(1, w, { old: "other" });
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
  for (const [name, text, kind] of [
    ["out", "link:../out", "protected_path"],
    ["masked/file", "x", "masked_path"],
    ["contract", "x", "contract_unamended"],
    ["secret", "synthetic-login", "exact_match"],
  ] as const) {
    assert.deepEqual(await run([seal(1, w, { [name]: text })]), err({ kind }));
  }
  host.scanner.scan = async () => {
    throw new Error("unavailable");
  };
  assert.deepEqual(await run([a, seal(1, w, { b: "text" })]), err({ kind: "scan_failed" }));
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
  await session.removeEndedCompositions(root, async () => [itemId]);
  assert.ok(existsSync(open.path) && existsSync(`${open.path}.work-abandoned`));
  assert.ok(!existsSync(dirname(ended.path)));
  await session.removeEndedCompositions(root, async () => []);
  assert.ok(!existsSync(dirname(open.path)));
});
