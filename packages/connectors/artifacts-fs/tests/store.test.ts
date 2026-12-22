import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { chmod, link, lstat, mkdir, mkdtemp, readFile, realpath, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, test } from "node:test";
import type { ArtifactStoreError, ArtifactStoreResult } from "@acharapakha/factory-ports/artifact-store";
import { artifactStoreConformance } from "@acharapakha/factory-ports/artifact-store/conformance";
import { type ArtifactFileSystem, fsArtifactStore, nodeArtifactFileSystem } from "../src/index.ts";

const P1 = "11111111-1111-4111-8111-111111111111";
const P2 = "22222222-2222-4222-8222-222222222222";
const sha256 = (bytes: Uint8Array): string => `sha256:${createHash("sha256").update(bytes).digest("hex")}`;
const hexOf = (digest: string): string => digest.slice("sha256:".length);

function okValue<T>(result: ArtifactStoreResult<T>): T {
  if (!result.ok) assert.fail(`expected ok, got ${JSON.stringify(result.error)}`);
  return result.value;
}

function errValue<T>(result: ArtifactStoreResult<T>): ArtifactStoreError {
  if (result.ok) assert.fail("expected error, got ok");
  return result.error;
}

async function makeRoot(): Promise<{ root: string; base: string }> {
  const base = await realpath(await mkdtemp(join(tmpdir(), "factory-artifacts-")));
  const root = join(base, "store");
  await mkdir(root, { mode: 0o700 });
  await chmod(root, 0o700);
  return { root, base };
}

artifactStoreConformance("connector-artifacts-fs", async () => {
  const { root, base } = await makeRoot();
  return {
    store: fsArtifactStore({ root }),
    dispose: () => rm(base, { recursive: true, force: true }),
  };
});

