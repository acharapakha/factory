import "@acharapakha/factory-testkit-processes";
import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import { createHash } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmdirSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative } from "node:path";
import { DatabaseSync } from "node:sqlite";
import {
  addOwn,
  listOwn,
  ownSnapshot,
  ownSuggestionFile,
  readOwnText,
  undoOwn,
} from "@acharapakha/factory-platform/own";
import { type Answer, standInFor } from "@acharapakha/factory-testkit-processes";

interface Tracked {
  bytes: Buffer;
  mode: string;
}

type Tree = Map<string, Tracked>;
interface Commit {
  id: string;
  parent: Commit | undefined;
  tree: Tree;
  message: string;
  author: string;
}
interface Repository {
  index: Tree;
  commits: Map<string, Commit>;
  head?: Commit;
}

const repositories = new Map<string, Repository>();
const beforeGit = new Map<string, () => Promise<void>>();
const approvalsPath = "accepted.yaml";

function worktree(root: string): Tree {
  const tree: Tree = new Map();
  for (const entry of readdirSync(root, { recursive: true, withFileTypes: true })) {
    const absolute = join(entry.parentPath, entry.name);
    const path = relative(root, absolute);
    if (!entry.isFile() || path.startsWith(".git/")) continue;
    const mode = statSync(absolute).mode & 0o100 ? "100755" : "100644";
    tree.set(path, { bytes: readFileSync(absolute), mode });
  }
  return tree;
}

function changes(before: Tree | undefined, after: Tree) {
  return [...new Set([...(before?.keys() ?? []), ...after.keys()])].filter((path) => {
    const old = before?.get(path);
    const next = after.get(path);
    return old?.mode !== next?.mode || (old && next && !old.bytes.equals(next.bytes));
  });
}

function updateTree(tree: Tree, path: string, file: Tracked | undefined) {
  if (file) tree.set(path, file);
  else tree.delete(path);
}

function writeTree(root: string, before: Tree, after: Tree) {
  for (const path of changes(before, after)) {
    const destination = join(root, path);
    const file = after.get(path);
    rmSync(destination, { force: true });
    if (file) {
      mkdirSync(dirname(destination), { recursive: true });
      writeFileSync(destination, file.bytes, { mode: file.mode === "100755" ? 0o700 : 0o600 });
    } else {
      for (
        let folder = dirname(destination);
        folder !== root && readdirSync(folder).length === 0;
        folder = dirname(folder)
      ) {
        rmdirSync(folder);
      }
    }
  }
}

