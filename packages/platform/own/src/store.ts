import { AsyncLocalStorage } from "node:async_hooks";
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { chmod, lstat, mkdir, readdir, readFile, rename, rm, rmdir, writeFile } from "node:fs/promises";
import { dirname, isAbsolute, join, relative, sep } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { setTimeout as delay } from "node:timers/promises";

export const ROLES = ["lead", "validator", "researcher"] as const;
export const STAGES = ["implement", "review", "investigate"] as const;
const INSTRUCTION_NAMES: readonly string[] = ["all", ...ROLES, ...STAGES];
export const MAX_INSTRUCTION_BYTES = 64 * 1024;

const OWN_KINDS = ["instruction", "skill", "work-type", "tool", "connector"] as const;
export type OwnKind = (typeof OWN_KINDS)[number];

export interface OwnFile {
  readonly path: string;
  readonly bytes: string | Uint8Array;
  readonly executable?: boolean | undefined;
}

export interface OwnEntry {
  readonly kind: OwnKind;
  readonly name: string;
  readonly files: readonly OwnFile[];
  readonly why: string;
  readonly singleFile?: boolean | undefined;
}

export interface ListedOwn {
  readonly kind: OwnKind;
  readonly name: string;
  readonly digest: string;
  readonly commit: string;
  readonly time: string;
  readonly why: string;
}

export interface OwnCommit {
  readonly commit: string;
  readonly time: string;
  readonly why: string;
}

export interface OwnSnapshot {
  readonly entries: readonly ListedOwn[];
  readonly instructions: readonly { readonly name: string; readonly text: string }[];
  readonly commits: readonly OwnCommit[];
}

const MAX_ENTRY_FILES = 64;
const MAX_ENTRY_BYTES = 1024 * 1024;
export const NAME = /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/;
const COMMIT_ID = /^[0-9a-f]{4,64}$/i;
const LOCK_REFUSAL =
  /Unable to create '.*\.lock'|Another git process seems to be running|cannot lock ref|could not lock config file/i;
const GIT_TIMEOUT_MS = 30_000;

const PLACES: Record<OwnKind, { readonly folder: string; readonly extension?: string }> = {
  instruction: { folder: "instructions", extension: ".md" },
  skill: { folder: "skills" },
  "work-type": { folder: "work-types", extension: ".yaml" },
  tool: { folder: "tools" },
  connector: { folder: "connectors" },
};

const GIT_FLAGS = ["-c", "core.hooksPath=/dev/null"];

function gitEnv() {
  return {
    PATH: process.env.PATH ?? "/usr/bin:/bin:/usr/local/bin:/opt/homebrew/bin",
    HOME: "/nonexistent",
    LC_ALL: "C",
    GIT_CONFIG_NOSYSTEM: "1",
    GIT_CONFIG_GLOBAL: "/dev/null",
    GIT_TERMINAL_PROMPT: "0",
    GIT_AUTHOR_NAME: "Factory",
    GIT_AUTHOR_EMAIL: "factory@example.invalid",
    GIT_COMMITTER_NAME: "Factory",
    GIT_COMMITTER_EMAIL: "factory@example.invalid",
  };
}

export function decodeInstruction(name: string, bytes: Uint8Array): string {
  const unusable = (reason: string) => new Error(`Own instruction "${name}" can't be used: ${reason}.`);
  if (bytes.length > MAX_INSTRUCTION_BYTES) throw unusable("it is larger than 64 KiB");
  let text: string;
  try {
    text = new TextDecoder("utf-8", { fatal: true }).decode(bytes).trim();
  } catch {
    throw unusable("it isn't UTF-8");
  }
  // Other encodings can look like UTF-8 with these, and the database takes none.
  if (text.includes("\0")) throw unusable("it isn't UTF-8 text");
  return text;
}

export interface NormalizedFile {
  readonly path: string;
  readonly bytes: Buffer;
  readonly executable: boolean;
}

export function filesDigest(files: readonly NormalizedFile[]): string {
  const lines = [...files]
    .sort((a, b) => Buffer.compare(Buffer.from(a.path), Buffer.from(b.path)))
    .map((file) => {
      const content = createHash("sha256").update(file.bytes).digest("hex");
      return `${content} ${file.executable ? "x" : "-"} ${file.path}\n`;
    });
  return `sha256:${createHash("sha256").update(lines.join("")).digest("hex")}`;
}

