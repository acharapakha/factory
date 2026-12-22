// connector-secrets-file: the secret-store port over local files.
//
// Layout: the secret `a/b/c` is the file `<root>/a/b/c`. The root and every folder below it
// are 0700, every secret file 0600, all owned by the service user; anything else, and any
// link on the path, is refused, never repaired. A put writes a temporary file beside the
// target and renames it over the target, so readers see the old value or the new one.

import { randomBytes } from "node:crypto";
import { constants, type Stats } from "node:fs";
import { chmod, lstat, mkdir, open, readdir, realpath, rename, unlink } from "node:fs/promises";
import { dirname, isAbsolute, join } from "node:path";
import { inspect } from "node:util";
import {
  SECRET_NAME,
  type Secret,
  type SecretName,
  type SecretStore,
  type SecretStoreError,
  type SecretStoreResult,
} from "@acharapakha/factory-ports/secret-store";

export interface FileSecretStoreOptions {
  /** Absolute, canonical path of an existing folder: mode 0700, owned by `owner`, no link anywhere on it. */
  readonly root: string;
  /** The uid that must own the root, its folders and its files. Default: this process's effective uid. */
  readonly owner?: number;
}

const DIR_MODE = 0o700;
const FILE_MODE = 0o600;
const PLACEHOLDER = "[secret]";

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
    return PLACEHOLDER;
  }
  toJSON(): string {
    return PLACEHOLDER;
  }
  [inspect.custom](): string {
    return `Secret ${PLACEHOLDER}`;
  }
}

type Outcome<T> = SecretStoreResult<T>;
const ok = <T>(value: T): Outcome<T> => ({ ok: true, value });
const fail = (error: SecretStoreError): Outcome<never> => ({ ok: false, error });
const insecure = (path: string, reason: string): Outcome<never> => fail({ kind: "insecure", path, reason });

/** A leading dot keeps it outside the name grammar: never listed, never a secret's file. */
const temporaryName = (): string => `.tmp-${randomBytes(12).toString("hex")}`;
const octal = (mode: number): string => `0${(mode & 0o777).toString(8).padStart(3, "0")}`;
const codeOf = (error: unknown): string | undefined =>
  error instanceof Error && "code" in error && typeof error.code === "string" ? error.code : undefined;
/** An fs error's code and syscall only: its message repeats paths, which callers do not need twice. */
const ioError = (name: SecretName | null, error: unknown): Outcome<never> =>
  fail({ kind: "io", name, message: codeOf(error) ?? (error instanceof Error ? error.name : "unknown error") });

/** `stats` is a folder (or file) of the right mode and owner; `path` is relative to the root. */
function checkStats(stats: Stats, path: string, want: "dir" | "file", owner: number): Outcome<void> {
  if (stats.isSymbolicLink()) return insecure(path, "is a link");
  if (want === "dir" ? !stats.isDirectory() : !stats.isFile()) return insecure(path, `is not a ${want}`);
  if (stats.uid !== owner) return insecure(path, `is owned by uid ${stats.uid}, not ${owner}`);
  const mode = want === "dir" ? DIR_MODE : FILE_MODE;
  if ((stats.mode & 0o777) !== mode) return insecure(path, `mode is ${octal(stats.mode)}, not ${octal(mode)}`);
  return ok(undefined);
}

/**
 * The secret store over `options.root`. Nothing is checked or created here; every call checks
 * the root and the path it uses, so a change of mode or owner is refused from the next call on.
 */
