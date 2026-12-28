import childProcess from "node:child_process";
import { lstat, open, opendir } from "node:fs/promises";
import { join } from "node:path";
import { debuglog } from "node:util";
import type { ChangeSummary } from "@acharapakha/factory-contracts";
import { EXACT_LIMITS } from "@acharapakha/factory-platform/scan";
import { GIT_OBJECT_ID } from "@acharapakha/factory-ports/code-host";

const environment = {
  PATH: "/usr/bin:/bin:/usr/local/bin:/opt/homebrew/bin",
  HOME: "/nonexistent",
  LC_ALL: "C",
  GIT_CONFIG_NOSYSTEM: "1",
  GIT_CONFIG_GLOBAL: "/dev/null",
  GIT_TERMINAL_PROMPT: "0",
  GIT_ATTR_NOSYSTEM: "1",
  GIT_ALLOW_PROTOCOL: "",
  GIT_NO_REPLACE_OBJECTS: "1",
};

const flags = [
  "-c",
  "core.hooksPath=/dev/null",
  "-c",
  "credential.helper=",
  "-c",
  "submodule.recurse=false",
  "-c",
  "core.commitGraph=false",
  "-c",
  "core.multiPackIndex=false",
];

export function objectId(value: unknown, length: number): value is string {
  return typeof value === "string" && value.length === length && GIT_OBJECT_ID.test(value) && !/^0+$/.test(value);
}

export class Unsupported extends Error {}
export class MissingObject extends Error {
  constructor() {
    super("A Git object is missing");
  }
}
class NotAncestor extends Error {
  constructor() {
    super("The base commit is not an ancestor of the head");
  }
}

function requireValid(condition: unknown): asserts condition {
  if (!condition) throw new Unsupported("Untrusted Git data");
}

function text(bytes: Buffer) {
  try {
    return new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes);
  } catch {
    throw new Unsupported("Invalid UTF-8");
  }
}

export class ScanOverflow extends Error {
  readonly prefix: Buffer;

  constructor(prefix: Buffer) {
    super("Scan input too large");
    this.prefix = prefix;
  }
}

/** Git ends a merge that has clashes with 1, and names them. */
class Clash extends Error {
  readonly output: Buffer;

  constructor(output: Buffer) {
    super("The merge has clashes");
    this.output = output;
  }
}

/** The repositories are too large for one more copy of them. */
export class TooLarge extends Error {}

/** The folder with a repository's objects and their size. It borrows none from elsewhere and holds `maxBytes` at most. */
async function ownObjects(repository: string, maxBytes = Number.POSITIVE_INFINITY) {
  const objects = join(repository, "objects");
  for (const path of [repository, objects]) requireValid((await lstat(path)).isDirectory());
  let size = 0;
  for await (const entry of await opendir(objects, { recursive: true })) {
    requireValid((entry.isFile() || entry.isDirectory()) && !/^(http-)?alternates$/i.test(entry.name));
    if (maxBytes !== Number.POSITIVE_INFINITY && entry.isFile())
      size += (await lstat(join(entry.parentPath, entry.name))).size;
    if (size > maxBytes) throw new TooLarge("The repository is too large");
  }
  return { objects, size };
}

