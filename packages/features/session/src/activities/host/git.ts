import childProcess from "node:child_process";
import { lstat, mkdir, mkdtemp, open, opendir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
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

class Unsupported extends Error {}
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

/** Only fixed steps and causes may reach the worker log and the stored failure of an activity. */
export class Interrupted extends Error {
  readonly step: string;

  constructor(step: string, cause: string) {
    super(`${step}: ${cause}`);
    this.step = step;
    // Temporal stores the stack, and that names the folders of this machine.
    this.stack = this.message;
  }
}

export class GitFailed extends Error {
  readonly step: string;

  constructor(step: string) {
    super(`Git failed: ${step}`);
    this.step = step;
  }
}

/** `step` is the one that needed the object. */
class MissingObject extends GitFailed {
  override message = "A Git object is missing";
}

class NotAncestor extends GitFailed {
  override message = "The base commit is not an ancestor of the head";
}

const resources = new Set(["EMFILE", "ENFILE", "ENOMEM", "ENOSPC", "EAGAIN", "EIO", "EINTR", "EBUSY", "EDQUOT"]);

/** Whether the machine had no room, memory or handles left, which says nothing about the content. */
export const exhausted = (code: string) => resources.has(code);

/** Node names the path in its message. Only the code goes on. */
export function filesystemFailure(error: unknown): never {
  if (error instanceof Error && "code" in error && typeof error.code === "string") {
    if (exhausted(error.code)) throw new Interrupted("filesystem", error.code);
    throw bare(`The file system failed: ${error.code}`);
  }
  throw error;
}

/** An error that may leave this machine: its stack would name folders. */
export function bare(message: string) {
  const error = new Error(message);
  error.stack = message;
  return error;
}

/**
 * Git ends with an ordinary exit code when the machine runs out of something. Only its message tells that from a broken
 * object. Names in the content can imitate it, which leads to another try and never to an acceptance.
 */
const EXHAUSTED =
  /^(?:fatal|error): .*out of memory|(?:No space left on device|Out of diskspace|Dis[ck] quota exceeded|Too many open files(?: in system)?|Cannot allocate memory|Resource temporarily unavailable|Input\/output error)$/im;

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

async function openAll(folder: string) {
  for await (const entry of await opendir(folder, { recursive: true })) {
    if (entry.isFile()) await (await open(join(entry.parentPath, entry.name), "r")).close();
  }
}

/** One folder in Git's list of them. Everything but plain text is escaped as in C, which Git reads and JSON is not. */
function quoted(path: string) {
  return `"${path.replace(/[^ !#-[\]-\uffff]/g, (c) => `\\${c.charCodeAt(0).toString(8).padStart(3, "0")}`)}"`;
}

export type RunGit = (
  request: { cwd: string; args: string[]; env: NodeJS.ProcessEnv; input: Buffer | undefined; maxBuffer: number },
  done: (
    error: Pick<childProcess.ExecFileException, "code" | "killed" | "signal"> | null,
    stdout: Buffer,
    stderr: Buffer,
    writeFailed?: boolean,
  ) => void,
) => void;
const execute: RunGit = ({ cwd, args, env, input, maxBuffer }, done) => {
  let writeFailed = false;
  const child = childProcess.execFile(
    "git",
    args,
    { cwd, env, encoding: "buffer", timeout: 30000, killSignal: "SIGKILL", maxBuffer },
    (error, stdout, stderr) => done(error, stdout, stderr, writeFailed),
  );
  child.stdin
    ?.on("error", () => {
      writeFailed = true;
      child.kill("SIGKILL");
    })
    .end(input);
};

// Only the pack operations see another repository's objects. Git always runs in a new bare repository, so no setting,
// hook, filter or merge driver of the others can apply.
export function mirror(cwd: string, length: number, run: RunGit = execute) {
  function git(
    args: readonly [string, ...string[]],
    input?: Buffer,
    env: NodeJS.ProcessEnv = environment,
    source?: string,
  ): Promise<Buffer> {
    const [step] = args;
    return new Promise<Buffer>((resolve, reject) => {
      requireValid(!debuglog("child_process").enabled);
      run(
        { cwd, args: [...flags, ...args], env: { ...env, GIT_DIR: cwd }, input, maxBuffer: EXACT_LIMITS.maxInputBytes },
        (error, stdout, stderr, writeFailed) => {
          // A buffer limit can also kill the child. Keep the bounded evidence for the scan.
          if (error?.code === "ERR_CHILD_PROCESS_STDIO_MAXBUFFER")
            reject(stdout.length === EXACT_LIMITS.maxInputBytes ? new ScanOverflow(stdout) : new GitFailed(step));
          else if (error?.killed || error?.signal) reject(new Interrupted(step, "killed"));
          else if (error?.code === 1 && step === "merge-tree" && stdout.length) reject(new Clash(stdout));
          else if (typeof error?.code === "string") reject(new Interrupted(step, "spawn failed"));
          else if (error && EXHAUSTED.test(stderr.toString("latin1"))) reject(new Interrupted(step, "resources"));
          else if (error?.code === 1 && step === "merge-base") reject(new NotAncestor(step));
          else if (error && (step === "pack-objects" || step === "fsck")) {
            // Diagnostics are in the C locale. Confirm absence in the same store before blaming the input.
            const id =
              /^(?:fatal: (?:bad object|unable to read|bad tree object)|error: Could not read) ([0-9a-f]+)$/m.exec(
                stderr.toString(),
              )?.[1] ??
              /^error: ([0-9a-f]+): invalid sha(?:1|256) pointer /m.exec(stderr.toString())?.[1] ??
              /^missing (?:commit|tree|blob|tag) ([0-9a-f]+)$/m.exec(stdout.toString())?.[1];
            if (!objectId(id, length)) return reject(new GitFailed(step));
            resolve(confirmMissing(step, id, env, source));
          } else if (step === "cat-file" && args[1] === "--batch-check" && stderr.length) reject(new GitFailed(step));
          else if (error || writeFailed) reject(new GitFailed(step));
          else resolve(stdout);
        },
      );
    }).catch((error: unknown) => {
      // A failure to start can arrive through the callback or be thrown by execFile itself.
      if (error instanceof Error && "code" in error && typeof error.code === "string")
        throw new Interrupted(step, "spawn failed");
      throw error;
    });
  }

  async function confirmMissing(step: string, id: string, env: NodeJS.ProcessEnv, source?: string): Promise<never> {
    // Both Git commands can silently skip a pack if either the pack or its index cannot be opened.
    await openAll(source ?? join(cwd, "objects")).catch(filesystemFailure);
    const answer = await git(["cat-file", "--batch-check"], Buffer.from(`${id}\n`), env, source);
    if (answer.toString() === `${id} missing\n`) throw new MissingObject(step);
    throw new GitFailed(step);
  }

  const init = () => git(["init", "--bare", "--template=", `--object-format=${length === 64 ? "sha256" : "sha1"}`]);
  async function take(repository: string, head: string, maxBytes?: number) {
    const { objects, size } = await ownObjects(repository, maxBytes).catch(filesystemFailure);
    // Git writes a temporary pack to its own object folder. The source stays as it is for its other readers.
    const scratch = join(cwd, "scratch");
    await mkdir(join(scratch, "pack"), { recursive: true }).catch(filesystemFailure);
    await git(
      ["pack-objects", "--revs", "--no-reuse-object", "--no-reuse-delta", "objects/pack/pack"],
      Buffer.from(`${head}\n`),
      {
        ...environment,
        GIT_OBJECT_DIRECTORY: scratch,
        GIT_ALTERNATE_OBJECT_DIRECTORIES: quoted(objects),
      },
      objects,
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
    } catch (error) {
      if (error instanceof Interrupted) throw error;
      return false;
    }
  }

  async function verify(heads: string[], commits: string[]) {
    await git(["fsck", "--strict", "--full", "--no-dangling", ...heads]);
    for (const revision of commits)
      if (text(await git(["cat-file", "-t", revision])) !== "commit\n") throw new MissingObject("object");
  }

  async function fetch(runPath: string, base: string, head: string) {
    requireValid((await lstat(runPath).catch(filesystemFailure)).isDirectory());
    await init();
    await take(join(runPath, ".git"), head);
    await verify([head], [base, head]);
    await git(["merge-base", "--is-ancestor", base, head]);
    return commitsBetween(base, head);
  }

  // A diff omits empty subtrees. Ask Git for the empty tree ID in this mirror's object format.
  let emptyTree: string | undefined;
  async function tree(id: string) {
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
      if (mode === "120000 blob ") {
        requireValid(objectId(oid, length));
        symlinks.set(path, oid);
      }
      start = end + 1;
    }
    return { names, directories, symlinks };
  }

  const diff = ["diff", "--no-renames", "--no-ext-diff", "--no-textconv", "--ignore-submodules=none"] as const;
  // Only regular files and symlinks are data. In particular, refuse gitlinks on either side.
  const rawEntry = /^:(100644|100755|120000|000000) (100644|100755|120000|000000) ([0-9a-f]+) ([0-9a-f]+) ([ADMT])$/;

  async function changes(base: string, head: string) {
    // With -z the raw entries precede the numstat entries. Names can include tabs and newlines.
    const fields = text(await git([...diff, "--no-abbrev", "--raw", "--numstat", "-z", base, head, "--"])).split("\0");
    requireValid(fields.pop() === "" && fields.length % 3 === 0);
    const files: ChangeSummary["files"] = [];
    /** Each new content with the one that stood in the same file before, if there was one. */
    const blobs: { readonly path: string; readonly id: string; readonly before: string | undefined }[] = [];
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
      const [, oldMode, mode, before, blob, kind] = match;
      if (oldMode === "120000" || mode === "120000") symlinks.add(path);
      if (kind !== "D") {
        requireValid(objectId(blob, length));
        blobs.push({ path, id: blob, before: oldMode === "000000" ? undefined : before });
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

  /** Each changed path with both modes and both blob IDs. */
  const changedEntries = async (base: string, head: string) =>
    text(await git([...diff, "--no-abbrev", "--raw", "-z", base, head, "--"]));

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

  /**
   * Merges by content alone: Git has no work tree here, so it writes and runs no file of either side. `base` is where the
   * change began, for a target that may have dropped that commit.
   */
  async function merge(
    main: string,
    change: string,
    base?: string,
  ): Promise<{ tree: string } | { tree: string; clashes: string[] }> {
    try {
      const args = ["merge-tree", "--write-tree", "--name-only", "--no-messages", "-z"] as const;
      const from = base ? [`--merge-base=${base}`] : [];
      const [tree, ...rest] = text(await git([...args, ...from, main, change])).split("\0");
      requireValid(objectId(tree, length) && rest.join() === "");
      return { tree };
    } catch (error) {
      if (!(error instanceof Clash)) throw error;
      const [tree, ...files] = error.output.toString("utf8").split("\0");
      requireValid(objectId(tree, length));
      return { tree, clashes: [...new Set(files.filter(Boolean))] };
    }
  }

  /**
   * The conflicted tree with a first line added to every clashing file. Git marks no conflict in a file that one side
   * deleted or that isn't text. Without the line, a resolution that keeps such a file would look like no edit at all.
   * The line names `resolved`, the commit under review. No file can hold the ID of its own commit, so none equals its mark.
   */
  async function markClashes(main: string, change: string, resolved: string, conflicted: string, clashes: string[]) {
    const blobsOf = async (id: string) =>
      new Map(
        (await git(["ls-tree", "-r", "-z", id]))
          .toString("utf8")
          .split("\0")
          .flatMap((entry) => {
            const [, mode, blob, path] = /^(\d+) blob ([0-9a-f]+)\t(.+)$/s.exec(entry) ?? [];
            return mode && blob && path ? [[path, { mode, blob }] as const] : [];
          }),
      );
    const [ours, theirs, both] = [await blobsOf(main), await blobsOf(change), await blobsOf(conflicted)];
    const marked: string[] = [];
    for (const path of clashes) {
      const entry = both.get(path);
      if (!entry) continue;
      const why = !ours.has(path)
        ? "The target branch has no file at this path."
        : !theirs.has(path)
          ? "The reviewed change has no file at this path."
          : "Both sides changed it.";
      const line = Buffer.from(`<<<<<<< Git could not merge this file before ${resolved}. ${why}\n`);
      const bytes = Buffer.concat([line, await git(["cat-file", "blob", entry.blob])]);
      const id = text(await git(["hash-object", "-w", "--stdin"], bytes)).trim();
      requireValid(objectId(id, length));
      marked.push(`${entry.mode} ${id}\t${path}\0`);
    }
    const index = join(cwd, "clash-index");
    const env = { ...environment, GIT_INDEX_FILE: index };
    try {
      await git(["read-tree", conflicted], undefined, env);
      await git(["update-index", "-z", "--index-info"], Buffer.from(marked.join("")), env);
      const id = text(await git(["write-tree"], undefined, env)).trim();
      requireValid(objectId(id, length));
      return id;
    } finally {
      await rm(index, { force: true });
    }
  }

  /** The messages of a change's commits, first one first. */
  async function messages(base: string, head: string, exclude?: string) {
    const log = ["log", "-z", "--reverse", "--topo-order", "--no-show-signature", "--format=%B"] as const;
    const all = text(await git([...log, `${base}..${head}`, ...(exclude ? [`^${exclude}`] : []), "--"])).split("\0");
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
    const args = ["commit-tree", tree, ...(pushed ? ["-p", pushed] : []), "-p", main, "-F", "-"] as const;
    const id = text(await git(args, Buffer.from(message), { ...environment, ...Object.fromEntries(who) })).trim();
    requireValid(objectId(id, length));
    return id;
  }

  return {
    init,
    take,
    updateRef: (ref: string, id: string) => git(["update-ref", ref, id]),
    descends,
    merge,
    markClashes,
    messages,
    treeOf,
    commitOn,
    fetch,
    commitsBetween,
    isAncestor,
    tree,
    changes,
    readBlobs,
    patchId,
    changedEntries,
    whitespaceOnly: async (base: string, head: string) =>
      !(await git([...diff, "-w", "--shortstat", base, head, "--"])).length,
    ancestry,
    read: (type: "commit" | "blob", id: string) => git(["cat-file", type, id]),
  };
}

/** Compare two sealed copies in an empty repository. Only the temporary store receives merge-tree objects. */
export async function reviewChanges(
  previous: { path: string; head: string; base: string },
  current: { path: string; head: string; target?: string },
  run: RunGit = execute,
): Promise<{ files?: ChangeSummary["files"]; whitespaceOnly?: boolean; conflictTree?: string; unchanged?: boolean }> {
  const { head, target } = current;
  requireValid([head, previous.head, previous.base, target ?? head].every((id) => objectId(id, head.length)));
  const stores = await Promise.all(
    [previous.path, current.path].map(async (path) => quoted((await ownObjects(path)).objects)),
  );
  const cwd = await mkdtemp(join(tmpdir(), "review-"));
  try {
    const git = mirror(cwd, head.length, (request, done) =>
      run({ ...request, env: { ...request.env, GIT_ALTERNATE_OBJECT_DIRECTORIES: stores.join(":") } }, done),
    );
    await git.init();
    let base = previous.head;
    let conflictTree: string | undefined;
    if (target) {
      const result = await git.merge(target, previous.head, previous.base);
      if ("clashes" in result)
        conflictTree = await git.markClashes(target, previous.head, head, result.tree, result.clashes);
      // A fresh writer on the new target has no stored join. Apply the same proof as joinBase.
      else if (result.tree === (await git.treeOf(head))) {
        const unchanged =
          (await git.descends(previous.base, target)) &&
          (await git.changedEntries(previous.base, previous.head)) === (await git.changedEntries(target, head));
        return { unchanged };
      }
      // Count only the writer's further edits towards a rewrite.
      base = conflictTree ?? result.tree;
    }
    const { files } = await git.changes(base, head);
    return { files, whitespaceOnly: await git.whitespaceOnly(base, head), ...(conflictTree && { conflictTree }) };
  } finally {
    await rm(cwd, { recursive: true, force: true });
  }
}
