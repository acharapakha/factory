// connector-artifacts-fs: per-project content-addressed artifact store on the local file system.
//
// Layout: <root>/projects/<uuid>/artifacts/sha256/<hex>
// Every directory from <root> down is 0700 and every artifact file is 0600, owned by the
// process's effective uid. A write stages privately, reads the staged bytes back against the
// digest, renames, and syncs every directory on the path. A read checks the file and the digest.
// A process of the same user can change these folders at any time; see "Limit" in the charter.

import { createHash, randomBytes } from "node:crypto";
import { constants, promises } from "node:fs";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import {
  ARTIFACT_DIGEST,
  ARTIFACT_PROJECT_ID,
  type ArtifactRef,
  type ArtifactStore,
  type ArtifactStoreCapabilities,
  type ArtifactStoreError,
  type ArtifactStoreHealth,
  type ArtifactStoreResult,
} from "@acharapakha/factory-ports/artifact-store";

/** Subset of fs.Stats read by the store. */
export interface ArtifactFileStatus {
  readonly mode: number;
  readonly uid: number;
  readonly nlink: number;
  isFile(): boolean;
  isDirectory(): boolean;
  isSymbolicLink(): boolean;
}

/** Subset of fs.FileHandle used by the store. */
export interface ArtifactOpenFile {
  stat(): Promise<ArtifactFileStatus>;
  readFile(): Promise<Uint8Array>;
  writeFile(data: Uint8Array): Promise<void>;
  sync(): Promise<void>;
  close(): Promise<void>;
}

/** File-system operations seam; tests inject faults here. */
export interface ArtifactFileSystem {
  lstat(path: string): Promise<ArtifactFileStatus>;
  realpath(path: string): Promise<string>;
  mkdir(path: string, mode: number): Promise<void>;
  open(path: string, flags: number, mode?: number): Promise<ArtifactOpenFile>;
  rename(from: string, to: string): Promise<void>;
  unlink(path: string): Promise<void>;
}

export const nodeArtifactFileSystem: ArtifactFileSystem = {
  lstat: (path) => promises.lstat(path),
  realpath: (path) => promises.realpath(path),
  mkdir: async (path, mode) => {
    await promises.mkdir(path, { mode });
  },
  open: (path, flags, mode) => promises.open(path, flags, mode),
  rename: (from, to) => promises.rename(from, to),
  unlink: (path) => promises.unlink(path),
};

export interface FsArtifactStoreOptions {
  /** Absolute, canonical path of an existing 0700 directory owned by this process's effective uid. */
  readonly root: string;
  /** Absolute directory roots that may never contain or equal `root` (e.g. sandbox-writable paths). */
  readonly forbiddenRoots?: readonly string[];
  /** Test seam for fault injection. Default: {@link nodeArtifactFileSystem}. */
  readonly fs?: ArtifactFileSystem;
}

const DIR_MODE = 0o700;
const FILE_MODE = 0o600;
const MODE_BITS = 0o7777;
const STICKY_BIT = 0o1000;
const SHARED_WRITE = 0o022;

const CAPABILITIES: ArtifactStoreCapabilities = {
  port: "artifact-store",
  connector: "connector-artifacts-fs",
  contentAddressed: true,
  atomicPublish: true,
};

type Outcome<T> = ArtifactStoreResult<T>;
const ok = <T>(value: T): Outcome<T> => ({ ok: true, value });
const fail = (error: ArtifactStoreError): Outcome<never> => ({ ok: false, error });

function errnoCode(error: unknown): string | undefined {
  if (typeof error !== "object" || error === null) return undefined;
  const code = Reflect.get(error, "code");
  return typeof code === "string" ? code : undefined;
}

function sha256Digest(bytes: Uint8Array): string {
  return `sha256:${createHash("sha256").update(bytes).digest("hex")}`;
}

/** True when `candidate` equals `parent` or sits strictly beneath `parent` on a path-component boundary. */
function isWithin(candidate: string, parent: string): boolean {
  const normParent = parent.endsWith(sep) && parent !== sep ? parent.slice(0, -1) : parent;
  const normCandidate = candidate.endsWith(sep) && candidate !== sep ? candidate.slice(0, -1) : candidate;
  if (normCandidate === normParent) return true;
  const prefix = normParent === sep ? sep : `${normParent}${sep}`;
  return normCandidate.startsWith(prefix);
}

