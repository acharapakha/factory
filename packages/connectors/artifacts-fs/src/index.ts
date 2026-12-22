// connector-artifacts-fs: per-project content-addressed artifact store on the local file system.
//
// Layout: <root>/projects/<uuid>/artifacts/sha256/<hex>
// Every directory from <root> down is 0700 and every artifact file is 0600, owned by the
// process's effective uid. Writes stage privately (O_CREAT | O_EXCL | O_WRONLY | O_NOFOLLOW),
// verify SHA-256 and nlink === 1, re-check every parent folder's device/inode/mode/owner,
// then publish atomically via rename and directory fsync. Reads open with O_NOFOLLOW, verify
// descriptor identity, nlink === 1, unchanged parent chain, and SHA-256 before returning bytes.

import { createHash, randomBytes } from "node:crypto";
import { constants, promises } from "node:fs";
import { dirname, isAbsolute, join, resolve, sep } from "node:path";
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
  readonly dev: number;
  readonly ino: number;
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
  chmod(mode: number): Promise<void>;
  sync(): Promise<void>;
  close(): Promise<void>;
}

/** File-system operations seam; tests inject faults or mid-call folder swaps here. */
export interface ArtifactFileSystem {
  lstat(path: string): Promise<ArtifactFileStatus>;
  realpath(path: string): Promise<string>;
  mkdir(path: string, mode: number): Promise<void>;
  chmod(path: string, mode: number): Promise<void>;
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
  chmod: (path, mode) => promises.chmod(path, mode),
  open: (path, flags, mode) => promises.open(path, flags, mode),
  rename: (from, to) => promises.rename(from, to),
  unlink: (path) => promises.unlink(path),
};

export interface FsArtifactStoreOptions {
  /** Absolute, canonical path of an existing 0700 directory owned by this process's effective uid. */
  readonly root: string;
  /** Absolute directory roots that may never contain or equal `root` (e.g. sandbox-writable paths). */
  readonly forbiddenRoots?: readonly string[];
  /** Test seam for fault and swap injection. Default: {@link nodeArtifactFileSystem}. */
  readonly fs?: ArtifactFileSystem;
}

const DIR_MODE = 0o700;
const FILE_MODE = 0o600;
const MODE_BITS = 0o7777;
const STICKY_BIT = 0o1000;
const WORLD_WRITE = 0o002;
const GROUP_WRITE = 0o020;

const CAPABILITIES: ArtifactStoreCapabilities = {
  port: "artifact-store",
  connector: "connector-artifacts-fs",
  contentAddressed: true,
  atomicPublish: true,
};

type Outcome<T> = ArtifactStoreResult<T>;
const ok = <T>(value: T): Outcome<T> => ({ ok: true, value });
const fail = (error: ArtifactStoreError): Outcome<never> => ({ ok: false, error });

interface DirSnapshot {
  readonly path: string;
  readonly rel: string;
  readonly dev: number;
  readonly ino: number;
  readonly mode: number;
  readonly uid: number;
}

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

function sameIdentity(a: { readonly dev: number; readonly ino: number }, b: ArtifactFileStatus): boolean {
  return a.dev === b.dev && a.ino === b.ino;
}

