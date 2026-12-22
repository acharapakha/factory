// The workspace conformance suite. A connector's test file calls `workspaceConformance` with a factory for a
// fresh workspace; every case goes through the port, and looks at the folders it returns.
// Dev-only: it registers node:test cases, so it runs only inside a test process.

import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { chmodSync, existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, test } from "node:test";
import type { Workspace, WorkspaceError, WorkspaceResult } from "./index.ts";

export interface ConformanceWorkspace {
  readonly workspace: Workspace;
  /** An empty folder for the suite's repositories. */
  readonly scratch: string;
  readonly dispose: () => Promise<void>;
}

const LOGIN = "https://user:planted-login@example.invalid/repo.git";

function git(cwd: string, ...args: string[]): string {
  const env = {
    PATH: process.env.PATH,
    GIT_CONFIG_NOSYSTEM: "1",
    GIT_CONFIG_GLOBAL: "/dev/null",
    GIT_AUTHOR_NAME: "a",
    GIT_AUTHOR_EMAIL: "a@example.invalid",
    GIT_COMMITTER_NAME: "a",
    GIT_COMMITTER_EMAIL: "a@example.invalid",
  };
  return execFileSync("git", ["-C", cwd, ...args], { encoding: "utf8", env }).trim();
}

/** A repository with two commits, a login in its remote and a hook that would leave a mark. */
function repository(scratch: string, name = "source") {
  const path = join(scratch, name);
  mkdirSync(path);
  git(path, "init", "--quiet", "--initial-branch=main");
  git(path, "remote", "add", "origin", LOGIN);
  writeFileSync(join(path, "file.txt"), "first\n");
  git(path, "add", ".");
  git(path, "commit", "--quiet", "-m", "one");
  const first = git(path, "rev-parse", "HEAD");
  writeFileSync(join(path, "file.txt"), "second\n");
  git(path, "commit", "--quiet", "-am", "two");
  mkdirSync(join(path, ".git/hooks"), { recursive: true });
  writeFileSync(join(path, ".git/hooks/post-checkout"), `#!/bin/sh\ntouch "${join(scratch, "hook-ran")}"\n`);
  chmodSync(join(path, ".git/hooks/post-checkout"), 0o755);
  return { path, first, head: git(path, "rev-parse", "HEAD") };
}

function value<T>(result: WorkspaceResult<T>): T {
  if (!result.ok) assert.fail(`expected success, got ${JSON.stringify(result.error)}`);
  return result.value;
}
function failure<T>(result: WorkspaceResult<T>): WorkspaceError["kind"] {
  if (result.ok) assert.fail("expected a failure, got success");
  return result.error.kind;
}
const files = (root: string) =>
  readdirSync(root, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => join(entry.parentPath, entry.name));