/** Creates a local filesystem-backed {@link ArtifactStore}. */
export function fsArtifactStore(options: FsArtifactStoreOptions): ArtifactStore {
  if (!isAbsolute(options.root)) {
    throw new Error("artifact-store root must be an absolute path");
  }
  const root = resolve(options.root);
  const fs = options.fs ?? nodeArtifactFileSystem;
  const forbiddenRoots = (options.forbiddenRoots ?? []).map((entry) => {
    if (!isAbsolute(entry)) throw new Error("forbidden artifact-store root must be an absolute path");
    return resolve(entry);
  });

  function effectiveUid(): Outcome<number> {
    if (process.platform === "win32" || typeof process.geteuid !== "function") {
      return fail({ kind: "unsupported", message: "POSIX file ownership and modes are required" });
    }
    return ok(process.geteuid());
  }

  async function checkForbiddenRoots(canonicalRoot: string): Promise<Outcome<void>> {
    for (const rawForbidden of forbiddenRoots) {
      let canonicalForbidden = rawForbidden;
      try {
        canonicalForbidden = await fs.realpath(rawForbidden);
      } catch (error) {
        // A folder that doesn't exist can't hold the root. Any other failure leaves that unknown.
        if (errnoCode(error) !== "ENOENT") {
          return fail({
            kind: "insecure",
            path: ".",
            reason: `forbidden folder can't be resolved: ${errnoCode(error) ?? "io"}`,
          });
        }
      }
      if (isWithin(canonicalRoot, canonicalForbidden) || isWithin(root, rawForbidden)) {
        return fail({
          kind: "insecure",
          path: ".",
          reason: "store root is inside a forbidden sandbox-writable folder",
        });
      }
    }
    return ok(undefined);
  }

  async function checkAncestors(uid: number): Promise<Outcome<void>> {
    let current = dirname(root);
    for (;;) {
      let stat: ArtifactFileStatus;
      try {
        stat = await fs.lstat(current);
      } catch (error) {
        return fail({ kind: "insecure", path: "..", reason: `ancestor check failed: ${errnoCode(error) ?? "io"}` });
      }
      if (stat.isSymbolicLink() || !stat.isDirectory()) {
        return fail({ kind: "insecure", path: "..", reason: "ancestor above store root is not a real directory" });
      }
      if (stat.uid !== uid && stat.uid !== 0) {
        return fail({ kind: "insecure", path: "..", reason: "ancestor above store root has untrusted owner" });
      }
      const mode = stat.mode & MODE_BITS;
      if ((mode & SHARED_WRITE) !== 0 && (mode & STICKY_BIT) === 0) {
        return fail({ kind: "insecure", path: "..", reason: "ancestor above store root is writable by other users" });
      }
      const parent = dirname(current);
      if (parent === current) break;
      current = parent;
    }
    return ok(undefined);
  }

  async function checkRoot(uid: number): Promise<Outcome<void>> {
    let stat: ArtifactFileStatus;
    try {
      stat = await fs.lstat(root);
    } catch (error) {
      return fail({ kind: "insecure", path: ".", reason: `root unavailable: ${errnoCode(error) ?? "io"}` });
    }
    if (stat.isSymbolicLink() || !stat.isDirectory()) {
      return fail({ kind: "insecure", path: ".", reason: "store root must be a real directory" });
    }
    if (stat.uid !== uid) {
      return fail({ kind: "insecure", path: ".", reason: "store root is not owned by the service user" });
    }
    if ((stat.mode & MODE_BITS) !== DIR_MODE) {
      return fail({ kind: "insecure", path: ".", reason: "store root must have mode 0700" });
    }
    let canonical: string;
    try {
      canonical = await fs.realpath(root);
    } catch (error) {
      return fail({ kind: "insecure", path: ".", reason: `root realpath failed: ${errnoCode(error) ?? "io"}` });
    }
    if (canonical !== root) {
      return fail({ kind: "insecure", path: ".", reason: "store root is not canonical (contains a symlink)" });
    }
    const forbiddenCheck = await checkForbiddenRoots(canonical);
    if (!forbiddenCheck.ok) return forbiddenCheck;
    return checkAncestors(uid);
  }

  /** The project's artifact folders, from the root down. The project ID is a checked UUID, so none leaves the root. */
  function projectDirs(projectId: string): readonly string[] {
    const dirs = [root];
    for (const segment of ["projects", projectId, "artifacts", "sha256"]) {
      dirs.push(join(dirs[dirs.length - 1] ?? root, segment));
    }
    return dirs;
  }

  /** Checks every folder below the root without following links. A read stops at the first absent one. */
  async function checkProjectDirs(uid: number, projectId: string, create: boolean): Promise<Outcome<void>> {
    for (const dir of projectDirs(projectId).slice(1)) {
      const rel = relative(root, dir);
      let stat: ArtifactFileStatus;
      try {
        if (create) {
          await fs.mkdir(dir, DIR_MODE).catch((error: unknown) => {
            if (errnoCode(error) !== "EEXIST") throw error;
          });
        }
        stat = await fs.lstat(dir);
      } catch (error) {
        if (!create && errnoCode(error) === "ENOENT") return ok(undefined);
        return fail({ kind: "io", message: `folder ${rel} failed: ${errnoCode(error) ?? "io"}` });
      }
      if (stat.isSymbolicLink() || !stat.isDirectory()) {
        return fail({ kind: "insecure", path: rel, reason: "directory segment is a symlink or not a directory" });
      }
      if (stat.uid !== uid) {
        return fail({ kind: "insecure", path: rel, reason: "directory segment is not owned by the service user" });
      }
      if ((stat.mode & MODE_BITS) !== DIR_MODE) {
        return fail({ kind: "insecure", path: rel, reason: "directory segment must have mode 0700" });
      }
    }
    return ok(undefined);
  }

  /** Makes the published name durable, and every folder name above it: this or an earlier put may have made them. */
  async function syncDirs(projectId: string): Promise<void> {
    for (const dir of [...projectDirs(projectId)].reverse()) {
      const handle = await fs.open(dir, constants.O_RDONLY | constants.O_DIRECTORY | constants.O_NOFOLLOW);
      try {
        await handle.sync();
      } finally {
        await handle.close();
      }
    }
  }

  function checkFile(stat: ArtifactFileStatus, relPath: string, uid: number): Outcome<void> {
    if (stat.isSymbolicLink() || !stat.isFile()) {
      return fail({ kind: "insecure", path: relPath, reason: "artifact path is a symlink or not a regular file" });
    }
    if (stat.uid !== uid) {
      return fail({ kind: "insecure", path: relPath, reason: "artifact file is not owned by the service user" });
    }
    if ((stat.mode & MODE_BITS) !== FILE_MODE) {
      return fail({ kind: "insecure", path: relPath, reason: "artifact file must have mode 0600" });
    }
    if (stat.nlink !== 1) {
      return fail({ kind: "insecure", path: relPath, reason: "unexpected hard link on artifact file" });
    }
    return ok(undefined);
  }

  /** Whether a safe file is at `path`. A link or a file with other rights is an error. */
  async function filePresent(path: string, relPath: string, uid: number): Promise<Outcome<boolean>> {
    let stat: ArtifactFileStatus;
    try {
      stat = await fs.lstat(path);
    } catch (error) {
      if (errnoCode(error) === "ENOENT") return ok(false);
      return fail({ kind: "io", message: `lstat ${relPath} failed: ${errnoCode(error) ?? "io"}` });
    }
    const checked = checkFile(stat, relPath, uid);
    return checked.ok ? ok(true) : checked;
  }

  /** Reads the file at `path` through one descriptor and checks its safety and its digest. `null`: absent. */
  async function readChecked(
    path: string,
    relPath: string,
    uid: number,
    digest: string,
  ): Promise<Outcome<Uint8Array | null>> {
    let handle: ArtifactOpenFile | undefined;
    try {
      // O_NONBLOCK: opening a named pipe must fail the file check, not wait for a writer.
      handle = await fs.open(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
      const checked = checkFile(await handle.stat(), relPath, uid);
      if (!checked.ok) return checked;
      const bytes = Uint8Array.from(await handle.readFile());
      const actual = sha256Digest(bytes);
      return actual === digest ? ok(bytes) : fail({ kind: "digest_mismatch", expected: digest, actual });
    } catch (error) {
      const code = errnoCode(error);
      if (code === "ENOENT") return ok(null);
      if (code === "ELOOP" || code === "EMLINK") {
        return fail({ kind: "insecure", path: relPath, reason: "artifact path is a symlink" });
      }
      return fail({ kind: "io", message: `read ${relPath} failed: ${code ?? "io"}` });
    } finally {
      await handle?.close().catch(() => {});
    }
  }

  interface Located {
    readonly uid: number;
    readonly path: string;
    readonly relPath: string;
  }

  /** Checks the input, the root and the project's folders, and names the artifact's file. */
  async function locate(projectId: string, digest: string, create: boolean): Promise<Outcome<Located>> {
    if (!ARTIFACT_PROJECT_ID.test(projectId)) return fail({ kind: "invalid_project", projectId });
    if (!ARTIFACT_DIGEST.test(digest)) return fail({ kind: "invalid_digest", digest });
    const uid = effectiveUid();
    if (!uid.ok) return uid;
    const rootCheck = await checkRoot(uid.value);
    if (!rootCheck.ok) return rootCheck;
    const dirs = await checkProjectDirs(uid.value, projectId, create);
    if (!dirs.ok) return dirs;
    const relPath = join("projects", projectId, "artifacts", "sha256", digest.slice("sha256:".length));
    return ok({ uid: uid.value, path: join(root, relPath), relPath });
  }

  return {
    capabilities: () => CAPABILITIES,

    async health(): Promise<ArtifactStoreHealth> {
      const uid = effectiveUid();
      if (!uid.ok) return { status: "unavailable", reason: uid.error.kind };
      const checked = await checkRoot(uid.value);
      if (!checked.ok) {
        const reason = checked.error.kind === "insecure" ? checked.error.reason : checked.error.kind;
        return { status: "unavailable", reason };
      }
      return { status: "ok" };
    },

    async put(projectId: string, bytes: Uint8Array, expectedDigest?: string): Promise<Outcome<ArtifactRef>> {
      const digest = sha256Digest(bytes);
      const size = bytes.byteLength;
      if (expectedDigest !== undefined && expectedDigest !== digest) {
        if (!ARTIFACT_DIGEST.test(expectedDigest)) return fail({ kind: "invalid_digest", digest: expectedDigest });
        return fail({ kind: "digest_mismatch", expected: expectedDigest, actual: digest });
      }
      const located = await locate(projectId, digest, true);
      if (!located.ok) return located;
      const { uid, path, relPath } = located.value;
      const existing = await filePresent(path, relPath, uid);
      if (!existing.ok) return existing;

      const staged = join(dirname(path), `.tmp.${process.pid}.${randomBytes(12).toString("hex")}`);
      try {
        const handle = await fs.open(
          staged,
          constants.O_CREAT | constants.O_EXCL | constants.O_WRONLY | constants.O_NOFOLLOW,
          FILE_MODE,
        );
        try {
          await handle.writeFile(bytes);
          await handle.sync();
        } finally {
          await handle.close();
        }
        const written = await readChecked(staged, relPath, uid, digest);
        if (!written.ok) return written;
        await fs.rename(staged, path);
        await syncDirs(projectId);
        return ok({ projectId, digest, size });
      } catch (error) {
        return fail({ kind: "io", message: `artifact put failed: ${errnoCode(error) ?? "io"}` });
      } finally {
        // Gone already when the rename succeeded.
        await fs.unlink(staged).catch(() => {});
      }
    },

    async get(projectId: string, digest: string): Promise<Outcome<Uint8Array>> {
      const located = await locate(projectId, digest, false);
      if (!located.ok) return located;
      const { uid, path, relPath } = located.value;
      const read = await readChecked(path, relPath, uid, digest);
      if (!read.ok) return read;
      return read.value === null ? fail({ kind: "not_found", projectId, digest }) : ok(read.value);
    },

    async has(projectId: string, digest: string): Promise<Outcome<boolean>> {
      const located = await locate(projectId, digest, false);
      if (!located.ok) return located;
      return filePresent(located.value.path, located.value.relPath, located.value.uid);
    },
  };
}