export function ownSuggestionFile(own: {
  readonly kind: "instruction" | "skill" | "work-type";
  readonly name: string;
  readonly text: string;
}): { readonly path: string; readonly bytes: string; readonly digest: string } {
  const path =
    own.kind === "instruction" ? `${own.name}.md` : own.kind === "work-type" ? `${own.name}.yaml` : "SKILL.md";
  return {
    path,
    bytes: own.text,
    digest: filesDigest([{ path, bytes: Buffer.from(own.text, "utf8"), executable: false }]),
  };
}

function validSegments(path: string): string[] | undefined {
  if (typeof path !== "string" || !path || /[\\\r\n\0]/.test(path)) return undefined;
  const parts = path.split("/");
  if (
    parts.some(
      (part) => !part || part === "." || part === ".." || /^\.git[. ]*$/i.test(part) || /^git~[0-9]+$/i.test(part),
    )
  ) {
    return undefined;
  }
  return parts;
}

function checkRootArg(root: string): void {
  if (typeof root !== "string" || !root.trim() || root.includes("\0")) {
    throw new Error("The own folder path is invalid.");
  }
}

function cleanError(error: unknown): never {
  if (error instanceof Error && "code" in error && typeof error.code === "string") {
    throw new Error(`The own folder could not be accessed (${error.code}).`);
  }
  throw error;
}

function validateEntry(entry: OwnEntry): {
  readonly kind: OwnKind;
  readonly name: string;
  readonly files: readonly NormalizedFile[];
  readonly why: string;
  readonly relPath: string;
} {
  const { kind, name, files, why, singleFile } = entry;
  if (!OWN_KINDS.includes(kind)) throw new Error(`Own entry kind must be one of ${OWN_KINDS.join(", ")}.`);
  if (typeof name !== "string" || !NAME.test(name)) {
    throw new Error("Own entry names may use only small letters, digits and hyphens.");
  }
  if (kind === "instruction" && !INSTRUCTION_NAMES.includes(name)) {
    throw new Error(`Own instruction "${name}" must be one of ${INSTRUCTION_NAMES.join(", ")}.`);
  }
  const message = typeof why === "string" ? why.trim() : "";
  if (!message || message.includes("\0")) throw new Error("Give a reason for the own change.");
  if (!Array.isArray(files) || files.length === 0) throw new Error("An own entry needs at least one file.");
  if (singleFile && files.length !== 1) {
    throw new Error("A single-file own entry cannot have more than one file.");
  }
  if (files.length > MAX_ENTRY_FILES) throw new Error("An own entry cannot have more than 64 files.");

  const { folder, extension } = PLACES[kind];
  const expectedFile = extension === undefined ? undefined : `${name}${extension}`;
  const seenFiles = new Set<string>();
  const seenDirs = new Set<string>();
  const normalized: NormalizedFile[] = [];
  let totalBytes = 0;

  for (const file of files) {
    const segments = validSegments(file.path);
    if (!segments) throw new Error("A file path leaves the own entry.");
    if (singleFile && segments.length !== 1) {
      throw new Error("A single-file own entry must stand at the root of the entry.");
    }
    if (expectedFile !== undefined) {
      if (file.path !== expectedFile) {
        throw new Error(`Own ${kind} "${name}" holds only "${expectedFile}", so another path leaves the entry.`);
      }
      if (files.length > 1) throw new Error(`Own ${kind} "${name}" holds only "${expectedFile}".`);
      if (file.executable) throw new Error(`Own ${kind} "${name}" cannot be executable.`);
    }
    if (seenFiles.has(file.path) || seenDirs.has(file.path)) {
      throw new Error("Two files in the own entry share a path.");
    }
    for (let i = 1; i < segments.length; i += 1) {
      const prefix = segments.slice(0, i).join("/");
      if (seenFiles.has(prefix)) throw new Error("Two files in the own entry share a path.");
      seenDirs.add(prefix);
    }
    seenFiles.add(file.path);

    let bytes: Buffer;
    if (typeof file.bytes === "string") {
      if (kind === "instruction" && !file.bytes.isWellFormed()) {
        throw new Error(`Own instruction "${name}" can't be used: it isn't UTF-8.`);
      }
      bytes = Buffer.from(file.bytes, "utf8");
    } else if (file.bytes instanceof Uint8Array) {
      bytes = Buffer.from(file.bytes);
    } else {
      throw new Error("Each file in an own entry needs text or bytes.");
    }

    totalBytes += bytes.byteLength;
    if (totalBytes > MAX_ENTRY_BYTES) throw new Error("An own entry cannot be larger than 1 MiB.");
    if (kind === "instruction") decodeInstruction(name, bytes);

    normalized.push({ path: file.path, bytes, executable: Boolean(file.executable) });
  }

  const relPath = expectedFile === undefined ? `${folder}/${name}` : `${folder}/${expectedFile}`;
  return { kind, name, files: normalized, why: message, relPath };
}

