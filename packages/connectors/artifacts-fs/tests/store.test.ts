import { afterEach, describe, expect, test } from "bun:test";
import {
  chmod,
  link,
  lstat,
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  realpath,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import type { ArtifactStoreError, ArtifactStoreResult } from "@acharapakha/factory-ports/artifact-store";
import { artifactStoreConformance } from "@acharapakha/factory-ports/artifact-store/conformance";
import { type ArtifactFileSystem, fsArtifactStore, nodeArtifactFileSystem } from "../src/index.ts";

const P1 = "11111111-1111-4111-8111-111111111111";
const P2 = "22222222-2222-4222-8222-222222222222";
const hexOf = (digest: string): string => digest.slice("sha256:".length);

function okValue<T>(result: ArtifactStoreResult<T>): T {
  if (!result.ok) expect.unreachable(`expected ok, got ${JSON.stringify(result.error)}`);
  return result.value;
}

function errValue<T>(result: ArtifactStoreResult<T>): ArtifactStoreError {
  if (result.ok) expect.unreachable("expected error, got ok");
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
    expect(stat.isFile()).toBe(true);
    expect(stat.mode & 0o7777).toBe(0o600);
    expect(stat.nlink).toBe(1);
    expect(new Uint8Array(await readFile(expectedPath))).toStrictEqual(bytes);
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
    expect(error.kind).toBe("digest_mismatch");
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

    expect(errValue(await store.get(P1, p2Ref.digest)).kind).toBe("insecure");
    expect(errValue(await store.has(P1, p2Ref.digest)).kind).toBe("insecure");
    expect(errValue(await store.put(P1, new TextEncoder().encode("overwrite"))).kind).toBe("insecure");
    expect(okValue(await store.get(P2, p2Ref.digest))).toStrictEqual(p2Bytes);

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

    expect(errValue(await store.get(P1, p2Ref.digest)).kind).toBe("insecure");
    expect(errValue(await store.put(P1, p2Bytes)).kind).toBe("insecure");
    expect(okValue(await store.get(P2, p2Ref.digest))).toStrictEqual(p2Bytes);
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

    expect(errValue(await store.get(P1, p2Ref.digest)).kind).toBe("insecure");
    expect(errValue(await store.has(P1, p2Ref.digest)).kind).toBe("insecure");
    expect(errValue(await store.put(P1, p2Bytes)).kind).toBe("insecure");
    // Unlink P1's hard link and verify P2's bytes are untouched.
    await rm(p1HardLink);
    expect(okValue(await store.get(P2, p2Ref.digest))).toStrictEqual(p2Bytes);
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
    expect(() => fsArtifactStore({ root: "relative/path" })).toThrow();

    // Root inside or equal to a sandbox-writable folder is refused as insecure.
    const badEqual = fsArtifactStore({ root: sandboxDir, forbiddenRoots: [sandboxDir] });
    expect((await badEqual.health()).status).toBe("unavailable");
    expect(errValue(await badEqual.put(P1, new Uint8Array([1]))).kind).toBe("insecure");

    const badInside = fsArtifactStore({ root: insideSandbox, forbiddenRoots: [sandboxDir] });
    expect(errValue(await badInside.put(P1, new Uint8Array([1]))).kind).toBe("insecure");

    // Sibling prefix `<base>/sandbox-ok` is NOT inside `<base>/sandbox`, so it works.
    const siblingRoot = join(base, "sandbox-ok");
    await mkdir(siblingRoot, { mode: 0o700 });
    await chmod(siblingRoot, 0o700);
    const okSibling = fsArtifactStore({ root: siblingRoot, forbiddenRoots: [sandboxDir] });
    expect(await okSibling.health()).toStrictEqual({ status: "ok" });

    // World-writable or group-writable root (sandbox-writable permissions) is refused.
    await chmod(root, 0o770);
    const badMode = fsArtifactStore({ root });
    expect((await badMode.health()).status).toBe("unavailable");
    expect(errValue(await badMode.put(P1, new Uint8Array([1]))).kind).toBe("insecure");
  });

  /** The real file system with some calls replaced. */
  const faulty = (root: string, fs: Partial<ArtifactFileSystem>) =>
    fsArtifactStore({ root, fs: { ...nodeArtifactFileSystem, ...fs } });
  const ioError = () => Object.assign(new Error("injected"), { code: "EIO" });

  // Why: after a power loss a name that was never synced is gone, although put had reported success.
  test("put reports a failed sync of any folder up to the root", async () => {
    const { root } = await setup();
    const bytes = new TextEncoder().encode("durable");
    const shaDir = join(root, "projects", P1, "artifacts", "sha256");
    for (let dir = shaDir; dir.startsWith(root); dir = dirname(dir)) {
      const store = faulty(root, {
        async open(path, flags, mode) {
          const handle = await nodeArtifactFileSystem.open(path, flags, mode);
          if (path !== dir) return handle;
          return {
            stat: () => handle.stat(),
            readFile: () => handle.readFile(),
            writeFile: (data) => handle.writeFile(data),
            sync: () => Promise.reject(ioError()),
            close: () => handle.close(),
          };
        },
      });
      expect(errValue(await store.put(P1, bytes)).kind, dir).toBe("io");
    }
    expect((await fsArtifactStore({ root }).put(P1, bytes)).ok).toBeTruthy();
  });

  // Why: the name of a published file is a promise about its bytes.
  test("put publishes nothing when the staged bytes differ from the digest", async () => {
    const { root } = await setup();
    const bytes = new TextEncoder().encode("expected");
    const store = faulty(root, {
      async open(path, flags, mode) {
        const handle = await nodeArtifactFileSystem.open(path, flags, mode);
        return {
          stat: () => handle.stat(),
          readFile: () => handle.readFile(),
          writeFile: (data) => handle.writeFile(data.subarray(1)),
          sync: () => handle.sync(),
          close: () => handle.close(),
        };
      },
    });
    expect(errValue(await store.put(P1, bytes)).kind).toBe("digest_mismatch");
    expect(await readdir(join(root, "projects", P1, "artifacts", "sha256"))).toStrictEqual([]);
  });

  // Why: changing rights by path follows a link, so a link in place of a new folder would open up what it points to.
  test("a link in place of a new folder is refused and its target keeps its rights", async () => {
    const { root, base } = await setup();
    const outside = join(base, "outside");
    await mkdir(outside);
    await chmod(outside, 0o755);
    const store = faulty(root, { mkdir: (path) => symlink(outside, path) });
    expect(errValue(await store.put(P1, new Uint8Array([1]))).kind).toBe("insecure");
    expect((await lstat(outside)).mode & 0o777).toBe(0o755);
  });

  // Why: when the store can't tell whether it sits in a sandbox folder, it must not serve.
  test("is unavailable when a forbidden folder can't be resolved, but not when it is absent", async () => {
    const { root, base } = await setup();
    const forbidden = join(base, "sandbox");
    expect(await fsArtifactStore({ root, forbiddenRoots: [forbidden] }).health()).toStrictEqual({ status: "ok" });
    const fs: ArtifactFileSystem = {
      ...nodeArtifactFileSystem,
      realpath: (path) => (path === forbidden ? Promise.reject(ioError()) : nodeArtifactFileSystem.realpath(path)),
    };
    const store = fsArtifactStore({ root, forbiddenRoots: [forbidden], fs });
    expect((await store.health()).status).toBe("unavailable");
  });

  // Why: whoever can write a folder above the root can replace the root.
  test("refuses a folder above the root that other users can write", async () => {
    const { root, base } = await setup();
    for (const mode of [0o770, 0o707]) {
      await chmod(base, mode);
      expect((await fsArtifactStore({ root }).health()).status, mode.toString(8)).toBe("unavailable");
    }
    await chmod(base, 0o700);
    expect(await fsArtifactStore({ root }).health()).toStrictEqual({ status: "ok" });
  });
});
