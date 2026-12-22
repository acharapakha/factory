// connector-secrets-file: the secret-store port over local files.
//
// Layout: the secret `a/b/c` is the file `<root>/a/b/c`. The root and every folder below it
// are 0700, every secret file 0600, all owned by the service user (this process's effective
// uid); anything else, and any link on the path, is refused, never repaired. A put writes a
// temporary file beside the target and renames it over the target, so readers see the old
// value or the new one.
//
// Threat model: Node has no descriptor-relative calls (openat), so paths are resolved again on
// each call. Only the service user or the superuser can change anything inside the 0700 root,
// and either can already read every secret; the folders above the root are checked so no one
// else can swap the root. On top of that, after a file is opened, every folder on its path is
// checked again and must be the same folder (device, inode, mode, owner) as before, and the
// opened file must be the one at the path; any difference is refused.

import { randomBytes } from "node:crypto";
import { constants, promises } from "node:fs";
import { dirname, isAbsolute, join } from "node:path";
import { inspect } from "node:util";
import {
  SECRET_NAME,
  SECRET_PLACEHOLDER,
  type Secret,
  type SecretName,
  type SecretStore,
  type SecretStoreCapabilities,
  type SecretStoreError,
  type SecretStoreHealth,
  type SecretStoreResult,
} from "@acharapakha/factory-ports/secret-store";

/** The part of a file's status the store reads. */
export interface FileStatus {
  readonly dev: number;
  readonly ino: number;
  readonly mode: number;
  readonly uid: number;
  isFile(): boolean;
  isDirectory(): boolean;
  isSymbolicLink(): boolean;
}

/** The part of an open file the store uses. */
export interface OpenFile {
  stat(): Promise<FileStatus>;
  readFile(): Promise<Uint8Array>;
  writeFile(data: Uint8Array): Promise<void>;
  chmod(mode: number): Promise<void>;
  sync(): Promise<void>;
  close(): Promise<void>;
}

/** The file-system calls the store makes. The default is Node's; tests pass one that injects faults. */
export interface SecretFileSystem {
  lstat(path: string): Promise<FileStatus>;
  realpath(path: string): Promise<string>;
  mkdir(path: string, mode: number): Promise<void>;
  chmod(path: string, mode: number): Promise<void>;
  open(path: string, flags: number, mode?: number): Promise<OpenFile>;
  rename(from: string, to: string): Promise<void>;
  unlink(path: string): Promise<void>;
  readdir(path: string): Promise<string[]>;
}

export const nodeFileSystem: SecretFileSystem = {
  lstat: (path) => promises.lstat(path),
  realpath: (path) => promises.realpath(path),
  mkdir: async (path, mode) => {
    await promises.mkdir(path, { mode });
  },
  chmod: (path, mode) => promises.chmod(path, mode),
  open: (path, flags, mode) => promises.open(path, flags, mode),
  rename: (from, to) => promises.rename(from, to),
  unlink: (path) => promises.unlink(path),
  readdir: (path) => promises.readdir(path),
};

export interface FileSecretStoreOptions {
  /** Absolute, canonical path of an existing folder: mode 0700, owned by this process's effective uid. */
  readonly root: string;
  /** Test seam for fault injection. Default: {@link nodeFileSystem}. */
  readonly fs?: SecretFileSystem;
}

const DIR_MODE = 0o700;
const FILE_MODE = 0o600;
/** Permission and special bits (setuid, setgid, sticky): a mode must match all of them. */
const MODE_BITS = 0o7777;
const CAPABILITIES: SecretStoreCapabilities = {
  port: "secret-store",
  connector: "connector-secrets-file",
  atomicPut: true,
};