export async function lstatOrUndefined(path: string) {
  try {
    return await lstat(path);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return undefined;
    throw error;
  }
}

async function executeGit(
  root: string,
  args: readonly string[],
  stdin?: Buffer,
): Promise<{ readonly code: number; readonly stdout: string; readonly bytes: Buffer }> {
  return new Promise((resolve, reject) => {
    const child = spawn("git", [...GIT_FLAGS, "-C", root, ...args], {
      env: gitEnv(),
      stdio: ["pipe", "pipe", "pipe"],
      timeout: GIT_TIMEOUT_MS,
      killSignal: "SIGKILL",
    });
    const out: Buffer[] = [];
    const err: Buffer[] = [];
    child.stdout.on("data", (chunk: Buffer) => out.push(chunk));
    child.stderr.on("data", (chunk: Buffer) => err.push(chunk));
    child.on("error", () => reject(new Error("Git failed on the own folder.")));
    child.on("close", (code) => {
      const stderr = Buffer.concat(err).toString("utf8");
      if (code !== 0 && LOCK_REFUSAL.test(stderr)) {
        reject(new Error("Try again."));
        return;
      }
      const bytes = Buffer.concat(out);
      resolve({ code: code ?? 1, stdout: bytes.toString("utf8"), bytes });
    });
    child.stdin.on("error", () => {});
    child.stdin.end(stdin);
  });
}

const commands = new AsyncLocalStorage<typeof executeGit>();

export function withGit<T>(execute: typeof executeGit, fn: () => T): T {
  return commands.run(execute, fn);
}

const runGit: typeof executeGit = (...args) => (commands.getStore() ?? executeGit)(...args);

async function git(root: string, args: readonly string[], stdin?: Buffer): Promise<string> {
  const { code, stdout } = await runGit(root, args, stdin);
  if (code !== 0) throw new Error("Git failed on the own folder.");
  return stdout;
}

async function revParse(root: string, rev: string): Promise<string | undefined> {
  const { code, stdout } = await runGit(root, [
    "rev-parse",
    "--verify",
    "--quiet",
    "--end-of-options",
    `${rev}^{commit}`,
  ]);
  return code === 0 ? stdout.trim() : undefined;
}

async function hasStagedChanges(root: string, paths: readonly string[] = []): Promise<boolean> {
  const head = await revParse(root, "HEAD");
  if (!head) return (await git(root, ["ls-files", "-z", "--", ...paths])).length > 0;
  const { code } = await runGit(root, ["diff", "--cached", "--quiet", "--", ...paths]);
  if (code === 0) return false;
  if (code === 1) return true;
  throw new Error("Git failed on the own folder.");
}

async function commitStaged(root: string, why: string, paths: readonly string[] = []): Promise<string> {
  await git(root, ["commit", "--quiet", "--cleanup=whitespace", "-F", "-", "--", ...paths], Buffer.from(why, "utf8"));
  const commit = await revParse(root, "HEAD");
  if (!commit) throw new Error("Git failed on the own folder.");
  return commit;
}

async function resetIndex(root: string, paths: readonly string[] = []): Promise<void> {
  if (paths.length) {
    await runGit(root, ["reset", "--quiet", "--", ...paths]).catch(() => {});
    return;
  }
  const head = await revParse(root, "HEAD").catch(() => undefined);
  if (head) {
    await runGit(root, ["read-tree", "--reset", head]).catch(() => {});
  } else {
    await runGit(root, ["rm", "--quiet", "--cached", "-r", "--ignore-unmatch", "--", "."]).catch(() => {});
  }
}