export function workspaceConformance(label: string, open: () => Promise<ConformanceWorkspace>): void {
  describe(`workspace conformance: ${label}`, () => {
    const opened: ConformanceWorkspace[] = [];
    afterEach(async () => {
      for (const one of opened.splice(0)) await one.dispose();
    });
    async function fresh() {
      const one = await open();
      opened.push(one);
      return one;
    }
    const scope = (runId: string) => ({ projectId: "p", runId, assignmentId: "a" });

    // Why: a shared object or Git folder would let one run change or read what another one works on.
    test("two runs of one repository share no file, and start at their own commit", async () => {
      const { workspace, scratch } = await fresh();
      const { path, first, head } = repository(scratch);
      const one = value(await workspace.prepare({ scope: scope("one"), repository: { path, baseRevision: first } }));
      const two = value(await workspace.prepare({ scope: scope("two"), repository: { path, baseRevision: head } }));
      assert.ok(one.workspace && two.workspace);
      assert.equal(readFileSync(join(one.workspace, "file.txt"), "utf8"), "first\n");
      assert.equal(readFileSync(join(two.workspace, "file.txt"), "utf8"), "second\n");
      for (const [root, revision] of [
        [one.workspace, first],
        [two.workspace, head],
      ] as const) {
        assert.ok(lstatSync(join(root, ".git")).isDirectory(), "the Git folder is elsewhere");
        assert.ok(!existsSync(join(root, ".git/objects/info/alternates")), "objects are borrowed");
        for (const file of files(root)) assert.equal(lstatSync(file).nlink, 1, `${file} is linked elsewhere`);
        assert.equal(git(root, "rev-parse", "HEAD"), revision);
        assert.equal(git(root, "symbolic-ref", "HEAD"), "refs/heads/work");
        assert.equal(git(root, "status", "--porcelain"), "");
      }
      // The copy is complete without its source.
      rmSync(path, { recursive: true });
      assert.equal(git(two.workspace, "rev-list", "--count", "HEAD"), "2");
      git(two.workspace, "fsck", "--strict");
    });

    // Why: a login in the copy would be the only secret in the container, and a hook would run there or on the host.
    test("the copy has no remote, no login and no hook, and no hook ran", async () => {
      const { workspace, scratch } = await fresh();
      const { path, head } = repository(scratch);
      const made = value(await workspace.prepare({ scope: scope("r"), repository: { path, baseRevision: head } }));
      assert.ok(made.workspace);
      assert.equal(git(made.workspace, "remote"), "");
      for (const file of files(join(made.workspace, ".git"))) {
        const text = readFileSync(file, "latin1");
        assert.ok(!text.includes("planted-login") && !text.includes(path), `${file} names the source`);
      }
      assert.ok(!existsSync(join(made.workspace, ".git/hooks")));
      assert.ok(!existsSync(join(scratch, "hook-ran")));
    });

    // Why: a partial folder would pass for a prepared one, and its files would stay on the host.
    test("a refused copy names its reason and leaves no folder", async () => {
      const { workspace, scratch } = await fresh();
      const { path, head } = repository(scratch);
      const gone = "0123456789".repeat(4);
      for (const [repo, kind] of [
        [{ path: join(scratch, "nowhere"), baseRevision: head }, "source_unavailable"],
        [{ path, baseRevision: gone }, "revision_missing"],
        [{ path, baseRevision: "main" }, "invalid_spec"],
        [{ path: LOGIN, baseRevision: head }, "invalid_spec"],
      ] as const) {
        assert.equal(failure(await workspace.prepare({ scope: scope("r"), repository: repo })), kind);
        const made = value(await workspace.prepare({ scope: scope("r") }));
        assert.equal(made.workspace, null);
        assert.ok(!existsSync(join(made.home, "..", "..", "workspace")), `${kind} left a workspace`);
        value(await workspace.remove(scope("r")));
      }
    });

    // Why: the push check refuses submodules, and an agent would take a large file's pointer for its content.
    test("a repository with submodules or large file storage is refused", async () => {
      const { workspace, scratch } = await fresh();
      const { path, head } = repository(scratch);
      git(path, "update-index", "--add", "--cacheinfo", `160000,${head},module`);
      git(path, "commit", "--quiet", "-m", "module");
      const submodule = git(path, "rev-parse", "HEAD");
      git(path, "reset", "--quiet", "--hard", head);
      writeFileSync(join(path, ".gitattributes"), "*.bin filter=lfs\n");
      writeFileSync(join(path, "a.bin"), "pointer\n");
      git(path, "add", ".");
      git(path, "commit", "--quiet", "-m", "large");
      const large = git(path, "rev-parse", "HEAD");
      for (const [revision, feature] of [
        [submodule, "submodules"],
        [large, "large_file_storage"],
      ] as const)
        assert.deepEqual(await workspace.prepare({ scope: scope("r"), repository: { path, baseRevision: revision } }), {
          ok: false,
          error: { kind: "unsupported", feature },
        });
    });

    // Why: the home and skills of a run must start empty, or one run's data reaches the next.
    test("a run's folders are private and empty, are never reused, and go without touching the rest", async () => {
      const { workspace, scratch } = await fresh();
      const { path, head } = repository(scratch);
      const spec = { scope: scope("r"), repository: { path, baseRevision: head } };
      const made = value(await workspace.prepare(spec));
      assert.ok(made.workspace);
      for (const folder of [made.home, made.skills]) assert.deepEqual(readdirSync(folder), []);
      for (const folder of [made.workspace, made.home, made.skills])
        assert.equal(lstatSync(folder).mode & 0o007, 0, `${folder} is open to others`);
      writeFileSync(join(made.home, "left"), "by the agent");
      assert.equal(failure(await workspace.prepare(spec)), "already_prepared");
      const journal = join(made.skills, "..", "journal");
      mkdirSync(journal);
      value(await workspace.remove(spec.scope));
      for (const folder of [made.workspace, made.home, made.skills]) assert.ok(!existsSync(folder));
      assert.ok(existsSync(journal), "the host's own record is gone");
      value(await workspace.remove(spec.scope));
      assert.deepEqual(readdirSync(value(await workspace.prepare(spec)).home), []);
    });

    // Why: the folders belong to the run, so a wrong assignment would delete the files of the right one.
    test("the scope of another assignment removes nothing", async () => {
      const { workspace } = await fresh();
      const made = value(await workspace.prepare({ scope: scope("r") }));
      assert.equal(failure(await workspace.remove({ ...scope("r"), assignmentId: "b" })), "invalid_spec");
      assert.ok(existsSync(made.home) && existsSync(made.skills));
      value(await workspace.remove(scope("r")));
    });

    // Why: where names that differ only in case are one file, the copy lacks one and looks changed from the start.
    test("a copy holds every file as committed, or is refused", async () => {
      const { workspace, scratch } = await fresh();
      const { path } = repository(scratch);
      const content = join(scratch, "content");
      for (const name of ["Name.txt", "name.txt"]) {
        writeFileSync(content, `${name}, with text of its own${name === "Name.txt" ? "" : " that is longer"}\n`);
        const blob = git(path, "hash-object", "-w", content);
        git(path, "-c", "core.ignoreCase=false", "update-index", "--add", "--cacheinfo", `100644,${blob},${name}`);
      }
      git(path, "commit", "--quiet", "-m", "names");
      const repo = { path, baseRevision: git(path, "rev-parse", "HEAD") };
      const made = await workspace.prepare({ scope: scope("r"), repository: repo });
      const ignoresCase = existsSync(join(scratch, "CONTENT"));
      if (ignoresCase)
        assert.deepEqual(made, { ok: false, error: { kind: "unsupported", feature: "file_names_or_contents" } });
      else assert.equal(files(value(made).workspace ?? "").filter((file) => /\/name\.txt$/i.test(file)).length, 2);
    });

    test("an unsafe scope is refused before anything is created or removed", async () => {
      const { workspace } = await fresh();
      for (const runId of ["..", "a/b", "", ".hidden"]) {
        assert.equal(failure(await workspace.prepare({ scope: scope(runId) })), "invalid_spec");
        assert.equal(failure(await workspace.remove(scope(runId))), "invalid_spec");
      }
    });
  });
}