describe("connector-artifacts-fs layout, integrity and isolation", () => {
  const bases: string[] = [];
  afterEach(async () => {
    for (const dir of bases) await rm(dir, { recursive: true, force: true });
    bases.length = 0;
  });

  async function setup(): Promise<{ root: string; base: string }> {
    const made = await makeRoot();
    bases.push(made.base);
    return made;
  }

  // Why: callers and operators depend on the exact on-disk layout projects/<uuid>/artifacts/sha256/<hex>.
  test("stores files at projects/<uuid>/artifacts/sha256/<hex> with 0700 dirs and 0600 file", async () => {
    const { root } = await setup();
    const store = fsArtifactStore({ root });
    const bytes = new TextEncoder().encode("artifact-layout-check");
    const ref = okValue(await store.put(P1, bytes));
    const expectedPath = join(root, "projects", P1, "artifacts", "sha256", hexOf(ref.digest));
    const stat = await lstat(expectedPath);
    assert.equal(stat.isFile(), true);
    assert.equal(stat.mode & 0o7777, 0o600);
    assert.equal(stat.nlink, 1);
    assert.deepEqual(new Uint8Array(await readFile(expectedPath)), bytes);
  });

  // Why: bit-rot or tampering after publish must never be returned as valid artifact bytes.
  test("get re-verifies the digest and refuses tampered bytes", async () => {
    const { root } = await setup();
    const store = fsArtifactStore({ root });
    const bytes = new TextEncoder().encode("original-bytes");
    const ref = okValue(await store.put(P1, bytes));
    const filePath = join(root, "projects", P1, "artifacts", "sha256", hexOf(ref.digest));
    await writeFile(filePath, new TextEncoder().encode("tampered-bytes"));
    await chmod(filePath, 0o600);

    const error = errValue(await store.get(P1, ref.digest));
    assert.equal(error.kind, "digest_mismatch");
  });

  // Why: symlinks anywhere along the project path could redirect reads or writes to another project.
  test("refuses symlinks on parent folders and target files on read and create, leaving P2 unchanged", async () => {
    const { root } = await setup();
    const store = fsArtifactStore({ root });
    const p2Bytes = new TextEncoder().encode("p2-canary-secret");
    const p2Ref = okValue(await store.put(P2, p2Bytes));

    // Symlink P1 project dir -> P2 project dir
    const p1Dir = join(root, "projects", P1);
    const p2Dir = join(root, "projects", P2);
    await symlink(p2Dir, p1Dir);

    assert.equal(errValue(await store.get(P1, p2Ref.digest)).kind, "insecure");
    assert.equal(errValue(await store.has(P1, p2Ref.digest)).kind, "insecure");
    assert.equal(errValue(await store.put(P1, new TextEncoder().encode("overwrite"))).kind, "insecure");
    assert.deepEqual(okValue(await store.get(P2, p2Ref.digest)), p2Bytes);

    // Replace symlink dir with real dirs and plant a symlink target file pointing to P2's artifact.
    await rm(p1Dir, { recursive: true, force: true });
    const p1ShaDir = join(root, "projects", P1, "artifacts", "sha256");
    await mkdir(p1ShaDir, { recursive: true, mode: 0o700 });
    for (const d of [join(root, "projects", P1), join(root, "projects", P1, "artifacts"), p1ShaDir]) {
      await chmod(d, 0o700);
    }
    const p2File = join(root, "projects", P2, "artifacts", "sha256", hexOf(p2Ref.digest));
    const p1Link = join(p1ShaDir, hexOf(p2Ref.digest));
    await symlink(p2File, p1Link);

    assert.equal(errValue(await store.get(P1, p2Ref.digest)).kind, "insecure");
    assert.equal(errValue(await store.put(P1, p2Bytes)).kind, "insecure");
    assert.deepEqual(okValue(await store.get(P2, p2Ref.digest)), p2Bytes);
  });

  // Why: a hard link shares the inode with another project or untrusted location; nlink > 1 must fail.
  test("refuses hard links on read, has, and create, leaving P2 unchanged", async () => {
    const { root } = await setup();
    const store = fsArtifactStore({ root });
    const p2Bytes = new TextEncoder().encode("p2-hardlink-canary");
    const p2Ref = okValue(await store.put(P2, p2Bytes));
    const p2File = join(root, "projects", P2, "artifacts", "sha256", hexOf(p2Ref.digest));

    const p1ShaDir = join(root, "projects", P1, "artifacts", "sha256");
    await mkdir(p1ShaDir, { recursive: true, mode: 0o700 });
    for (const d of [join(root, "projects", P1), join(root, "projects", P1, "artifacts"), p1ShaDir]) {
      await chmod(d, 0o700);
    }
    const p1HardLink = join(p1ShaDir, hexOf(p2Ref.digest));
    await link(p2File, p1HardLink);

    assert.equal(errValue(await store.get(P1, p2Ref.digest)).kind, "insecure");
    assert.equal(errValue(await store.has(P1, p2Ref.digest)).kind, "insecure");
    assert.equal(errValue(await store.put(P1, p2Bytes)).kind, "insecure");
    // Unlink P1's hard link and verify P2's bytes are untouched.
    await rm(p1HardLink);
    assert.deepEqual(okValue(await store.get(P2, p2Ref.digest)), p2Bytes);
  });

  // Why: sibling-prefix paths (e.g. <root>-sibling or <project>-sibling) must never pass containment.
  test("refuses sibling-prefix roots and sandbox-writable roots", async () => {
    const { root, base } = await setup();
    const sandboxDir = join(base, "sandbox");
    await mkdir(sandboxDir, { mode: 0o700 });
    await chmod(sandboxDir, 0o700);
    const insideSandbox = join(sandboxDir, "artifacts");
    await mkdir(insideSandbox, { mode: 0o700 });
    await chmod(insideSandbox, 0o700);

    // Relative root throws immediately.
    assert.throws(() => fsArtifactStore({ root: "relative/path" }));

    // Root inside or equal to a sandbox-writable folder is refused as insecure.
    const badEqual = fsArtifactStore({ root: sandboxDir, forbiddenRoots: [sandboxDir] });
    assert.equal((await badEqual.health()).status, "unavailable");
    assert.equal(errValue(await badEqual.put(P1, new Uint8Array([1]))).kind, "insecure");

    const badInside = fsArtifactStore({ root: insideSandbox, forbiddenRoots: [sandboxDir] });
    assert.equal(errValue(await badInside.put(P1, new Uint8Array([1]))).kind, "insecure");

    // Sibling prefix `<base>/sandbox-ok` is NOT inside `<base>/sandbox`, so it works.
    const siblingRoot = join(base, "sandbox-ok");
    await mkdir(siblingRoot, { mode: 0o700 });
    await chmod(siblingRoot, 0o700);
    const okSibling = fsArtifactStore({ root: siblingRoot, forbiddenRoots: [sandboxDir] });
    assert.deepEqual(await okSibling.health(), { status: "ok" });

    // World-writable or group-writable root (sandbox-writable permissions) is refused.
    await chmod(root, 0o770);
    const badMode = fsArtifactStore({ root });
    assert.equal((await badMode.health()).status, "unavailable");
    assert.equal(errValue(await badMode.put(P1, new Uint8Array([1]))).kind, "insecure");
  });

  // Why: a parent folder swapped mid-call (TOCTOU) must be caught before returning bytes or publishing.
  test("refuses a parent folder swapped during get and during put, leaving P2 unchanged", async () => {
    const { root } = await setup();
    const realStore = fsArtifactStore({ root });
    const p1Bytes = new TextEncoder().encode("p1-bytes");
    const p2Bytes = new TextEncoder().encode("p2-bytes");
    const p1Ref = okValue(await realStore.put(P1, p1Bytes));
    const p2Ref = okValue(await realStore.put(P2, p2Bytes));
    const p1ShaDir = join(root, "projects", P1, "artifacts", "sha256");

    // Swap on get: after open() succeeds, lstat() reports a different inode for p1ShaDir.
    let openedOnce = false;
    const swapOnGetFs: ArtifactFileSystem = {
      ...nodeArtifactFileSystem,
      async open(path, flags, mode) {
        const handle = await nodeArtifactFileSystem.open(path, flags, mode);
        openedOnce = true;
        return handle;
      },
      async lstat(path) {
        const stat = await nodeArtifactFileSystem.lstat(path);
        if (openedOnce && path === p1ShaDir) {
          return {
            ...stat,
            ino: stat.ino + 99999,
            isFile: () => stat.isFile(),
            isDirectory: () => stat.isDirectory(),
            isSymbolicLink: () => stat.isSymbolicLink(),
          };
        }
        return stat;
      },
    };
    const swapGetStore = fsArtifactStore({ root, fs: swapOnGetFs });
    assert.equal(errValue(await swapGetStore.get(P1, p1Ref.digest)).kind, "insecure");
    assert.deepEqual(okValue(await realStore.get(P2, p2Ref.digest)), p2Bytes);

    // Swap on put: after private staging open() succeeds, lstat() reports a different inode for p1ShaDir before rename.
    let stagedOnce = false;
    const newBytes = new TextEncoder().encode("p1-new-swapped");
    const newDigest = sha256(newBytes);
    const swapOnPutFs: ArtifactFileSystem = {
      ...nodeArtifactFileSystem,
      async open(path, flags, mode) {
        const handle = await nodeArtifactFileSystem.open(path, flags, mode);
        if (path.includes(".tmp.")) stagedOnce = true;
        return handle;
      },
      async lstat(path) {
        const stat = await nodeArtifactFileSystem.lstat(path);
        if (stagedOnce && path === p1ShaDir) {
          return {
            ...stat,
            ino: stat.ino + 88888,
            isFile: () => stat.isFile(),
            isDirectory: () => stat.isDirectory(),
            isSymbolicLink: () => stat.isSymbolicLink(),
          };
        }
        return stat;
      },
    };
    const swapPutStore = fsArtifactStore({ root, fs: swapOnPutFs });
    assert.equal(errValue(await swapPutStore.put(P1, newBytes)).kind, "insecure");
    assert.equal(okValue(await realStore.has(P1, newDigest)), false);
    assert.deepEqual(okValue(await realStore.get(P2, p2Ref.digest)), p2Bytes);
  });
});