standInFor({
  async git({ args, env, input }): Promise<Answer> {
    const start = args.indexOf("-C");
    const root = args[start + 1];
    const command = args[start + 2];
    if (start < 0 || !root) throw new Error("Missing Git repository");
    const pause = beforeGit.get(root);
    if (pause) {
      beforeGit.delete(root);
      await pause();
    }
    const separator = args.indexOf("--");
    const paths = separator < 0 ? [] : args.slice(separator + 1);
    const inScope = (path: string) => !paths.length || paths.some((p) => path === p || path.startsWith(`${p}/`));
    const no = { status: 1 };
    const locked = (path: string) => existsSync(join(root, ".git", path));

    if (command === "init") {
      mkdirSync(join(root, ".git", "refs", "heads"), { recursive: true });
      writeFileSync(join(root, ".git", "HEAD"), "ref: refs/heads/main\n");
      repositories.set(root, { index: new Map(), commits: new Map() });
      return {};
    }
    const repo = repositories.get(root);
    if (!repo) throw new Error(`Uninitialized Git repository ${root}`);
    const head = repo.head;
    const commit = (message: string): Answer => {
      if (locked("refs/heads/main.lock")) return { status: 128, stderr: "fatal: cannot lock ref 'HEAD'" };
      expect(env.GIT_CONFIG_GLOBAL).toBe("/dev/null");
      expect(env.GIT_CONFIG_NOSYSTEM).toBe("1");
      expect(args.slice(0, start)).toContain("core.hooksPath=/dev/null");
      const next = {
        id: (repo.commits.size + 1).toString(16).padStart(40, "0"),
        parent: head,
        tree: new Map(repo.index),
        message: message.trim(),
        author: `${env.GIT_AUTHOR_NAME} <${env.GIT_AUTHOR_EMAIL}>`,
      };
      repo.commits.set(next.id, next);
      repo.head = next;
      return {};
    };
    const reverse = (target: Commit, affected: string[]) => {
      const current = worktree(root);
      if (changes(target.tree, current).some((path) => affected.includes(path))) return false;
      const next = new Map(current);
      for (const path of affected) updateTree(next, path, target.parent?.tree.get(path));
      writeTree(root, current, next);
      repo.index = next;
      return true;
    };
    const target = repo.commits.get(args.at(-1) ?? "");

    switch (command) {
      case "add": {
        if (locked("index.lock")) return { status: 128, stderr: "fatal: Unable to create 'index.lock'" };
        // Git's -f includes ignored files. The fixture's only ignore rule is *.bin.
        const disk = worktree(root);
        for (const path of new Set([...repo.index.keys(), ...disk.keys()])) {
          if (!inScope(path)) continue;
          if (!args.includes("-f") && path.endsWith(".bin") && disk.has(".gitignore")) continue;
          updateTree(repo.index, path, disk.get(path));
        }
        return {};
      }
      case "ls-files":
        return {
          stdout: [...repo.index]
            .filter(([path]) => inScope(path))
            .map(([path, file]) => `${args.includes("--stage") ? `${file.mode} ` : ""}${path}\0`)
            .join(""),
        };
      case "rev-parse": {
        const name = args.at(-1)?.replace(/\^\{commit\}$/, "");
        const found = name === "HEAD" ? head : repo.commits.get(name ?? "");
        return found ? { stdout: `${found.id}\n` } : no;
      }
      case "diff":
        return { status: changes(head?.tree, repo.index).some(inScope) ? 1 : 0 };
      case "commit":
        return commit(input);
      case "log": {
        if (args.includes("--format=%s")) return target ? { stdout: target.message.split("\n")[0] ?? "" } : no;
        if (!args.includes("-1")) {
          const lines: string[] = [];
          for (let entry = head; entry; entry = entry.parent) {
            lines.push(`${entry.id}\0${1000}\0${entry.message}\0\n`);
          }
          return { stdout: lines.join("") };
        }
        for (let entry = head; entry; entry = entry.parent) {
          if (changes(entry.parent?.tree, entry.tree).some(inScope)) {
            return { stdout: `${entry.id}\0${1000}\0${entry.message}\n` };
          }
        }
        return {};
      }
      case "merge-base":
        for (let entry = head; entry; entry = entry.parent) {
          if (entry.id === args.at(-2)) return {};
        }
        return no;
      case "diff-tree": {
        const found = repo.commits.get(args[separator - 1] ?? "");
        if (!found) return no;
        const changed = changes(found.parent?.tree, found.tree);
        if (paths.includes(":(icase)accepted.yaml")) {
          return { stdout: changed.includes(approvalsPath) ? `${found.id}\n:100644 100644 M\taccepted.yaml\n` : "" };
        }
        if (!paths.includes(":(exclude,icase)accepted.yaml")) throw new Error("Missing approvals exclusion");
        // Use the target ID as an opaque patch token between diff-tree and apply.
        return { stdout: changed.some((path) => path !== approvalsPath) ? found.id : "" };
      }
      case "apply": {
        expect(args.slice(start + 3)).toEqual(["--reverse", "--3way", "--index"]);
        const found = repo.commits.get(input);
        if (!found) return no;
        const changed = changes(found.parent?.tree, found.tree).filter((path) => path !== approvalsPath);
        return reverse(found, changed) ? {} : no;
      }
      case "revert":
        if (args.includes("--abort")) return no;
        if (!target || !reverse(target, changes(target.parent?.tree, target.tree))) return no;
        return commit(`Revert "${target.message}"\n\nThis reverts commit ${target.id}.`);
      case "read-tree":
        if (!target) return no;
        if (args.includes("-u")) writeTree(root, worktree(root), target.tree);
        repo.index = new Map(target.tree);
        return {};
      case "clean":
        return {};
      default:
        throw new Error(`Unexpected Git command ${command}`);
    }
  },
});

function repository(root: string) {
  const repo = repositories.get(root);
  if (!repo) throw new Error("Expected an initialized repository");
  return repo;
}