// Only the pack operations see another repository's objects. Git always runs in a new bare repository, so no setting,
// hook, filter or merge driver of the others can apply.
export function mirror(cwd: string, length: number) {
  function git(args: string[], input?: Buffer, env: NodeJS.ProcessEnv = environment): Promise<Buffer> {
    return new Promise((resolve, reject) => {
      requireValid(!debuglog("child_process").enabled);
      let writeFailed = false;
      const child = childProcess.execFile(
        "git",
        [...flags, ...args],
        {
          cwd,
          env: { ...env, GIT_DIR: cwd },
          encoding: "buffer",
          timeout: 30000,
          killSignal: "SIGKILL",
          maxBuffer: EXACT_LIMITS.maxInputBytes,
        },
        (error, stdout, stderr) => {
          if (error?.code === "ERR_CHILD_PROCESS_STDIO_MAXBUFFER" && stdout.length === EXACT_LIMITS.maxInputBytes)
            reject(new ScanOverflow(stdout));
          else if (error?.code === 1 && args[0] === "merge-tree" && stdout.length) reject(new Clash(stdout));
          else if (error?.killed || error?.signal || writeFailed) reject(new Error("Git interrupted"));
          else if (error?.code === 1 && args[0] === "merge-base") reject(new NotAncestor());
          else if (error && (args[0] === "pack-objects" || args[0] === "fsck")) {
            // Diagnostics are in the C locale. Confirm absence in the same store before blaming the input.
            const id =
              /^(?:fatal: (?:bad object|unable to read|bad tree object)|error: Could not read) ([0-9a-f]+)$/m.exec(
                stderr.toString(),
              )?.[1] ??
              /^error: ([0-9a-f]+): invalid sha(?:1|256) pointer /m.exec(stderr.toString())?.[1] ??
              /^missing (?:commit|tree|blob|tag) ([0-9a-f]+)$/m.exec(stdout.toString())?.[1];
            if (!objectId(id, length)) return reject(new Error("Git failed"));
            resolve(confirmMissing(id, env));
          } else if (args[0] === "cat-file" && args[1] === "--batch-check" && stderr.length)
            reject(new Error("Git failed"));
          else if (error) reject(new Error("Git failed"));
          else resolve(stdout);
        },
      );
      child.stdin
        ?.on("error", () => {
          writeFailed = true;
          child.kill("SIGKILL");
        })
        .end(input);
    });
  }

  async function confirmMissing(id: string, env: NodeJS.ProcessEnv): Promise<never> {
    // Both Git commands can silently skip a pack if either the pack or its index cannot be opened.
    const objects = env.GIT_OBJECT_DIRECTORY ?? join(cwd, "objects");
    for await (const entry of await opendir(objects, { recursive: true })) {
      if (entry.isFile()) await (await open(join(entry.parentPath, entry.name), "r")).close();
    }
    const answer = await git(["cat-file", "--batch-check"], Buffer.from(`${id}\n`), env);
    if (answer.toString() === `${id} missing\n`) throw new MissingObject();
    throw new Error("Git failed");
  }

  const init = () => git(["init", "--bare", "--template=", `--object-format=${length === 64 ? "sha256" : "sha1"}`]);
  /** Omit history already imported at base, but always charge the entire source object store. */
  async function take(repository: string, head: string, maxBytes?: number, base?: string) {
    const { objects, size } = await ownObjects(repository, maxBytes);
    await git(
      ["pack-objects", "--revs", "--no-reuse-object", "--no-reuse-delta", "objects/pack/pack"],
      Buffer.from(base ? `${head}\n^${base}\n` : `${head}\n`),
      { ...environment, GIT_OBJECT_DIRECTORY: objects },
    );
    return size;
  }

  async function commitsBetween(base: string, head: string) {
    const lines = text(await git(["rev-list", "--parents", `${base}..${head}`, "--"])).trim();
    requireValid(lines);
    return lines.split("\n").map((line) => {
      const [id, parent, ...rest] = line.split(" ");
      requireValid(objectId(id, length) && objectId(parent, length) && rest.every((p) => objectId(p, length)));
      return { id, parent, parents: [parent, ...rest] };
    });
  }

  /** For verified commits, only exit status 1 disproves ancestry. */
  async function verifiedAncestor(ancestor: string, descendant: string) {
    try {
      await git(["merge-base", "--is-ancestor", ancestor, descendant]);
      return true;
    } catch (error) {
      if (error instanceof NotAncestor) return false;
      throw error;
    }
  }

  async function isAncestor(ancestor: string, descendant: string) {
    try {
      if (text(await git(["cat-file", "-t", ancestor])) !== "commit\n") return false;
      return await verifiedAncestor(ancestor, descendant);
    } catch {
      return false;
    }
  }

  async function verify(heads: string[], commits = heads) {
    await git(["fsck", "--strict", "--full", "--no-dangling", ...heads]);
    for (const revision of commits)
      if (text(await git(["cat-file", "-t", revision])) !== "commit\n") throw new MissingObject();
  }

  async function fetch(runPath: string, base: string, head: string) {
    requireValid((await lstat(runPath)).isDirectory());
    await init();
    await take(join(runPath, ".git"), head);
    await verify([head], [base, head]);
    await git(["merge-base", "--is-ancestor", base, head]);
    return commitsBetween(base, head);
  }

  // A diff omits empty subtrees. Ask Git for the empty tree ID in this mirror's object format.
  let emptyTree: string | undefined;
  async function tree(id: string, leaves?: Map<string, string>) {
    emptyTree ??= text(await git(["hash-object", "-t", "tree", "--stdin"])).trim();
    // --format quotes unusual names even with -z. Raw entries separate the header and path with a tab.
    const entries = await git(["ls-tree", "-r", "-t", "-z", id]);
    const names: string[] = [];
    const directories: string[] = [];
    const symlinks = new Map<string, string>();
    for (let start = 0; start < entries.length; ) {
      const end = entries.indexOf(0, start);
      const tab = entries.indexOf(9, start);
      requireValid(tab > start + length && end > tab + 1);
      const oid = entries.toString("ascii", tab - length, tab);
      requireValid(oid !== emptyTree);
      // Decode each path separately so retaining one name cannot pin the whole listing.
      const path = text(entries.subarray(tab + 1, end));
      names.push(path);
      const mode = entries.toString("ascii", start, start + 12);
      if (mode === "040000 tree ") directories.push(path);
      else leaves?.set(path, `${mode.slice(0, 6)} ${oid}`);
      if (mode === "120000 blob ") {
        requireValid(objectId(oid, length));
        symlinks.set(path, oid);
      }
      start = end + 1;
    }
    return { names, directories, symlinks };
  }

  const diff = ["diff", "--no-renames", "--no-ext-diff", "--no-textconv", "--ignore-submodules=none"];
  // Only regular files and symlinks are data. In particular, refuse gitlinks on either side.
  const rawEntry = /^:(100644|100755|120000|000000) (100644|100755|120000|000000) ([0-9a-f]+) ([0-9a-f]+) ([ADMT])$/;

  /** Exact leaf replacements. Never interpret a patch, check out a file or run a merge driver. */
  async function delta(base: string, head: string) {
    const fields = text(await git([...diff, "--no-abbrev", "--raw", "-z", base, head, "--"])).split("\0");
    requireValid(fields.pop() === "" && fields.length % 2 === 0);
    const edits = [];
    for (let i = 0; i < fields.length; i += 2) {
      const path = fields[i + 1];
      const match = rawEntry.exec(fields[i] ?? "");
      requireValid(path && match);
      const [, oldMode, mode, oldId, id] = match;
      requireValid((oldMode === "000000" || objectId(oldId, length)) && (mode === "000000" || objectId(id, length)));
      edits.push({
        path,
        before: oldMode === "000000" ? undefined : `${oldMode} ${oldId}`,
        after: mode === "000000" ? undefined : `${mode} ${id}`,
      });
    }
    return edits;
  }

  async function apply(base: string, edits: ReadonlyMap<string, string | undefined>) {
    await git(["read-tree", base]);
    const remove = `0 ${"0".repeat(length)}`;
    const lines = Array.from(edits, ([path, entry]) => `${entry ?? remove}\t${path}\0`);
    const input = Buffer.from(lines.join(""));
    if (input.length > EXACT_LIMITS.maxInputBytes) throw new TooLarge();
    await git(["update-index", "-z", "--index-info"], input);
    const result = text(await git(["write-tree"])).trim();
    requireValid(objectId(result, length));
    return result;
  }

  async function changes(base: string, head: string) {
    // With -z the raw entries precede the numstat entries. Names can include tabs and newlines.
    const fields = text(await git([...diff, "--no-abbrev", "--raw", "--numstat", "-z", base, head, "--"])).split("\0");
    requireValid(fields.pop() === "" && fields.length % 3 === 0);
    const files: ChangeSummary["files"] = [];
    const blobs = new Set<string>();
    const symlinks = new Set<string>();
    const count = fields.length / 3;
    for (let i = 0; i < count; i++) {
      const header = fields[2 * i];
      const path = fields[2 * i + 1];
      const stat = fields[2 * count + i];
      requireValid(header && path && stat && path.toLowerCase() !== ".gitmodules");
      const match = rawEntry.exec(header);
      const counts = /^(?:(\d+)\t(\d+)|-\t-)\t(.*)$/s.exec(stat);
      requireValid(match && counts && counts[3] === path);
      const [, oldMode, mode, , blob, kind] = match;
      if (oldMode === "120000" || mode === "120000") symlinks.add(path);
      if (kind !== "D") {
        requireValid(objectId(blob, length));
        blobs.add(blob);
      }
      files.push({
        path,
        status: kind === "A" ? "added" : kind === "D" ? "deleted" : "modified",
        additions: Number(counts[1] ?? 0),
        deletions: Number(counts[2] ?? 0),
        binary: counts[1] === undefined,
      });
    }
    const patch = await git([...diff, "--binary", "--full-index", base, head, "--"]);
    requireValid(Boolean(patch.length) === Boolean(files.length));
    return { base, head, files, blobs, symlinks, patch };
  }

  // The same output limit as every Git read applies to the whole batch. Targets can contain newlines.
  async function readBlobs(ids: ReadonlySet<string>, cache: Map<string, Buffer>) {
    if (!ids.size) return;
    const bytes = await git(["cat-file", "--batch"], Buffer.from(`${[...ids].join("\n")}\n`));
    let at = 0;
    for (const id of ids) {
      const start = bytes.indexOf(10, at) + 1;
      const [, found, size] = /^([0-9a-f]+) blob (\d+)\n$/.exec(bytes.toString("latin1", at, start)) ?? [];
      const end = start + Number(size);
      requireValid(found === id && bytes[end] === 10);
      cache.set(id, bytes.subarray(start, end));
      at = end + 1;
    }
    requireValid(at === bytes.length);
  }

  async function patchId(patch: Buffer) {
    if (!patch.length) return null;
    const [id, commit, ...extra] = text(await git(["patch-id", "--stable"], patch))
      .trim()
      .split(" ");
    requireValid(objectId(id, length) && commit === "0".repeat(length) && !extra.length);
    return id;
  }

  async function ancestry(head: string) {
    const ids = text(await git(["rev-list", head, "--"]))
      .trim()
      .split("\n");
    requireValid(ids.every((id) => objectId(id, length)));
    return new Set(ids);
  }

  /** Whether `main` still holds the commit that a change began with. */
  async function descends(base: string, main: string) {
    return !(await git(["rev-list", "--max-count=1", base, `^${main}`, "--"])).length;
  }

  /** Merges by content alone: Git has no work tree here, so it writes and runs no file of either side. */
  async function merge(main: string, change: string): Promise<{ tree: string } | { clashes: string[] }> {
    try {
      const args = ["merge-tree", "--write-tree", "--name-only", "--no-messages", "-z", main, change];
      const [tree, ...rest] = text(await git(args)).split("\0");
      requireValid(objectId(tree, length) && rest.join() === "");
      return { tree };
    } catch (error) {
      if (!(error instanceof Clash)) throw error;
      const [, ...files] = error.output.toString("utf8").split("\0");
      return { clashes: [...new Set(files.filter(Boolean))] };
    }
  }

  /** The messages of a change's commits, first one first. */
  async function messages(base: string, head: string) {
    const log = ["log", "-z", "--reverse", "--topo-order", "--no-show-signature", "--format=%B"];
    const all = text(await git([...log, `${base}..${head}`, "--"])).split("\0");
    return all.map((message) => message.trim()).filter(Boolean);
  }

  const treeOf = async (commit: string) => text(await git(["rev-parse", "--verify", `${commit}^{tree}`])).trim();

  /** One commit on top of `main`. The same content always gives the same one: its time is that of `main`. */
  async function commitOn(main: string, tree: string, message: string, pushed?: string) {
    const time = text(await git(["log", "-1", "--no-show-signature", "--format=%ct", main, "--"])).trim();
    requireValid(/^\d+$/.test(time));
    const by = { NAME: "Factory", EMAIL: "factory@example.invalid", DATE: `@${time} +0000` };
    const who = Object.entries(by).flatMap(([key, value]) => [
      [`GIT_AUTHOR_${key}`, value],
      [`GIT_COMMITTER_${key}`, value],
    ]);
    const args = ["commit-tree", tree, ...(pushed ? ["-p", pushed] : []), "-p", main, "-F", "-"];
    const id = text(await git(args, Buffer.from(message), { ...environment, ...Object.fromEntries(who) })).trim();
    requireValid(objectId(id, length));
    return id;
  }

  return {
    init,
    take,
    delta,
    apply,
    verify,
    descends,
    merge,
    messages,
    treeOf,
    commitOn,
    fetch,
    commitsBetween,
    isAncestor,
    verifiedAncestor,
    tree,
    changes,
    readBlobs,
    patchId,
    ancestry,
    read: (type: "commit" | "blob", id: string) => git(["cat-file", type, id]),
  };
}