/** Creates a local filesystem-backed {@link ArtifactStore}. */
export function fsArtifactStore(options: FsArtifactStoreOptions): ArtifactStore {
  if (!isAbsolute(options.root)) {
    throw new Error("artifact-store root must be an absolute path");
  }
  const root = resolve(options.root);
  const fs = options.fs ?? nodeArtifactFileSystem;
  let putTail: Promise<void> = Promise.resolve();
  const serializePut = async <T>(work: () => Promise<T>): Promise<T> => {
    const prev = putTail;
    let release!: () => void;
    putTail = new Promise<void>((r) => {
      release = r;
    });
    await prev;
    try {
      return await work();
    } finally {
      release();
    }
  };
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
      } catch {
        // Keep resolved path when the forbidden folder does not exist yet.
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
      if ((mode & WORLD_WRITE) !== 0 && (mode & STICKY_BIT) === 0) {
        return fail({ kind: "insecure", path: "..", reason: "ancestor above store root is world-writable" });
      }
      if ((mode & GROUP_WRITE) !== 0 && stat.uid !== uid && stat.uid !== 0) {
        return fail({ kind: "insecure", path: "..", reason: "ancestor above store root is group-writable" });
      }
      const parent = dirname(current);
      if (parent === current) break;
      current = parent;
    }
    return ok(undefined);
  }

  async function checkRoot(uid: number): Promise<Outcome<DirSnapshot>> {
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
    const ancestorCheck = await checkAncestors(uid);
    if (!ancestorCheck.ok) return ancestorCheck;
    return ok({ path: root, rel: ".", dev: stat.dev, ino: stat.ino, mode: stat.mode & MODE_BITS, uid: stat.uid });
  }

  function validateProject(projectId: string): Outcome<void> {
    if (!ARTIFACT_PROJECT_ID.test(projectId)) {
      return fail({ kind: "invalid_project", projectId });
    }
    return ok(undefined);
  }

  function validateDigest(digest: string): Outcome<string> {
    if (!ARTIFACT_DIGEST.test(digest)) {
      return fail({ kind: "invalid_digest", digest });
    }
    return ok(digest.slice("sha256:".length));
  }

  function dirSegments(projectId: string): readonly string[] {
    return ["projects", projectId, "artifacts", "sha256"];
  }

  /** Verifies every existing directory segment without following symlinks. */
  async function verifyDirChain(
    uid: number,
    rootSnap: DirSnapshot,
    segments: readonly string[],
    createMissing: boolean,
  ): Promise<Outcome<readonly DirSnapshot[] | null>> {
    const chain: DirSnapshot[] = [rootSnap];
    let current = root;
    const relParts: string[] = [];
    for (const seg of segments) {
      current = join(current, seg);
      relParts.push(seg);
      const rel = relParts.join("/");
      if (!isWithin(current, root)) {
        return fail({ kind: "insecure", path: rel, reason: "path escapes store root" });
      }
      let stat: ArtifactFileStatus;
      try {
        stat = await fs.lstat(current);
      } catch (error) {
        if (errnoCode(error) === "ENOENT") {
          if (!createMissing) return ok(null);
          try {
            await fs.mkdir(current, DIR_MODE);
            await fs.chmod(current, DIR_MODE);
          } catch (mkdirError) {
            if (errnoCode(mkdirError) !== "EEXIST") {
              return fail({ kind: "io", message: `mkdir ${rel} failed: ${errnoCode(mkdirError) ?? "io"}` });
            }
          }
          try {
            stat = await fs.lstat(current);
          } catch (retryError) {
            return fail({ kind: "io", message: `lstat ${rel} failed: ${errnoCode(retryError) ?? "io"}` });
          }
        } else {
          return fail({ kind: "io", message: `lstat ${rel} failed: ${errnoCode(error) ?? "io"}` });
        }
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
      let real: string;
      try {
        real = await fs.realpath(current);
      } catch (error) {
        return fail({ kind: "insecure", path: rel, reason: `realpath failed: ${errnoCode(error) ?? "io"}` });
      }
      if (real !== current || !isWithin(real, root)) {
        return fail({ kind: "insecure", path: rel, reason: "directory segment resolved outside canonical path" });
      }
      chain.push({ path: current, rel, dev: stat.dev, ino: stat.ino, mode: stat.mode & MODE_BITS, uid: stat.uid });
    }
    return ok(chain);
  }

  /** Re-verifies every directory in `chain` still has the exact same device, inode, mode and owner. */
  async function reverifyDirChain(chain: readonly DirSnapshot[]): Promise<Outcome<void>> {
    for (const snap of chain) {
      let stat: ArtifactFileStatus;
      try {
        stat = await fs.lstat(snap.path);
      } catch (error) {
        return fail({ kind: "insecure", path: snap.rel, reason: `parent recheck failed: ${errnoCode(error) ?? "io"}` });
      }
      if (
        stat.isSymbolicLink() ||
        !stat.isDirectory() ||
        !sameIdentity(snap, stat) ||
        stat.uid !== snap.uid ||
        (stat.mode & MODE_BITS) !== snap.mode
      ) {
        return fail({ kind: "insecure", path: snap.rel, reason: "parent folder changed during operation" });
      }
    }
    return ok(undefined);
  }

  async function syncDir(dirPath: string): Promise<void> {
    const flags = constants.O_RDONLY | (constants.O_DIRECTORY ?? 0) | (constants.O_NOFOLLOW ?? 0);
    let handle: ArtifactOpenFile | undefined;
    try {
      handle = await fs.open(dirPath, flags);
      await handle.sync();
    } catch {
      // Best effort on filesystems that disallow fsync on directory descriptors.
    } finally {
      await handle?.close().catch(() => {});
    }
  }

  async function inspectExistingTarget(
    targetPath: string,
    relPath: string,
    uid: number,
  ): Promise<Outcome<"missing" | ArtifactFileStatus>> {
    let stat: ArtifactFileStatus;
    try {
      stat = await fs.lstat(targetPath);
    } catch (error) {
      if (errnoCode(error) === "ENOENT") return ok("missing");
      return fail({ kind: "io", message: `lstat ${relPath} failed: ${errnoCode(error) ?? "io"}` });
    }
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
    return ok(stat);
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
      return serializePut(async () => {
        const pCheck = validateProject(projectId);
        if (!pCheck.ok) return pCheck;
        if (expectedDigest !== undefined) {
          const dCheck = validateDigest(expectedDigest);
          if (!dCheck.ok) return dCheck;
        }
        const uid = effectiveUid();
        if (!uid.ok) return uid;
        const rootCheck = await checkRoot(uid.value);
        if (!rootCheck.ok) return rootCheck;

        const actualDigest = sha256Digest(bytes);
        if (expectedDigest !== undefined && actualDigest !== expectedDigest) {
          return fail({ kind: "digest_mismatch", expected: expectedDigest, actual: actualDigest });
        }
        const hex = actualDigest.slice("sha256:".length);
        const segments = dirSegments(projectId);
        const chainResult = await verifyDirChain(uid.value, rootCheck.value, segments, true);
        if (!chainResult.ok) return chainResult;
        const chain = chainResult.value;
        if (chain === null) return fail({ kind: "io", message: "could not create project artifact directories" });

        const shaDir = chain[chain.length - 1];
        if (shaDir === undefined) return fail({ kind: "io", message: "missing sha256 directory snapshot" });
        const targetPath = join(shaDir.path, hex);
        const relPath = `projects/${projectId}/artifacts/sha256/${hex}`;

        // Check existing target if any: refuse symlinks, hard links, or wrong permissions before staging.
        const existing = await inspectExistingTarget(targetPath, relPath, uid.value);
        if (!existing.ok) return existing;

        // Stage privately with O_CREAT | O_EXCL | O_RDWR | O_NOFOLLOW and mode 0600.
        const tmpName = `.tmp.${process.pid}.${randomBytes(12).toString("hex")}`;
        const tmpPath = join(shaDir.path, tmpName);
        const openFlags = constants.O_CREAT | constants.O_EXCL | constants.O_RDWR | (constants.O_NOFOLLOW ?? 0);
        let handle: ArtifactOpenFile | undefined;
        let createdTmp = false;
        try {
          try {
            handle = await fs.open(tmpPath, openFlags, FILE_MODE);
            createdTmp = true;
          } catch (error) {
            const code = errnoCode(error);
            if (code === "ELOOP" || code === "EMLINK") {
              return fail({ kind: "insecure", path: relPath, reason: "symlink encountered during private staging" });
            }
            return fail({ kind: "io", message: `open staging file failed: ${code ?? "io"}` });
          }

          await handle.chmod(FILE_MODE);
          await handle.writeFile(bytes);
          await handle.sync();

          const fdStat = await handle.stat();
          if (!fdStat.isFile() || fdStat.uid !== uid.value || (fdStat.mode & MODE_BITS) !== FILE_MODE) {
            return fail({ kind: "insecure", path: relPath, reason: "staging file failed permission or owner check" });
          }
          if (fdStat.nlink !== 1) {
            return fail({ kind: "insecure", path: relPath, reason: "unexpected hard link on staging file" });
          }

          // Re-check staging file identity against lstat and verify parent chain before publish.
          const pathStat = await fs.lstat(tmpPath);
          if (pathStat.isSymbolicLink() || !sameIdentity(fdStat, pathStat) || pathStat.nlink !== 1) {
            return fail({ kind: "insecure", path: relPath, reason: "staging file identity changed before publish" });
          }
          const recheck = await reverifyDirChain(chain);
          if (!recheck.ok) return recheck;

          // Verify digest of the staged file before publishing.
          await handle.close();
          handle = undefined;
          let verifyHandle: ArtifactOpenFile | undefined;
          try {
            verifyHandle = await fs.open(tmpPath, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0));
            const verifyStat = await verifyHandle.stat();
            if (!sameIdentity(fdStat, verifyStat) || verifyStat.nlink !== 1) {
              return fail({
                kind: "insecure",
                path: relPath,
                reason: "staging file changed during digest verification",
              });
            }
            const stagedBytes = await verifyHandle.readFile();
            const stagedDigest = sha256Digest(stagedBytes);
            if (stagedDigest !== actualDigest) {
              return fail({ kind: "digest_mismatch", expected: actualDigest, actual: stagedDigest });
            }
          } finally {
            await verifyHandle?.close().catch(() => {});
          }

          // Final re-check of parent chain and target safety immediately before atomic publish.
          const finalRecheck = await reverifyDirChain(chain);
          if (!finalRecheck.ok) return finalRecheck;
          const targetBeforePublish = await inspectExistingTarget(targetPath, relPath, uid.value);
          if (!targetBeforePublish.ok) return targetBeforePublish;

          await fs.rename(tmpPath, targetPath);
          createdTmp = false;
          await syncDir(shaDir.path);
          return ok({ projectId, digest: actualDigest, size: bytes.byteLength });
        } catch (error) {
          return fail({ kind: "io", message: `artifact put failed: ${errnoCode(error) ?? "io"}` });
        } finally {
          await handle?.close().catch(() => {});
          if (createdTmp) {
            await fs.unlink(tmpPath).catch(() => {});
          }
        }
      });
    },

    async get(projectId: string, digest: string): Promise<Outcome<Uint8Array>> {
      const pCheck = validateProject(projectId);
      if (!pCheck.ok) return pCheck;
      const hexResult = validateDigest(digest);
      if (!hexResult.ok) return hexResult;
      const uid = effectiveUid();
      if (!uid.ok) return uid;
      const rootCheck = await checkRoot(uid.value);
      if (!rootCheck.ok) return rootCheck;

      const chainResult = await verifyDirChain(uid.value, rootCheck.value, dirSegments(projectId), false);
      if (!chainResult.ok) return chainResult;
      const chain = chainResult.value;
      if (chain === null) return fail({ kind: "not_found", projectId, digest });

      const shaDir = chain[chain.length - 1];
      if (shaDir === undefined) return fail({ kind: "not_found", projectId, digest });
      const targetPath = join(shaDir.path, hexResult.value);
      const relPath = `projects/${projectId}/artifacts/sha256/${hexResult.value}`;

      const preStat = await inspectExistingTarget(targetPath, relPath, uid.value);
      if (!preStat.ok) return preStat;
      if (preStat.value === "missing") return fail({ kind: "not_found", projectId, digest });

      let handle: ArtifactOpenFile | undefined;
      try {
        try {
          handle = await fs.open(targetPath, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0));
        } catch (error) {
          const code = errnoCode(error);
          if (code === "ENOENT") return fail({ kind: "not_found", projectId, digest });
          if (code === "ELOOP" || code === "EMLINK") {
            return fail({ kind: "insecure", path: relPath, reason: "artifact path is a symlink" });
          }
          return fail({ kind: "io", message: `open artifact failed: ${code ?? "io"}` });
        }

        const fdStat = await handle.stat();
        if (!fdStat.isFile() || fdStat.uid !== uid.value || (fdStat.mode & MODE_BITS) !== FILE_MODE) {
          return fail({ kind: "insecure", path: relPath, reason: "opened artifact failed permission or owner check" });
        }
        if (fdStat.nlink !== 1) {
          return fail({ kind: "insecure", path: relPath, reason: "unexpected hard link on opened artifact" });
        }

        // Verify descriptor identity against lstat and re-verify parent chain after open.
        const postStat = await inspectExistingTarget(targetPath, relPath, uid.value);
        if (!postStat.ok) return postStat;
        if (postStat.value === "missing" || !sameIdentity(fdStat, postStat.value)) {
          return fail({ kind: "insecure", path: relPath, reason: "artifact changed during read" });
        }
        const recheck = await reverifyDirChain(chain);
        if (!recheck.ok) return recheck;

        const data = await handle.readFile();
        const bytes = new Uint8Array(data.buffer, data.byteOffset, data.byteLength).slice();
        const actual = sha256Digest(bytes);
        if (actual !== digest) {
          return fail({ kind: "digest_mismatch", expected: digest, actual });
        }
        return ok(bytes);
      } catch (error) {
        return fail({ kind: "io", message: `read artifact failed: ${errnoCode(error) ?? "io"}` });
      } finally {
        await handle?.close().catch(() => {});
      }
    },

    async has(projectId: string, digest: string): Promise<Outcome<boolean>> {
      const pCheck = validateProject(projectId);
      if (!pCheck.ok) return pCheck;
      const hexResult = validateDigest(digest);
      if (!hexResult.ok) return hexResult;
      const uid = effectiveUid();
      if (!uid.ok) return uid;
      const rootCheck = await checkRoot(uid.value);
      if (!rootCheck.ok) return rootCheck;

      const chainResult = await verifyDirChain(uid.value, rootCheck.value, dirSegments(projectId), false);
      if (!chainResult.ok) return chainResult;
      const chain = chainResult.value;
      if (chain === null) return ok(false);

      const shaDir = chain[chain.length - 1];
      if (shaDir === undefined) return ok(false);
      const targetPath = join(shaDir.path, hexResult.value);
      const relPath = `projects/${projectId}/artifacts/sha256/${hexResult.value}`;

      const stat = await inspectExistingTarget(targetPath, relPath, uid.value);
      if (!stat.ok) return stat;
      const recheck = await reverifyDirChain(chain);
      if (!recheck.ok) return recheck;
      return ok(stat.value !== "missing");
    },
  };
}
