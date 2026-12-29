// The workspace conformance suite. A connector's test file calls `workspaceConformance` with a factory for a
// fresh workspace; every case goes through the port, and looks at the folders it returns.
// Dev-only: it registers Bun test cases, so it runs only inside a test process.

import { afterEach, describe, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { deflateSync } from "node:zlib";
import type { Workspace, WorkspaceError, WorkspaceResult } from "./index.ts";

export interface ConformanceWorkspace {
  readonly workspace: Workspace;
  /** An empty folder for the suite's repositories. */
  readonly scratch: string;
  readonly dispose: () => Promise<void>;
}

const LOGIN = "https://user:planted-login@example.invalid/repo.git";

/** A small Git fixture written as loose objects, without a checkout or executable hooks. */
function repository(scratch: string) {
  const path = join(scratch, "source");
  const metadata = join(path, ".git");
  mkdirSync(join(metadata, "refs/heads"), { recursive: true });
  mkdirSync(join(metadata, "hooks"));
  writeFileSync(join(metadata, "HEAD"), "ref: refs/heads/main\n");
  writeFileSync(join(metadata, "config"), `[remote "origin"]\nurl = ${LOGIN}\n`);
  writeFileSync(join(metadata, "hooks/post-checkout"), "planted hook");
  function object(type: string, data: Buffer) {
    const bytes = Buffer.concat([Buffer.from(`${type} ${data.length}\0`), data]);
    const id = createHash("sha1").update(bytes).digest("hex");
    const folder = join(metadata, "objects", id.slice(0, 2));
    mkdirSync(folder, { recursive: true });
    writeFileSync(join(folder, id.slice(2)), deflateSync(bytes));
    return id;
  }
  function revision(files: Record<string, string>, parent?: string, submodule?: string) {
    const entries = Object.entries(files)
      .sort(([a], [b]) => (a < b ? -1 : 1))
      .flatMap(([name, value]) => [
        Buffer.from(`100644 ${name}\0`),
        Buffer.from(object("blob", Buffer.from(value)), "hex"),
      ]);
    if (submodule) entries.push(Buffer.from("160000 module\0"), Buffer.from(submodule, "hex"));
    const tree = object("tree", Buffer.concat(entries));
    const author = "T <t@example.invalid> 1700000000 +0000";
    const id = object(
      "commit",
      Buffer.from(
        `tree ${tree}\n${parent ? `parent ${parent}\n` : ""}author ${author}\ncommitter ${author}\n\nfixture\n`,
      ),
    );
    writeFileSync(join(metadata, "refs/heads/main"), `${id}\n`);
    return id;
  }
  const first = revision({ "file.txt": "first\n" });
  const head = revision({ "file.txt": "second\n" }, first);
  return { path, head, first, revision };
}

function value<T>(result: WorkspaceResult<T>): T {
  if (!result.ok) expect.unreachable(`expected success, got ${JSON.stringify(result.error)}`);
  return result.value;
}
function failure<T>(result: WorkspaceResult<T>): WorkspaceError["kind"] {
  if (result.ok) expect.unreachable("expected a failure, got success");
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
      if (!(one.workspace && two.workspace)) expect.unreachable();
      expect(readFileSync(join(one.workspace, "file.txt"), "utf8")).toBe("first\n");
      expect(readFileSync(join(two.workspace, "file.txt"), "utf8")).toBe("second\n");
      for (const [root, revision] of [
        [one.workspace, first],
        [two.workspace, head],
      ] as const) {
        if (!lstatSync(join(root, ".git")).isDirectory()) expect.unreachable("the Git folder is elsewhere");
        if (existsSync(join(root, ".git/objects/info/alternates"))) expect.unreachable("objects are borrowed");
        for (const file of files(root)) expect(lstatSync(file).nlink, `${file} is linked elsewhere`).toBe(1);
        expect(readFileSync(join(root, ".git/HEAD"), "utf8").trim()).toBe("ref: refs/heads/work");
        expect(readFileSync(join(root, ".git/refs/heads/work"), "utf8").trim()).toBe(revision);
      }
    });

    // Why: a login in the copy would be the only secret in the container, and a hook would run there or on the host.
    test("the copy has no remote, no login and no hook", async () => {
      const { workspace, scratch } = await fresh();
      const { path, head } = repository(scratch);
      const made = value(await workspace.prepare({ scope: scope("r"), repository: { path, baseRevision: head } }));
      if (!made.workspace) expect.unreachable();
      expect(readFileSync(join(made.workspace, ".git/config"), "utf8")).not.toMatch(/\[remote /);
      for (const file of files(join(made.workspace, ".git"))) {
        const text = readFileSync(file, "latin1");
        if (!(!text.includes("planted-login") && !text.includes(path))) expect.unreachable(`${file} names the source`);
      }
      if (existsSync(join(made.workspace, ".git/hooks"))) expect.unreachable();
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
        expect(failure(await workspace.prepare({ scope: scope("r"), repository: repo }))).toBe(kind);
        const made = value(await workspace.prepare({ scope: scope("r") }));
        if (made.workspace !== null) expect.unreachable();
        if (existsSync(join(made.home, "..", "..", "workspace"))) expect.unreachable(`${kind} left a workspace`);
        value(await workspace.remove(scope("r")));
      }
    });

    // Why: the push check refuses submodules, and an agent would take a large file's pointer for its content.
    test("a repository with submodules or large file storage is refused", async () => {
      const { workspace, scratch } = await fresh();
      const { path, head, revision } = repository(scratch);
      const submodule = revision({}, head, head);
      const large = revision({ ".gitattributes": "*.bin filter=lfs\n", "a.bin": "pointer\n" }, head);
      for (const [revision, feature] of [
        [submodule, "submodules"],
        [large, "large_file_storage"],
      ] as const)
        expect(
          await workspace.prepare({ scope: scope("r"), repository: { path, baseRevision: revision } }),
        ).toStrictEqual({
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
      if (!made.workspace) expect.unreachable();
      for (const folder of [made.home, made.skills]) expect(readdirSync(folder)).toStrictEqual([]);
      for (const folder of [made.workspace, made.home, made.skills])
        expect(lstatSync(folder).mode & 0o007, `${folder} is open to others`).toBe(0);
      writeFileSync(join(made.home, "left"), "by the agent");
      expect(failure(await workspace.prepare(spec))).toBe("already_prepared");
      const journal = join(made.skills, "..", "journal");
      mkdirSync(journal);
      value(await workspace.remove(spec.scope));
      for (const folder of [made.workspace, made.home, made.skills]) if (existsSync(folder)) expect.unreachable();
      if (!existsSync(journal)) expect.unreachable("the host's own record is gone");
      value(await workspace.remove(spec.scope));
      expect(readdirSync(value(await workspace.prepare(spec)).home)).toStrictEqual([]);
    });

    // Why: the folders belong to the run, so a wrong assignment would delete the files of the right one.
    test("the scope of another assignment removes nothing", async () => {
      const { workspace } = await fresh();
      const made = value(await workspace.prepare({ scope: scope("r") }));
      expect(failure(await workspace.remove({ ...scope("r"), assignmentId: "b" }))).toBe("invalid_spec");
      if (!(existsSync(made.home) && existsSync(made.skills))) expect.unreachable();
      value(await workspace.remove(scope("r")));
    });

    // Why: where names that differ only in case are one file, the copy lacks one and looks changed from the start.
    test("a copy holds every file as committed, or is refused", async () => {
      const { workspace, scratch } = await fresh();
      const { path, revision } = repository(scratch);
      writeFileSync(join(scratch, "content"), "");
      const repo = { path, baseRevision: revision({ "Name.txt": "first", "name.txt": "second" }) };
      const made = await workspace.prepare({ scope: scope("r"), repository: repo });
      const ignoresCase = existsSync(join(scratch, "CONTENT"));
      if (ignoresCase)
        expect(made).toStrictEqual({ ok: false, error: { kind: "unsupported", feature: "file_names_or_contents" } });
      else if (files(value(made).workspace ?? "").filter((file) => /\/name\.txt$/i.test(file)).length !== 2)
        expect.unreachable();
    });

    test("an unsafe scope is refused before anything is created or removed", async () => {
      const { workspace } = await fresh();
      for (const runId of ["..", "a/b", "", ".hidden"]) {
        expect(failure(await workspace.prepare({ scope: scope(runId) }))).toBe("invalid_spec");
        expect(failure(await workspace.remove(scope(runId)))).toBe("invalid_spec");
      }
    });
  });
}