const sha = (text: string) => createHash("sha256").update(text).digest("hex");
const digestOf = (...lines: string[]) => `sha256:${createHash("sha256").update(lines.join("")).digest("hex")}`;
const oneSentence = (error: unknown) =>
  error instanceof Error && !error.message.includes("\n") && (error.message.match(/\.(\s|$)/g)?.length ?? 0) === 1;

describe("store programs", () => {
  let scratch: string;
  const restoreEnv: (() => void)[] = [];
  beforeEach(() => {
    scratch = mkdtempSync(join(tmpdir(), "own-store-"));
  });
  afterEach(() => {
    try {
      for (const restore of restoreEnv.splice(0).reverse()) restore();
    } finally {
      for (const root of repositories.keys()) {
        if (root === scratch || root.startsWith(`${scratch}/`)) repositories.delete(root);
      }
      rmSync(scratch, { recursive: true, force: true });
    }
  });

  // Why: the user's own entries need versioned storage that creates a private repository, skips duplicates, and takes changes back safely.
  it("addOwn, listOwn and undoOwn track versions, skip unchanged writes, and refuse conflicting undos", async () => {
    const dir = scratch;
    const root = join(dir, "own");

    expect(await listOwn(root)).toStrictEqual([]);
    expect(existsSync(root)).toBe(false);

    // Poison global Git config so any leaked user setting or hook would fail or alter commits.
    const badGlobal = join(dir, "gitconfig");
    const hooks = join(dir, "hooks");
    mkdirSync(hooks);
    writeFileSync(join(hooks, "pre-commit"), "#!/bin/sh\nexit 1\n", { mode: 0o700 });
    writeFileSync(badGlobal, `[commit]\n\tgpgsign = true\n[core]\n\thooksPath = ${hooks}\n`);
    const previous = process.env.GIT_CONFIG_GLOBAL;
    process.env.GIT_CONFIG_GLOBAL = badGlobal;
    restoreEnv.push(() => {
      if (previous === undefined) delete process.env.GIT_CONFIG_GLOBAL;
      else process.env.GIT_CONFIG_GLOBAL = previous;
    });

    const first = await addOwn(root, {
      kind: "skill",
      name: "check-diff",
      files: [
        { path: "SKILL.md", bytes: "# Check diff\nRead every line.\n" },
        { path: "bin/run", bytes: "#!/bin/sh\necho ok\n", executable: true },
      ],
      why: "First skill version",
    });
    if (!first) expect.unreachable();
    if ((statSync(root).mode & 0o777) !== 0o700) expect.unreachable();

    const firstDigest = digestOf(
      `${sha("# Check diff\nRead every line.\n")} - SKILL.md\n`,
      `${sha("#!/bin/sh\necho ok\n")} x bin/run\n`,
    );
    const [listedFirst] = await listOwn(root);
    if (!listedFirst) expect.unreachable();
    if (listedFirst.kind !== "skill") expect.unreachable();
    if (listedFirst.name !== "check-diff") expect.unreachable();
    if (listedFirst.digest !== firstDigest) expect.unreachable();
    if (listedFirst.commit !== first) expect.unreachable();
    if (listedFirst.why !== "First skill version") expect.unreachable();
    expect(listedFirst.time).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);

    expect(repository(root).head?.author).toBe("Factory <factory@example.invalid>");

    const second = await addOwn(root, {
      kind: "skill",
      name: "check-diff",
      files: [{ path: "SKILL.md", bytes: "# Check diff\nRead the whole diff.\n" }],
      why: "Second skill version",
    });
    if (!(second && second !== first)) expect.unreachable();
    expect(existsSync(join(root, "skills", "check-diff", "bin", "run"))).toBe(false);

    const secondDigest = digestOf(`${sha("# Check diff\nRead the whole diff.\n")} - SKILL.md\n`);
    expect(
      await addOwn(root, {
        kind: "skill",
        name: "check-diff",
        files: [{ path: "SKILL.md", bytes: "# Check diff\nRead the whole diff.\n" }],
        why: "Same content again",
      }),
    ).toBe(undefined);
    const [listedSecond] = await listOwn(root);
    if (listedSecond?.commit !== second) expect.unreachable();
    if (listedSecond?.digest !== secondDigest) expect.unreachable();
    if (listedSecond?.why !== "Second skill version") expect.unreachable();

    // Later changes stand in the way of undoing the first commit directly.
    await expect(undoOwn(root, first)).rejects.toThrow(expect.toSatisfy((error) => oneSentence(error)));
    expect(readFileSync(join(root, "skills", "check-diff", "SKILL.md"), "utf8")).toBe(
      "# Check diff\nRead the whole diff.\n",
    );
    if ((await listOwn(root))[0]?.commit !== second) expect.unreachable();

    // Undo the second version, then undo the first entry.
    const undoSecond = await undoOwn(root, second);
    const [restored] = await listOwn(root);
    if (restored?.digest !== firstDigest) expect.unreachable();
    if (restored?.commit !== undoSecond) expect.unreachable();
    expect(readFileSync(join(root, "skills", "check-diff", "bin", "run"), "utf8")).toBe("#!/bin/sh\necho ok\n");

    await undoOwn(root, first);
    expect(await listOwn(root)).toStrictEqual([]);
    expect(existsSync(join(root, "skills", "check-diff"))).toBe(false);
  });

  for (const removed of [false, true]) {
    it(`undoOwn reverts a mixed commit and leaves accepted.yaml ${removed ? "absent" : "unchanged"}`, async () => {
      const root = scratch;
      const file = join(root, "accepted.yaml");
      const instruction = join(root, "instructions", "all.md");
      const approvals = `tracker: sha256:${sha("tracker")}\n`;
      mkdirSync(join(root, "instructions"));
      writeFileSync(instruction, "Before\n");
      if (removed) writeFileSync(file, approvals);
      await listOwn(root);
      writeFileSync(instruction, "After\n");
      if (removed) rmSync(file);
      else writeFileSync(file, approvals);
      const [entry] = await listOwn(root);
      if (!entry) expect.unreachable();

      const undo = await undoOwn(root, entry.commit);
      expect(readFileSync(instruction, "utf8")).toBe("Before\n");
      if (removed) expect(existsSync(file)).toBe(false);
      else expect(readFileSync(file, "utf8")).toBe(approvals);
      const { head, index } = repository(root);
      expect([head?.id, head?.parent?.id]).toEqual([undo, entry.commit]);
      expect(changes(head?.tree, index)).toEqual([]);
      expect(changes(index, worktree(root))).toEqual([]);
    });
  }

  // Why: edits made directly in the folder—including pre-Git folders, ignored files, and nested clones—must never be silently lost.
  it("changes made by hand are committed before listing or new entries and can be restored", async () => {
    const dir = scratch;
    const emptyRoot = join(dir, "empty-own");
    mkdirSync(emptyRoot);
    expect(await listOwn(emptyRoot)).toStrictEqual([]);
    expect(existsSync(join(emptyRoot, ".git"))).toBe(false);

    const root = join(dir, "own");
    mkdirSync(join(root, "instructions"), { recursive: true, mode: 0o755 });
    writeFileSync(join(root, "instructions", "all.md"), "Written before Git\n");

    // listOwn on a pre-existing plain folder must initialize Git, commit hand-made entries, and return them.
    let entries = await listOwn(root);
    if ((statSync(root).mode & 0o777) !== 0o700) expect.unreachable();
    expect(entries.map((e) => [e.kind, e.name, e.why])).toStrictEqual([["instruction", "all", "Changed by hand"]]);

    const added = await addOwn(root, {
      kind: "work-type",
      name: "quick-check",
      files: [{ path: "quick-check.yaml", bytes: "id: quick_check\n" }],
      why: "Add quick check",
    });
    if (!added) expect.unreachable();

    entries = await listOwn(root);
    expect(entries.map((e) => [e.kind, e.name, e.why])).toStrictEqual([
      ["instruction", "all", "Changed by hand"],
      ["work-type", "quick-check", "Add quick check"],
    ]);

    // Modify an existing entry by hand, then overwrite it with addOwn; undoing addOwn must restore the hand edit.
    writeFileSync(join(root, "instructions", "all.md"), "Edited by hand\n");
    const replaced = await addOwn(root, {
      kind: "instruction",
      name: "all",
      files: [{ path: "all.md", bytes: "Replaced by tool\n" }],
      why: "Replace instruction",
    });
    if (!replaced) expect.unreachable();
    expect(await readOwnText(root, { roleId: "lead", stageId: "implement" })).toBe("Replaced by tool");

    await undoOwn(root, replaced);
    expect(await readOwnText(root, { roleId: "lead", stageId: "implement" })).toBe("Edited by hand");

    // Hand-made files matched by .gitignore must still be committed and restorable after addOwn replaces the entry.
    writeFileSync(join(root, ".gitignore"), "*.bin\n");
    mkdirSync(join(root, "skills", "hand-skill"), { recursive: true });
    writeFileSync(join(root, "skills", "hand-skill", "SKILL.md"), "# Hand skill\n");
    writeFileSync(join(root, "skills", "hand-skill", "weights.bin"), "precious-bytes");
    const replacedSkill = await addOwn(root, {
      kind: "skill",
      name: "hand-skill",
      files: [{ path: "SKILL.md", bytes: "# Replaced skill\n" }],
      why: "Replace hand skill",
    });
    if (!replacedSkill) expect.unreachable();
    expect(existsSync(join(root, "skills", "hand-skill", "weights.bin"))).toBe(false);
    await undoOwn(root, replacedSkill);
    expect(readFileSync(join(root, "skills", "hand-skill", "weights.bin"), "utf8")).toBe("precious-bytes");

    // A hand-cloned entry with its own .git must be refused before addOwn removes its folder.
    const cloned = join(root, "skills", "cloned");
    mkdirSync(join(cloned, ".git"), { recursive: true });
    writeFileSync(join(cloned, ".git", "HEAD"), "ref: refs/heads/main\n");
    writeFileSync(join(cloned, "SKILL.md"), "# Cloned by hand\n");

    await expect(
      addOwn(root, {
        kind: "skill",
        name: "cloned",
        files: [{ path: "SKILL.md", bytes: "# Overwrite attempt\n" }],
        why: "Overwrite cloned",
      }),
    ).rejects.toThrow(expect.toSatisfy((error) => oneSentence(error)));
    expect(readFileSync(join(cloned, "SKILL.md"), "utf8")).toBe("# Cloned by hand\n");
    expect(existsSync(join(cloned, ".git"))).toBe(true);
    rmSync(join(cloned, ".git"), { recursive: true, force: true });

    writeFileSync(join(root, "work-types", "quick-check.yaml"), "id: edited_by_hand\n");
    entries = await listOwn(root);
    if (entries.find((e) => e.name === "quick-check")?.why !== "Changed by hand") expect.unreachable();
    if (entries.find((e) => e.name === "cloned")?.why !== "Changed by hand") expect.unreachable();
  });

  // Why: unsafe paths, links, oversized entries, unreadable instructions, and concurrent Git locks must fail clearly in one sentence.
  it("refuses escaping paths, links, bad names, oversized entries, bad instructions, and lock collisions", async () => {
    const dir = scratch;
    const root = join(dir, "own");

    for (const badPath of ["../outside.txt", "/etc/passwd", "sub/../../outside.txt", "a\\..\\b"]) {
      await expect(
        addOwn(root, {
          kind: "tool",
          name: "finder",
          files: [{ path: badPath, bytes: "no" }],
          why: "Escape",
        }),
      ).rejects.toThrow(expect.toSatisfy((error) => oneSentence(error)));
    }
    expect(existsSync(join(dir, "outside.txt"))).toBe(false);
    expect(existsSync(root)).toBe(false);

    for (const badName of ["Upper", "under_score", "-leading", "trailing-", "a/b", ""]) {
      await expect(
        addOwn(root, {
          kind: "connector",
          name: badName,
          files: [{ path: "connector.yaml", bytes: "ok: true\n" }],
          why: "Bad name",
        }),
      ).rejects.toThrow(expect.toSatisfy((error) => oneSentence(error)));
    }

    // Unknown instruction names list every name readOwnText accepts; oversize and non-UTF-8 texts match readOwnText's limit.
    await expect(
      addOwn(root, {
        kind: "instruction",
        name: "notes",
        files: [{ path: "notes.md", bytes: "ignored\n" }],
        why: "Unused instruction",
      }),
    ).rejects.toThrow(
      expect.toSatisfy(
        (error) =>
          oneSentence(error) &&
          error instanceof Error &&
          ["all", "lead", "validator", "researcher", "implement", "review", "investigate"].every((n) =>
            error.message.includes(n),
          ),
      ),
    );
    await expect(
      addOwn(root, {
        kind: "instruction",
        name: "lead",
        files: [{ path: "lead.md", bytes: "a".repeat(64 * 1024 + 1) }],
        why: "Too long",
      }),
    ).rejects.toMatchObject({ message: 'Own instruction "lead" can\'t be used: it is larger than 64 KiB.' });
    await expect(
      addOwn(root, {
        kind: "instruction",
        name: "lead",
        files: [{ path: "lead.md", bytes: new Uint8Array([0xff]) }],
        why: "Binary",
      }),
    ).rejects.toMatchObject({ message: "Own instruction \"lead\" can't be used: it isn't UTF-8." });
    await expect(
      addOwn(root, {
        kind: "instruction",
        name: "lead",
        files: [{ path: "lead.md", bytes: "a\0b" }],
        why: "Nul",
      }),
    ).rejects.toMatchObject({ message: "Own instruction \"lead\" can't be used: it isn't UTF-8 text." });

    // More than 64 files and more than 1 MiB.
    const tooMany = Array.from({ length: 65 }, (_, i) => ({ path: `f-${i}.txt`, bytes: "x" }));
    await expect(addOwn(root, { kind: "tool", name: "many", files: tooMany, why: "Too many" })).rejects.toThrow(
      expect.toSatisfy((error) => oneSentence(error)),
    );
    await expect(
      addOwn(root, {
        kind: "connector",
        name: "huge",
        files: [
          { path: "a.bin", bytes: new Uint8Array(512 * 1024 + 1) },
          { path: "b.bin", bytes: new Uint8Array(512 * 1024) },
        ],
        why: "Too large",
      }),
    ).rejects.toThrow(expect.toSatisfy((error) => oneSentence(error)));

    // Valid tool & connector entries, then a symbolic link and a Git lock collision.
    await addOwn(root, {
      kind: "tool",
      name: "finder",
      files: [{ path: "tool.yaml", bytes: "name: finder\n" }],
      why: "Add tool",
    });
    await addOwn(root, {
      kind: "connector",
      name: "linear-extra",
      files: [{ path: "connector.yaml", bytes: "name: linear-extra\n" }],
      why: "Add connector",
    });
    if ((await listOwn(root)).length !== 2) expect.unreachable();

    const link = join(root, "tools", "linked");
    symlinkSync(dir, link);
    await expect(listOwn(root)).rejects.toThrow(expect.toSatisfy((error) => oneSentence(error)));
    rmSync(link);

    const lock = join(root, ".git", "index.lock");
    writeFileSync(lock, "");
    await expect(
      addOwn(root, {
        kind: "instruction",
        name: "review",
        files: [{ path: "review.md", bytes: "Check boundaries.\n" }],
        why: "Locked",
      }),
    ).rejects.toMatchObject({ message: "Try again." });
    expect(existsSync(join(root, "instructions", "review.md"))).toBe(false);
    rmSync(lock);

    // Ref lock collides only at commit/revert time: refused calls must roll back disk and index so nothing leaks as Changed by hand.
    const refLock = join(root, ".git", "refs", "heads", "main.lock");
    writeFileSync(refLock, "");
    await expect(
      addOwn(root, {
        kind: "instruction",
        name: "review",
        files: [{ path: "review.md", bytes: "Check boundaries.\n" }],
        why: "Ref locked new",
      }),
    ).rejects.toMatchObject({ message: "Try again." });
    await expect(
      addOwn(root, {
        kind: "tool",
        name: "finder",
        files: [{ path: "tool.yaml", bytes: "name: finder-v2\n" }],
        why: "Ref locked update",
      }),
    ).rejects.toMatchObject({ message: "Try again." });
    const latestCommit = repository(root).head?.id;
    if (!latestCommit) expect.unreachable();
    await expect(undoOwn(root, latestCommit)).rejects.toMatchObject({ message: "Try again." });
    expect(existsSync(join(root, "instructions", "review.md"))).toBe(false);
    expect(readFileSync(join(root, "tools", "finder", "tool.yaml"), "utf8")).toBe("name: finder\n");
    expect(existsSync(join(root, "connectors", "linear-extra", "connector.yaml"))).toBe(true);
    rmSync(refLock);
    expect((await listOwn(root)).map((e) => [e.name, e.why])).toStrictEqual([
      ["finder", "Add tool"],
      ["linear-extra", "Add connector"],
    ]);

    async function collide(
      repoRoot: string,
      first: Parameters<typeof addOwn>[1],
      second: Parameters<typeof addOwn>[1],
    ) {
      const enteredGit = Promise.withResolvers<void>();
      const releaseGit = Promise.withResolvers<void>();
      // The first Git call runs under the repository lock, including on first-time initialization.
      beforeGit.set(repoRoot, () => {
        enteredGit.resolve();
        return releaseGit.promise;
      });
      const firstCall = Promise.allSettled([addOwn(repoRoot, first)]);
      try {
        await Promise.race([
          enteredGit.promise,
          firstCall.then(() => {
            throw new Error("The first addOwn finished before reaching Git.");
          }),
        ]);
        const [secondResult] = await Promise.allSettled([addOwn(repoRoot, second)]);
        releaseGit.resolve();
        const [firstResult] = await firstCall;
        expect(secondResult).toMatchObject({ status: "rejected", reason: { message: "Try again." } });
        return [firstResult, secondResult];
      } finally {
        beforeGit.delete(repoRoot);
        releaseGit.resolve();
      }
    }

    // Two concurrent addOwn calls must not combine commits or leave the loser's files on disk.
    const concurrent = await collide(
      root,
      {
        kind: "instruction",
        name: "lead",
        files: [{ path: "lead.md", bytes: "Lead rules.\n" }],
        why: "Add lead instruction",
      },
      {
        kind: "instruction",
        name: "review",
        files: [{ path: "review.md", bytes: "Review rules.\n" }],
        why: "Add review instruction",
      },
    );
    const fulfilled = concurrent.filter(
      (r): r is PromiseFulfilledResult<string | undefined> => r.status === "fulfilled",
    );
    const rejected = concurrent.filter((r): r is PromiseRejectedResult => r.status === "rejected");
    if (fulfilled.length !== 1) expect.unreachable();
    if (rejected.length !== 1) expect.unreachable();
    const [won] = fulfilled;
    const [lost] = rejected;
    if (!won?.value) expect.unreachable();
    if (!lost) expect.unreachable();
    if ((lost.reason as Error).message !== "Try again.") expect.unreachable();

    const afterConcurrent = await listOwn(root);
    if (afterConcurrent.length !== 3) expect.unreachable();
    expect(afterConcurrent.some((e) => e.why === "Changed by hand")).toBe(false);
    await undoOwn(root, won.value);
    if ((await listOwn(root)).length !== 2) expect.unreachable();

    // Concurrent first-time addOwn calls on a missing folder must also serialize via the lock and refuse one cleanly.
    const freshRoot = join(dir, "fresh-own");
    const firstRace = await collide(
      freshRoot,
      {
        kind: "instruction",
        name: "all",
        files: [{ path: "all.md", bytes: "First race A.\n" }],
        why: "First A",
      },
      {
        kind: "instruction",
        name: "lead",
        files: [{ path: "lead.md", bytes: "First race B.\n" }],
        why: "First B",
      },
    );
    if (firstRace.filter((r) => r.status === "fulfilled").length !== 1) expect.unreachable();
    if (firstRace.filter((r) => r.status === "rejected").length !== 1) expect.unreachable();
    if ((await listOwn(freshRoot)).length !== 1) expect.unreachable();

    // Hold the same SQLite lock as another caller, then release it with the lock file still present.
    const held = new DatabaseSync(join(root, ".git", "own.lock"));
    held.exec("PRAGMA journal_mode=MEMORY; BEGIN EXCLUSIVE");
    try {
      await expect(listOwn(root)).rejects.toMatchObject({ message: "Try again." });
    } finally {
      held.close();
    }
    expect(existsSync(join(root, ".git", "own.lock"))).toBe(true);

    if ((await listOwn(root)).length !== 2) expect.unreachable();
    const afterKill = await addOwn(root, {
      kind: "instruction",
      name: "all",
      files: [{ path: "all.md", bytes: "After SIGKILL.\n" }],
      why: "Add after killed holder",
    });
    if (!afterKill) expect.unreachable();
    await undoOwn(root, afterKill);
    if ((await listOwn(root)).length !== 2) expect.unreachable();

    // A damaged .git/own.lock file must fail with one sentence that names .git/own.lock rather than saying Try again.
    const ownLock = join(root, ".git", "own.lock");
    writeFileSync(ownLock, "not-sqlite");
    await expect(listOwn(root)).rejects.toThrow(
      expect.toSatisfy((error) => oneSentence(error) && (error as Error).message.includes(".git/own.lock")),
    );
    rmSync(ownLock);
    if ((await listOwn(root)).length !== 2) expect.unreachable();
  });

  // Why: retro suggestions need the current instruction text, other entry names, and earlier commits even after edits.
  it("ownSnapshot reads instruction contents, other entries, and full commit history", async () => {
    const root = join(scratch, "snapshot-own");
    expect(await ownSnapshot(root)).toStrictEqual({ entries: [], instructions: [], commits: [] });

    const firstFile = ownSuggestionFile({ kind: "instruction", name: "all", text: "  First rule.  \n" });
    const first = await addOwn(root, {
      kind: "instruction",
      name: "all",
      files: [{ path: firstFile.path, bytes: firstFile.bytes }],
      why: "First rule (retro-1.1)",
    });
    const skillFile = ownSuggestionFile({ kind: "skill", name: "checks", text: "# Checks\n" });
    const second = await addOwn(root, {
      kind: "skill",
      name: "checks",
      files: [{ path: skillFile.path, bytes: skillFile.bytes }],
      why: "Add checks (retro-1.2)",
    });
    const updatedFile = ownSuggestionFile({ kind: "instruction", name: "all", text: "Updated rule.\n" });
    const third = await addOwn(root, {
      kind: "instruction",
      name: "all",
      files: [{ path: updatedFile.path, bytes: updatedFile.bytes }],
      why: "Refine rule (retro-2.1)",
    });
    if (!first || !second || !third) expect.unreachable();

    const snapshot = await ownSnapshot(root);
    expect(snapshot.instructions).toStrictEqual([{ name: "all", text: "Updated rule." }]);
    expect(snapshot.entries.map(({ kind, name, digest }) => [kind, name, digest])).toStrictEqual([
      ["instruction", "all", updatedFile.digest],
      ["skill", "checks", skillFile.digest],
    ]);
    expect(snapshot.commits.map(({ commit, why }) => [commit, why])).toStrictEqual([
      [third, "Refine rule (retro-2.1)"],
      [second, "Add checks (retro-1.2)"],
      [first, "First rule (retro-1.1)"],
    ]);

    // singleFile updates a single-file skill, and refuses when the skill folder also holds scripts or references.
    const updatedSkill = await addOwn(root, {
      kind: "skill",
      name: "checks",
      files: [{ path: "SKILL.md", bytes: "# Updated checks\n" }],
      why: "Update checks (retro-3.1)",
      singleFile: true,
    });
    if (!updatedSkill) expect.unreachable();
    await addOwn(root, {
      kind: "skill",
      name: "checks",
      files: [
        { path: "SKILL.md", bytes: "# Multi-file checks\n" },
        { path: "scripts/run.sh", bytes: "#!/bin/sh\n", executable: true },
      ],
      why: "Add helper script",
    });
    await expect(
      addOwn(root, {
        kind: "skill",
        name: "checks",
        files: [{ path: "SKILL.md", bytes: "# Wipes helper\n" }],
        why: "Replace checks (retro-4.1)",
        singleFile: true,
      }),
    ).rejects.toMatchObject({ message: 'Own skill "checks" has other files besides SKILL.md.' });
    expect(readFileSync(join(root, "skills", "checks", "SKILL.md"), "utf8")).toBe("# Multi-file checks\n");
    expect(readFileSync(join(root, "skills", "checks", "scripts", "run.sh"), "utf8")).toBe("#!/bin/sh\n");
  });
});