async function inspectWorktree(root: string, paths?: readonly string[]): Promise<number> {
  let files = 0;
  async function walk(dir: string, atRoot: boolean): Promise<void> {
    const selected = atRoot ? paths : undefined;
    for (const name of selected ?? (await readdir(dir))) {
      if (atRoot && name === ".git") continue;
      const full = join(dir, name);
      const st = selected ? await lstatOrUndefined(full) : await lstat(full);
      if (!st) continue;
      if (st.isSymbolicLink()) throw new Error("Symbolic links are not allowed in the own folder.");
      if (name.toLowerCase() === ".git") {
        throw new Error("Nested Git repositories are not allowed in the own folder.");
      }
      if (st.isDirectory()) {
        await walk(full, false);
      } else if (st.isFile()) {
        files += 1;
      } else {
        throw new Error("Only regular files and folders are allowed in the own folder.");
      }
    }
  }
  await walk(root, true);
  return files;
}

function openRepoLock(lockPath: string): DatabaseSync {
  const busy = (error: unknown) =>
    error instanceof Error && "errcode" in error && (error.errcode === 5 || error.errcode === 6);
  let lock: DatabaseSync;
  try {
    // Two simultaneous opens can both hold a read lock briefly during PRAGMA; give the loser a moment.
    lock = new DatabaseSync(lockPath, { timeout: 25 });
  } catch (error) {
    if (busy(error)) throw new Error("Try again.");
    throw new Error("The own lock file (.git/own.lock) could not be used.");
  }
  try {
    // The system releases this exclusive file lock if the process ends, even on a crash or SIGKILL.
    lock.exec("PRAGMA journal_mode=MEMORY; BEGIN EXCLUSIVE");
    return lock;
  } catch (error) {
    lock.close();
    if (busy(error)) throw new Error("Try again.");
    throw new Error("The own lock file (.git/own.lock) could not be used.");
  }
}

interface LockOptions {
  execute?: typeof executeGit | undefined;
  waitForLock?: boolean;
  paths?: readonly string[];
}