export function fileSecretStore(options: FileSecretStoreOptions): SecretStore {
  const { root } = options;
  if (!isAbsolute(root)) throw new TypeError("connector-secrets-file: root must be an absolute path");
  const owner = options.owner ?? process.geteuid?.();

  /**
   * The root: canonical (so no link above it), a 0700 folder of the owner, and below folders
   * only the owner or the superuser can change (a sticky folder, such as /tmp, counts as safe):
   * anyone else who could write one could swap the root for a link between two checks.
   */
  async function checkRoot(): Promise<Outcome<number>> {
    if (owner === undefined || process.platform === "win32")
      return fail({ kind: "unsupported", message: "needs POSIX file modes and owners" });
    try {
      if ((await realpath(root)) !== root) return insecure(".", "the root path is not canonical: it passes a link");
      const checked = checkStats(await lstat(root), ".", "dir", owner);
      if (!checked.ok) return checked;
      let relative = "..";
      for (let above = dirname(root); ; above = dirname(above), relative += "/..") {
        const stats = await lstat(above);
        if (stats.uid !== owner && stats.uid !== 0)
          return insecure(relative, `a folder above the root is owned by uid ${stats.uid}`);
        if ((stats.mode & 0o022) !== 0 && (stats.mode & 0o1000) === 0)
          return insecure(relative, "a folder above the root is writable by others and not sticky");
        if (dirname(above) === above) break;
      }
      return ok(owner);
    } catch (error) {
      return ioError(null, error);
    }
  }

  /**
   * Folder creation runs one call at a time per store, so no call of this store sees a folder
   * between its mkdir and its chmod. Another process creating the same folder under a umask that
   * strips owner bits can still see it early; that call is refused as `insecure`, never served.
   */
  let creating: Promise<unknown> = Promise.resolve();
  function creatingFolders(segments: readonly string[], uid: number): Promise<Outcome<boolean>> {
    const run = creating.then(() => checkFolders(segments, true, uid));
    creating = run.catch(() => undefined);
    return run;
  }

  /** Checks each folder of `segments` below the root; creates missing ones when `create`. */
  async function checkFolders(segments: readonly string[], create: boolean, uid: number): Promise<Outcome<boolean>> {
    for (let depth = 1; depth <= segments.length; depth += 1) {
      const relative = segments.slice(0, depth).join("/");
      const path = join(root, relative);
      let stats: Stats;
      try {
        stats = await lstat(path);
      } catch (error) {
        if (codeOf(error) !== "ENOENT") return ioError(null, error);
        if (!create) return ok(false);
        try {
          await mkdir(path, { mode: DIR_MODE });
          // mkdir applies the umask; the mode must be exact.
          await chmod(path, DIR_MODE);
        } catch (made) {
          // Another process made it first: it is checked below like any folder.
          if (codeOf(made) !== "EEXIST") return ioError(null, made);
        }
        try {
          stats = await lstat(path);
        } catch (after) {
          return ioError(null, after);
        }
      }
      const checked = checkStats(stats, relative, "dir", uid);
      if (!checked.ok) return checked;
    }
    return ok(true);
  }

  /** The folders above the name's file, once the name passes the grammar. */
  function parse(name: string): Outcome<{ folders: readonly string[] }> {
    if (!SECRET_NAME.test(name)) return fail({ kind: "invalid_name", name });
    return ok({ folders: name.split("/").slice(0, -1) });
  }

  async function get(name: SecretName): Promise<Outcome<Secret>> {
    const parsed = parse(name);
    if (!parsed.ok) return parsed;
    const uid = await checkRoot();
    if (!uid.ok) return uid;
    const folders = await checkFolders(parsed.value.folders, false, uid.value);
    if (!folders.ok) return folders;
    if (!folders.value) return fail({ kind: "not_found", name });
    let handle: Awaited<ReturnType<typeof open>>;
    try {
      // No following a link; no blocking on a FIFO. The checks run on what was opened.
      handle = await open(join(root, name), constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
    } catch (error) {
      const code = codeOf(error);
      if (code === "ENOENT") return fail({ kind: "not_found", name });
      if (code === "ELOOP") return insecure(name, "is a link");
      return ioError(name, error);
    }
    try {
      const checked = checkStats(await handle.stat(), name, "file", uid.value);
      if (!checked.ok) return checked;
      return ok(new FileSecret(new Uint8Array(await handle.readFile())));
    } catch (error) {
      return ioError(name, error);
    } finally {
      await handle.close().catch(() => undefined);
    }
  }

  async function put(name: SecretName, value: Uint8Array | string): Promise<Outcome<void>> {
    const parsed = parse(name);
    if (!parsed.ok) return parsed;
    const uid = await checkRoot();
    if (!uid.ok) return uid;
    const folders = await creatingFolders(parsed.value.folders, uid.value);
    if (!folders.ok) return folders;
    const target = join(root, name);
    try {
      const existing = await lstat(target);
      const checked = checkStats(existing, name, "file", uid.value);
      if (!checked.ok) return checked;
    } catch (error) {
      if (codeOf(error) !== "ENOENT") return ioError(name, error);
    }
    const folder = join(root, ...parsed.value.folders);
    const temporary = join(folder, temporaryName());
    const bytes = typeof value === "string" ? new TextEncoder().encode(value) : value;
    try {
      const handle = await open(
        temporary,
        constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | constants.O_NOFOLLOW,
        FILE_MODE,
      );
      try {
        // open applies the umask; the mode must be exact.
        await handle.chmod(FILE_MODE);
        await handle.writeFile(bytes);
        await handle.sync();
      } finally {
        await handle.close();
      }
      await rename(temporary, target);
    } catch (error) {
      await unlink(temporary).catch(() => undefined);
      return ioError(name, error);
    }
    try {
      // The rename itself is durable once the folder is synced. A failure here is still `io`,
      // though the new value is in place: the port promises old-or-new after any failure.
      const dir = await open(folder, constants.O_RDONLY);
      try {
        await dir.sync();
      } finally {
        await dir.close().catch(() => undefined);
      }
    } catch (error) {
      return ioError(name, error);
    }
    return ok(undefined);
  }

  async function list(): Promise<Outcome<readonly SecretName[]>> {
    const uid = await checkRoot();
    if (!uid.ok) return uid;
    const names: SecretName[] = [];
    const walk = async (relative: string): Promise<Outcome<void>> => {
      let entries: string[];
      try {
        entries = await readdir(relative === "" ? root : join(root, relative));
      } catch (error) {
        return ioError(null, error);
      }
      for (const entry of entries) {
        const name = relative === "" ? entry : `${relative}/${entry}`;
        // Temporary files and anything else outside the grammar are not secrets.
        if (!SECRET_NAME.test(name)) continue;
        let stats: Stats;
        try {
          stats = await lstat(join(root, name));
        } catch (error) {
          // Removed while listing: not there.
          if (codeOf(error) === "ENOENT") continue;
          return ioError(null, error);
        }
        if (stats.isDirectory() && !stats.isSymbolicLink()) {
          const checked = checkStats(stats, name, "dir", uid.value);
          if (!checked.ok) return checked;
          const inner = await walk(name);
          if (!inner.ok) return inner;
        } else {
          const checked = checkStats(stats, name, "file", uid.value);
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

  return { get, put, list };
}