/** Holds the bytes in a private field; every rendering other than `reveal` is the placeholder. */
class FileSecret implements Secret {
  readonly #bytes: Uint8Array;
  constructor(bytes: Uint8Array) {
    this.#bytes = bytes;
  }
  reveal(): Uint8Array {
    return this.#bytes.slice();
  }
  revealText(): string {
    return new TextDecoder().decode(this.#bytes);
  }
  toString(): string {
    return SECRET_PLACEHOLDER;
  }
  toJSON(): string {
    return SECRET_PLACEHOLDER;
  }
  [inspect.custom](): string {
    return SECRET_PLACEHOLDER;
  }
}

type Outcome<T> = SecretStoreResult<T>;
const ok = <T>(value: T): Outcome<T> => ({ ok: true, value });
const fail = (error: SecretStoreError): Outcome<never> => ({ ok: false, error });
const insecure = (path: string, reason: string): Outcome<never> => fail({ kind: "insecure", path, reason });

/** A leading dot keeps it outside the name grammar: never listed, never a secret's file. */
const temporaryName = (): string => `.tmp-${randomBytes(12).toString("hex")}`;
const octal = (mode: number): string => `0${(mode & MODE_BITS).toString(8).padStart(3, "0")}`;
const codeOf = (error: unknown): string | undefined =>
  error instanceof Error && "code" in error && typeof error.code === "string" ? error.code : undefined;
/** An fs error's code only: its message repeats paths, which callers do not need twice. */
const ioError = (name: SecretName | null, error: unknown): Outcome<never> =>
  fail({ kind: "io", name, message: codeOf(error) ?? (error instanceof Error ? error.name : "unknown error") });

/** `stats` is a folder (or file) of the exact mode and the owner; `path` is relative to the root. */
function checkStats(stats: FileStatus, path: string, want: "dir" | "file", owner: number): Outcome<void> {
  if (stats.isSymbolicLink()) return insecure(path, "is a link");
  if (want === "dir" ? !stats.isDirectory() : !stats.isFile()) return insecure(path, `is not a ${want}`);
  if (stats.uid !== owner) return insecure(path, `is owned by uid ${stats.uid}, not ${owner}`);
  const mode = want === "dir" ? DIR_MODE : FILE_MODE;
  if ((stats.mode & MODE_BITS) !== mode) return insecure(path, `mode is ${octal(stats.mode)}, not ${octal(mode)}`);
  return ok(undefined);
}

const REPLACED = "was replaced while in use";

/** A checked folder: where it is, and what it was when checked. */
interface Checked {
  readonly path: string;
  readonly relative: string;
  readonly stats: FileStatus;
}

const sameObject = (a: FileStatus, b: FileStatus): boolean =>
  a.dev === b.dev && a.ino === b.ino && a.uid === b.uid && (a.mode & MODE_BITS) === (b.mode & MODE_BITS);

/**
 * The secret store over `options.root`, as this process's effective uid (the service user).
 * Nothing is checked or created here; every call checks the root and the path it uses, so a
 * change of mode or owner is refused from the next call on.
 */
export function fileSecretStore(options: FileSecretStoreOptions): SecretStore {
  const { root } = options;
  const fs = options.fs ?? nodeFileSystem;
  if (!isAbsolute(root)) throw new TypeError("connector-secrets-file: root must be an absolute path");
  const owner = process.geteuid?.();

  /**
   * The root: canonical (so no link above it), a 0700 folder of the owner, below folders only
   * the owner or the superuser can change (a sticky folder, such as /tmp, counts as safe).
   */
  async function checkRoot(): Promise<Outcome<{ uid: number; root: Checked }>> {
    if (owner === undefined || process.platform === "win32")
      return fail({ kind: "unsupported", message: "needs POSIX file modes and owners" });
    try {
      if ((await fs.realpath(root)) !== root) return insecure(".", "the root path is not canonical: it passes a link");
      const stats = await fs.lstat(root);
      const checked = checkStats(stats, ".", "dir", owner);
      if (!checked.ok) return checked;
      let relative = "..";
      for (let above = dirname(root); ; above = dirname(above), relative += "/..") {
        const parent = await fs.lstat(above);
        if (parent.uid !== owner && parent.uid !== 0)
          return insecure(relative, `a folder above the root is owned by uid ${parent.uid}`);
        if ((parent.mode & 0o022) !== 0 && (parent.mode & 0o1000) === 0)
          return insecure(relative, "a folder above the root is writable by others and not sticky");
        if (dirname(above) === above) break;
      }
      return ok({ uid: owner, root: { path: root, relative: ".", stats } });
    } catch (error) {
      return ioError(null, error);
    }
  }

  /** Makes durable a change to the entries of `folder` (a new file, folder or rename). */
  async function syncFolder(folder: string): Promise<void> {
    const handle = await fs.open(folder, constants.O_RDONLY);
    try {
      await handle.sync();
    } finally {
      await handle.close().catch(() => undefined);
    }
  }

  /**
   * Checks each folder of `segments` below the root and returns them, root first; `null` when
   * one is missing and not `create`. A created folder is made 0700 (mkdir applies the umask, so
   * its mode is set again); `put` syncs it into its parent later.
   */
  async function checkFolders(
    segments: readonly string[],
    create: boolean,
    uid: number,
    top: Checked,
  ): Promise<Outcome<readonly Checked[] | null>> {
    const folders: Checked[] = [top];
    for (let depth = 1; depth <= segments.length; depth += 1) {
      const relative = segments.slice(0, depth).join("/");
      const path = join(root, relative);
      let stats: FileStatus;
      try {
        stats = await fs.lstat(path);
      } catch (error) {
        if (codeOf(error) !== "ENOENT") return ioError(null, error);
        if (!create) return ok(null);
        try {
          await fs.mkdir(path, DIR_MODE);
          await fs.chmod(path, DIR_MODE);
        } catch (made) {
          // Another process made it first: it is checked below like any folder.
          if (codeOf(made) !== "EEXIST") return ioError(null, made);
        }
        try {
          stats = await fs.lstat(path);
        } catch (after) {
          return ioError(null, after);
        }
      }
      const checked = checkStats(stats, relative, "dir", uid);
      if (!checked.ok) return checked;
      folders.push({ path, relative, stats });
    }
    return ok(folders);
  }

  /** Every folder is still the one that was checked; refused otherwise. */
  async function recheck(folders: readonly Checked[]): Promise<Outcome<void>> {
    for (const folder of folders) {
      let now: FileStatus;
      try {
        now = await fs.lstat(folder.path);
      } catch (error) {
        return codeOf(error) === "ENOENT" ? insecure(folder.relative, REPLACED) : ioError(null, error);
      }
      if (now.isSymbolicLink() || !now.isDirectory() || !sameObject(now, folder.stats))
        return insecure(folder.relative, REPLACED);
    }
    return ok(undefined);
  }

  /** The opened file is the one now at `path`. */
  async function samePath(opened: FileStatus, path: string, relative: string): Promise<Outcome<void>> {
    try {
      const now = await fs.lstat(path);
      return !now.isSymbolicLink() && sameObject(now, opened) ? ok(undefined) : insecure(relative, REPLACED);
    } catch (error) {
      return codeOf(error) === "ENOENT" ? insecure(relative, REPLACED) : ioError(null, error);
    }
  }

  // Folder creation runs one call at a time per store, so no call of this store sees a folder
  // between its mkdir and its chmod. Another process creating the same folder under a umask
  // that strips owner bits can still see it early; that call is refused, never served.
  let creating: Promise<unknown> = Promise.resolve();
  function creatingFolders(segments: readonly string[], uid: number, top: Checked) {
    const run = creating.then(() => checkFolders(segments, true, uid, top));
    creating = run.catch(() => undefined);
    return run;
  }

  /** The folders above the name's file, once the name passes the grammar. */
  function parse(name: string): Outcome<readonly string[]> {
    if (!SECRET_NAME.test(name)) return fail({ kind: "invalid_name", name });
    return ok(name.split("/").slice(0, -1));
  }

  /** A racing put renames a new file over the one a get opened; the get tries again this often. */
  const GET_ATTEMPTS = 3;

  async function get(name: SecretName): Promise<Outcome<Secret>> {
    let result = await getOnce(name);
    for (let attempt = 1; attempt < GET_ATTEMPTS; attempt += 1) {
      const { error } = result.ok ? { error: undefined } : result;
      if (error?.kind !== "insecure" || error.path !== name || error.reason !== REPLACED) break;
      result = await getOnce(name);
    }
    return result;
  }

  async function getOnce(name: SecretName): Promise<Outcome<Secret>> {
    const segments = parse(name);
    if (!segments.ok) return segments;
    const checkedRoot = await checkRoot();
    if (!checkedRoot.ok) return checkedRoot;
    const { uid } = checkedRoot.value;
    const folders = await checkFolders(segments.value, false, uid, checkedRoot.value.root);
    if (!folders.ok) return folders;
    if (folders.value === null) return fail({ kind: "not_found", name });
    const path = join(root, name);
    let handle: OpenFile;
    try {
      // No following a link; no blocking on a FIFO. The checks run on what was opened.
      handle = await fs.open(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
    } catch (error) {
      const code = codeOf(error);
      if (code === "ENOENT") return fail({ kind: "not_found", name });
      if (code === "ELOOP") return insecure(name, "is a link");
      return ioError(name, error);
    }
    try {
      const opened = await handle.stat();
      const checked = checkStats(opened, name, "file", uid);
      if (!checked.ok) return checked;
      const same = await samePath(opened, path, name);
      if (!same.ok) return same;
      const unchanged = await recheck(folders.value);
      if (!unchanged.ok) return unchanged;
      return ok(new FileSecret(new Uint8Array(await handle.readFile())));
    } catch (error) {
      return ioError(name, error);
    } finally {
      await handle.close().catch(() => undefined);
    }
  }

  async function put(name: SecretName, value: Uint8Array | string): Promise<Outcome<void>> {
    const segments = parse(name);
    if (!segments.ok) return segments;
    const checkedRoot = await checkRoot();
    if (!checkedRoot.ok) return checkedRoot;
    const { uid } = checkedRoot.value;
    const folders = await creatingFolders(segments.value, uid, checkedRoot.value.root);
    if (!folders.ok) return folders;
    const checkedFolders = folders.value;
    if (checkedFolders === null) return fail({ kind: "not_found", name });
    const target = join(root, name);
    try {
      const checked = checkStats(await fs.lstat(target), name, "file", uid);
      if (!checked.ok) return checked;
    } catch (error) {
      if (codeOf(error) !== "ENOENT") return ioError(name, error);
    }
    const folder = join(root, ...segments.value);
    const temporary = join(folder, temporaryName());
    const bytes = typeof value === "string" ? new TextEncoder().encode(value) : value;
    let handle: OpenFile;
    try {
      handle = await fs.open(
        temporary,
        constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | constants.O_NOFOLLOW,
        FILE_MODE,
      );
    } catch (error) {
      // Not created, so not ours to remove.
      return ioError(name, error);
    }
    const written = await (async (): Promise<Outcome<void>> => {
      try {
        // open applies the umask; the mode must be exact.
        await handle.chmod(FILE_MODE);
        const opened = await handle.stat();
        const same = await samePath(opened, temporary, name);
        if (!same.ok) return same;
        const unchanged = await recheck(checkedFolders);
        if (!unchanged.ok) return unchanged;
        await handle.writeFile(bytes);
        await handle.sync();
        return ok(undefined);
      } catch (error) {
        return ioError(name, error);
      } finally {
        await handle.close().catch(() => undefined);
      }
    })();
    if (!written.ok) {
      await fs.unlink(temporary).catch(() => undefined);
      return written;
    }
    try {
      await fs.rename(temporary, target);
    } catch (error) {
      await fs.unlink(temporary).catch(() => undefined);
      return ioError(name, error);
    }
    try {
      // The rename is durable once its folder is synced, and each folder once its parent is.
      // Every put syncs the whole path, so a folder whose sync failed in an earlier call is
      // synced again before any later put is acknowledged. A failure here is still `io`, though
      // the new value is in place: the port promises old-or-new after any failure.
      for (let depth = segments.value.length; depth >= 0; depth -= 1)
        await syncFolder(join(root, ...segments.value.slice(0, depth)));
    } catch (error) {
      return ioError(name, error);
    }
    return ok(undefined);
  }

  async function list(): Promise<Outcome<readonly SecretName[]>> {
    const checkedRoot = await checkRoot();
    if (!checkedRoot.ok) return checkedRoot;
    const { uid } = checkedRoot.value;
    const names: SecretName[] = [];
    const walk = async (relative: string): Promise<Outcome<void>> => {
      let entries: string[];
      try {
        entries = await fs.readdir(relative === "" ? root : join(root, relative));
      } catch (error) {
        return ioError(null, error);
      }
      for (const entry of entries) {
        const name = relative === "" ? entry : `${relative}/${entry}`;
        // Temporary files and anything else outside the grammar are not secrets.
        if (!SECRET_NAME.test(name)) continue;
        let stats: FileStatus;
        try {
          stats = await fs.lstat(join(root, name));
        } catch (error) {
          // Removed while listing: not there.
          if (codeOf(error) === "ENOENT") continue;
          return ioError(null, error);
        }
        if (stats.isDirectory() && !stats.isSymbolicLink()) {
          const checked = checkStats(stats, name, "dir", uid);
          if (!checked.ok) return checked;
          const inner = await walk(name);
          if (!inner.ok) return inner;
        } else {
          const checked = checkStats(stats, name, "file", uid);
          if (!checked.ok) return checked;
          names.push(name);
        }
      }
      return ok(undefined);
    };
    const walked = await walk("");
    if (!walked.ok) return walked;
    return ok(names.sort());
  }

  async function health(): Promise<SecretStoreHealth> {
    const checked = await checkRoot();
    if (checked.ok) return { status: "ok" };
    const { error } = checked;
    const reason =
      error.kind === "insecure"
        ? `insecure: ${error.path} ${error.reason}`
        : error.kind === "io" || error.kind === "unsupported"
          ? `${error.kind}: ${error.message}`
          : error.kind;
    return { status: "unavailable", reason };
  }

  return { capabilities: () => CAPABILITIES, health, get, put, list };
}