async function withRepoLock<T>(
  root: string,
  createRoot: boolean,
  fn: () => Promise<T>,
  { execute, ...options }: LockOptions = {},
): Promise<T | undefined> {
  if (execute) return withGit(execute, () => withRepoLock(root, createRoot, fn, options));
  const { waitForLock, paths: scope } = options;
  const rootStat = await lstatOrUndefined(root);
  if (!rootStat) {
    if (!createRoot) return undefined;
    await mkdir(root, { recursive: true, mode: 0o700 });
  } else if (rootStat.isSymbolicLink()) {
    throw new Error("Symbolic links are not allowed in the own folder.");
  } else if (!rootStat.isDirectory()) {
    throw new Error("The own path is not a folder.");
  }

  const gitDir = join(root, ".git");
  const gitStat = await lstatOrUndefined(gitDir);
  if (gitStat?.isSymbolicLink()) throw new Error("Symbolic links are not allowed in the own folder.");
  if (gitStat && !gitStat.isDirectory()) throw new Error("The own Git folder is damaged.");
  if (!gitStat && !createRoot) {
    const found = scope ? await inspectWorktree(root, scope) : (await readdir(root)).length;
    if (found === 0) return undefined;
  }

  const hadGit = Boolean(gitStat);
  if (!hadGit) {
    await chmod(root, 0o700);
    await mkdir(gitDir, { recursive: true, mode: 0o700 });
    const created = await lstat(gitDir);
    if (created.isSymbolicLink() || !created.isDirectory()) {
      throw new Error("The own Git folder is damaged.");
    }
  }

  const lockPath = join(gitDir, "own.lock");
  const lockStat = await lstatOrUndefined(lockPath);
  if (lockStat?.isSymbolicLink()) throw new Error("Symbolic links are not allowed in the own folder.");
  if (lockStat && !lockStat.isFile()) throw new Error("The own lock file (.git/own.lock) could not be used.");

  const deadline = Date.now() + 5000;
  let lock: DatabaseSync;
  for (;;) {
    try {
      lock = openRepoLock(lockPath);
      break;
    } catch (error) {
      if (!waitForLock || Date.now() >= deadline || !(error instanceof Error) || error.message !== "Try again.") {
        throw error;
      }
      await delay(25);
    }
  }

  try {
    await chmod(lockPath, 0o600);
    const diskFiles = await inspectWorktree(root, scope);
    if (!(await lstatOrUndefined(join(gitDir, "HEAD")))) {
      if (!createRoot && diskFiles === 0) return undefined;
      await git(root, ["init", "--quiet", "--template=", "--initial-branch=main"]);
    }

    let paths: readonly string[] = [];
    if (scope) {
      // Git add refuses absent paths. Include tracked paths even when deleted by hand.
      const files = await git(root, ["ls-files", "--cached", "--others", "-z", "--", ...scope]);
      const present = new Set(files.split("\0").map((file) => file.split("/")[0]));
      paths = scope.filter((path) => present.has(path));
      if (!paths.length) return await fn();
    }
    await git(root, ["add", "-f", "-A", "--", ...paths]);
    const staged = (await git(root, ["ls-files", "--stage", "-z", "--", ...paths])).split("\0").filter(Boolean);
    if (staged.length !== diskFiles || staged.some((line) => !/^(?:100644|100755) /.test(line))) {
      await resetIndex(root, paths);
      throw new Error("A file in the own folder cannot be tracked by Git.");
    }
    if (await hasStagedChanges(root, paths)) {
      try {
        await commitStaged(root, "Changed by hand", paths);
      } catch (error) {
        await resetIndex(root, paths);
        throw error;
      }
    }

    return await fn();
  } finally {
    lock.close();
    if (!hadGit && !(await lstatOrUndefined(join(gitDir, "HEAD")))) {
      await rm(lockPath, { force: true }).catch(() => {});
      await rmdir(gitDir).catch(() => {});
    }
  }
}

export async function withOwnLock<T>(
  root: string,
  fn: () => Promise<T>,
  options?: LockOptions,
): Promise<T | undefined> {
  checkRootArg(root);
  try {
    return await withRepoLock(root, false, fn, options);
  } catch (error) {
    cleanError(error);
  }
}

async function readDiskDigest(root: string, kind: OwnKind, name: string, strict: boolean): Promise<string | undefined> {
  const { folder, extension } = PLACES[kind];
  if (extension !== undefined) {
    const fileName = `${name}${extension}`;
    const target = join(root, folder, fileName);
    const st = await lstatOrUndefined(target);
    if (!st) return undefined;
    if (st.isSymbolicLink()) throw new Error("Symbolic links are not allowed in the own folder.");
    if (!st.isFile()) {
      if (!strict) return undefined;
      throw new Error("A folder stands where the own folder expects a file.");
    }
    if (st.size > MAX_ENTRY_BYTES) {
      if (!strict) return undefined;
      throw new Error("An own entry cannot be larger than 1 MiB.");
    }
    return filesDigest([{ path: fileName, bytes: await readFile(target), executable: (st.mode & 0o100) !== 0 }]);
  }

  const files = await readDiskFiles(join(root, folder, name), strict);
  return files && filesDigest(files);
}

export async function readOwnDigest(
  root: string,
  kind: "connector" | "tool",
  name: string,
): Promise<string | undefined> {
  if (!NAME.test(name)) return undefined;
  return readDiskDigest(root, kind, name, false).catch((error: NodeJS.ErrnoException) => {
    if (error.code === "ENOENT") return undefined;
    throw error;
  });
}

export async function readDiskFiles(base: string, strict: boolean): Promise<NormalizedFile[] | undefined> {
  const st = await lstatOrUndefined(base);
  if (!st) return undefined;
  if (st.isSymbolicLink()) throw new Error("Symbolic links are not allowed in the own folder.");
  if (!st.isDirectory()) {
    if (!strict) return undefined;
    throw new Error("A file stands where the own folder expects a folder.");
  }

  const collected: NormalizedFile[] = [];
  let totalBytes = 0;
  let exceeded = false;

  async function collect(dir: string): Promise<void> {
    for (const itemName of await readdir(dir)) {
      if (!validSegments(itemName)) throw new Error("A file path leaves the own entry.");
      const full = join(dir, itemName);
      const itemStat = await lstat(full);
      if (itemStat.isSymbolicLink()) throw new Error("Symbolic links are not allowed in the own folder.");
      if (itemStat.isDirectory()) {
        await collect(full);
        if (exceeded) return;
        continue;
      }
      if (!itemStat.isFile()) throw new Error("Only regular files and folders are allowed in the own folder.");
      if (collected.length + 1 > MAX_ENTRY_FILES) {
        if (!strict) {
          exceeded = true;
          return;
        }
        throw new Error("An own entry cannot have more than 64 files.");
      }
      totalBytes += itemStat.size;
      if (totalBytes > MAX_ENTRY_BYTES) {
        if (!strict) {
          exceeded = true;
          return;
        }
        throw new Error("An own entry cannot be larger than 1 MiB.");
      }
      const rel = relative(base, full).split(sep).join("/");
      collected.push({ path: rel, bytes: await readFile(full), executable: (itemStat.mode & 0o100) !== 0 });
    }
  }

  await collect(base);
  if (exceeded || collected.length === 0) return undefined;
  return collected;
}

/**
 * Writes the files of an own entry, replaces any earlier version and commits with `why` as the message. Creates the
 * private folder and its Git repository on the first write. Returns the new commit ID, or `undefined` when unchanged.
 */
export async function addOwn(root: string, entry: OwnEntry, execute?: typeof executeGit): Promise<string | undefined> {
  checkRootArg(root);
  const checked = validateEntry(entry);
  try {
    return await withRepoLock(
      root,
      true,
      async () => {
        const { folder, extension } = PLACES[checked.kind];
        const categoryDir = join(root, folder);
        const categoryStat = await lstatOrUndefined(categoryDir);
        if (categoryStat?.isSymbolicLink()) throw new Error("Symbolic links are not allowed in the own folder.");
        if (categoryStat && !categoryStat.isDirectory()) {
          throw new Error("A file stands where the own folder expects a folder.");
        }

        const entryPath = join(root, checked.relPath);
        const entryStat = await lstatOrUndefined(entryPath);
        if (entryStat?.isSymbolicLink()) throw new Error("Symbolic links are not allowed in the own folder.");
        if (entry.singleFile && extension === undefined && entryStat) {
          if (!entryStat.isDirectory()) throw new Error("A file stands where the own folder expects a folder.");
          const [single] = checked.files;
          const existing = await readdir(entryPath);
          if (!single || existing.some((item) => item !== single.path)) {
            throw new Error(
              `Own ${checked.kind} "${checked.name}" has other files besides ${single?.path ?? "SKILL.md"}.`,
            );
          }
          if (existing.length === 1) {
            const inner = await lstat(join(entryPath, single.path));
            if (inner.isSymbolicLink()) throw new Error("Symbolic links are not allowed in the own folder.");
            if (!inner.isFile()) throw new Error("A folder stands where the own folder expects a file.");
          }
        }

        const nextDigest = filesDigest(checked.files);
        const currentDigest = await readDiskDigest(root, checked.kind, checked.name, false);
        if (currentDigest === nextDigest) return undefined;

        const hadCategoryDir = Boolean(categoryStat);
        const hadEntry = Boolean(entryStat);
        const backupPath = join(root, ".git", "own.backup");
        await rm(backupPath, { recursive: true, force: true });
        if (hadEntry) await rename(entryPath, backupPath);

        try {
          if (extension !== undefined) {
            const [single] = checked.files;
            if (!single) throw new Error("An own entry needs at least one file.");
            await mkdir(categoryDir, { recursive: true, mode: 0o700 });
            await writeFile(entryPath, single.bytes, { mode: 0o600 });
          } else {
            await mkdir(entryPath, { recursive: true, mode: 0o700 });
            for (const file of checked.files) {
              const destination = join(entryPath, file.path);
              const inside = relative(entryPath, destination);
              if (!inside || inside.startsWith("..") || isAbsolute(inside)) {
                throw new Error("A file path leaves the own entry.");
              }
              await mkdir(dirname(destination), { recursive: true, mode: 0o700 });
              await writeFile(destination, file.bytes, { mode: file.executable ? 0o700 : 0o600 });
            }
          }

          await git(root, ["add", "-f", "-A", "--", checked.relPath]);
          if (!(await hasStagedChanges(root))) {
            await rm(backupPath, { recursive: true, force: true });
            return undefined;
          }
          const commit = await commitStaged(root, checked.why);
          await rm(backupPath, { recursive: true, force: true });
          return commit;
        } catch (error) {
          await rm(entryPath, { recursive: true, force: true }).catch(() => {});
          if (hadEntry) {
            await rename(backupPath, entryPath).catch(() => {});
          } else if (!hadCategoryDir) {
            await rmdir(categoryDir).catch(() => {});
          }
          await resetIndex(root);
          throw error;
        }
      },
      { execute },
    );
  } catch (error) {
    cleanError(error);
  }
}

async function lastChange(
  root: string,
  relPath: string,
): Promise<{ readonly commit: string; readonly time: string; readonly why: string }> {
  const out = await git(root, [
    "log",
    "-1",
    "--full-history",
    "--no-show-signature",
    "--format=%H%x00%ct%x00%B",
    "--",
    relPath,
  ]);
  const first = out.indexOf("\0");
  const second = out.indexOf("\0", first + 1);
  if (first < 0 || second < 0) throw new Error("The own Git history is incomplete.");
  const commit = out.slice(0, first);
  const seconds = Number(out.slice(first + 1, second));
  const why = out.slice(second + 1).trim();
  return { commit, time: new Date(seconds * 1000).toISOString(), why };
}

async function commitHistory(root: string): Promise<OwnCommit[]> {
  if (!(await revParse(root, "HEAD"))) return [];
  const out = await git(root, ["log", "--no-show-signature", "--format=%H%x00%ct%x00%B%x00"]);
  const parts = out.split("\0");
  const commits: OwnCommit[] = [];
  for (let i = 0; i + 2 < parts.length; i += 3) {
    const commit = parts[i]?.trim();
    const seconds = Number(parts[i + 1]);
    const why = parts[i + 2]?.trim() ?? "";
    if (!commit || !Number.isFinite(seconds)) throw new Error("The own Git history is incomplete.");
    commits.push({ commit, time: new Date(seconds * 1000).toISOString(), why });
  }
  return commits;
}

/**
 * Lists every own entry with its kind, name, digest and last change (`commit`, `time`, `why`). Commits any files
 * changed by hand first so every entry on disk has a recorded commit.
 */
export async function listOwn(root: string, execute?: typeof executeGit): Promise<ListedOwn[]> {
  return (await withOwnListing(root, async (entries) => entries, "all", execute)) ?? [];
}

/**
 * Reads the listed own entries, the usable own instructions with their trimmed text, and the repository's commit log
 * under one lock. Returns empty lists when the folder has no entries.
 */
export async function ownSnapshot(root: string, execute?: typeof executeGit): Promise<OwnSnapshot> {
  const snapshot = await withOwnListing(
    root,
    async (entries) => {
      const instructions: { readonly name: string; readonly text: string }[] = [];
      for (const entry of entries) {
        if (entry.kind !== "instruction") continue;
        try {
          const text = decodeInstruction(entry.name, await readFile(join(root, "instructions", `${entry.name}.md`)));
          if (text) instructions.push({ name: entry.name, text });
        } catch {
          // Leave out a hand-edited instruction file that exceeds the limit or is not UTF-8.
        }
      }
      return { entries, instructions, commits: await commitHistory(root) };
    },
    "all",
    execute,
    true,
  );
  return snapshot ?? { entries: [], instructions: [], commits: [] };
}

export async function withOwnListing<T>(
  root: string,
  fn: (entries: ListedOwn[]) => Promise<T>,
  scope: "all" | "tools" = "all",
  execute?: typeof executeGit,
  waitForLock = false,
): Promise<T | undefined> {
  const kinds: readonly OwnKind[] = scope === "tools" ? ["tool"] : OWN_KINDS;
  const list = async () => {
    const entries: ListedOwn[] = [];
    for (const kind of kinds) {
      const { folder, extension } = PLACES[kind];
      const categoryDir = join(root, folder);
      const categoryStat = await lstatOrUndefined(categoryDir);
      if (!categoryStat) continue;
      if (!categoryStat.isDirectory()) throw new Error("A file stands where the own folder expects a folder.");

      const names: string[] = [];
      for (const itemName of await readdir(categoryDir)) {
        const itemStat = await lstat(join(categoryDir, itemName));
        if (extension !== undefined) {
          if (!itemStat.isFile() || !itemName.endsWith(extension)) continue;
          const name = itemName.slice(0, -extension.length);
          if (!NAME.test(name)) continue;
          if (kind === "instruction" && !INSTRUCTION_NAMES.includes(name)) continue;
          names.push(name);
        } else {
          if (!itemStat.isDirectory() || !NAME.test(itemName)) continue;
          names.push(itemName);
        }
      }

      for (const name of names.sort()) {
        const digest = await readDiskDigest(root, kind, name, true);
        if (!digest) continue;
        const relPath = extension === undefined ? `${folder}/${name}` : `${folder}/${name}${extension}`;
        const change = await lastChange(root, relPath);
        entries.push({ kind, name, digest, ...change });
      }
    }
    return fn(entries);
  };
  if (scope === "all") return withOwnLock(root, list, { waitForLock, execute });
  const paths = ["accepted.yaml", ...kinds.map((kind) => PLACES[kind].folder)];
  return withOwnLock(root, list, { waitForLock: true, paths, execute });
}

/**
 * Takes back one commit with a new commit. Commits files changed by hand first, and changes nothing if later changes
 * stand in the way.
 */
export async function undoOwn(root: string, commit: string, execute?: typeof executeGit): Promise<string> {
  checkRootArg(root);
  if (typeof commit !== "string" || !COMMIT_ID.test(commit)) {
    throw new Error("That commit is not in the own history.");
  }
  try {
    const undone = await withRepoLock(
      root,
      false,
      async () => {
        const head = await revParse(root, "HEAD");
        const target = await revParse(root, commit);
        if (!head || !target || (await runGit(root, ["merge-base", "--is-ancestor", target, head])).code !== 0) {
          throw new Error("That commit is not in the own history.");
        }

        // Exclude approvals before applying a mixed change, even if they have changed again since then.
        const approvals = await git(root, ["diff-tree", "--root", target, "--", ":(icase)accepted.yaml"]);
        let patch: Buffer | undefined;
        if (approvals) {
          const diff = await runGit(root, [
            "diff-tree",
            "--root",
            "--no-commit-id",
            "--binary",
            "--no-renames",
            target,
            "--",
            ":(exclude,icase)accepted.yaml",
          ]);
          if (diff.code !== 0) throw new Error("Git failed on the own folder.");
          if (!diff.bytes.length) throw new Error("A change to accepted.yaml alone cannot be undone.");
          patch = diff.bytes;
        }

        const conflict = new Error("Later changes stand in the way of undoing that commit.");
        try {
          if (patch) {
            const applied = await runGit(root, ["apply", "--reverse", "--3way", "--index"], patch);
            if (applied.code !== 0 || !(await hasStagedChanges(root))) throw conflict;
            const subject = await git(root, ["log", "-1", "--format=%s", target]);
            return await commitStaged(root, `Revert "${subject.trim()}"\n\nThis reverts commit ${target}.`);
          }
          // A later rename into accepted.yaml must not redirect an ordinary revert there.
          const reverted = await runGit(root, ["revert", "--no-edit", "-Xno-renames", target]);
          if (reverted.code !== 0) throw conflict;
        } catch (error) {
          await runGit(root, ["revert", "--abort"]).catch(() => {});
          await runGit(root, ["read-tree", "--reset", "-u", head]).catch(() => {});
          await runGit(root, ["clean", "-ffd", "--quiet"]).catch(() => {});
          throw error;
        }

        const nextHead = await revParse(root, "HEAD");
        if (!nextHead) throw new Error("Git failed on the own folder.");
        return nextHead;
      },
      { execute },
    );
    if (undone === undefined) {
      throw new Error("That commit is not in the own history.");
    }
    return undone;
  } catch (error) {
    cleanError(error);
  }
}
