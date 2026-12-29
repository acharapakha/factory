// Black-box tests of connector-secrets-file through its entry point, on real files in a
// fresh temporary directory per test. No real credential store is ever touched.

import { afterEach, describe, expect, test } from "bun:test";
import {
  chmodSync,
  linkSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  realpathSync,
  renameSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import {
  type FileStatus,
  fileSecretStore,
  nodeFileSystem,
  type OpenFile,
  type SecretFileSystem,
} from "@acharapakha/factory-connectors/secrets-file";
import type { SecretStore, SecretStoreError, SecretStoreResult } from "@acharapakha/factory-ports/secret-store";
import { secretStoreConformance } from "@acharapakha/factory-ports/secret-store/conformance";

/** A fresh store root (0700, canonical path) inside its own temporary directory. */
function makeRoot(): { readonly base: string; readonly root: string } {
  // realpath: the temporary directory may sit behind a link (macOS /var), which the store refuses.
  const base = realpathSync(mkdtempSync(join(tmpdir(), "secrets-file-")));
  const root = join(base, "store");
  mkdirSync(root, { mode: 0o700 });
  chmodSync(root, 0o700);
  return { base, root };
}

secretStoreConformance("connector-secrets-file", async () => {
  const { base, root } = makeRoot();
  return { store: fileSecretStore({ root }), dispose: async () => rmSync(base, { recursive: true, force: true }) };
});

function failure<T>(result: SecretStoreResult<T>): SecretStoreError {
  if (result.ok) expect.unreachable("expected a failure, got success");
  return result.error;
}

function succeeded<T>(result: SecretStoreResult<T>): T {
  if (!result.ok) expect.unreachable(`expected success, got ${JSON.stringify(result.error)}`);
  return result.value;
}

/** Node's file system with some calls replaced. */
const seam = (overrides: Partial<SecretFileSystem>): SecretFileSystem => ({ ...nodeFileSystem, ...overrides });

/** An open file whose calls go to `file`, so single calls can be replaced. */
const delegate = (file: OpenFile): OpenFile => ({
  stat: () => file.stat(),
  readFile: () => file.readFile(),
  writeFile: (data) => file.writeFile(data),
  chmod: (mode) => file.chmod(mode),
  sync: () => file.sync(),
  close: () => file.close(),
});

/** `stats` as if another user owned it. */
const withUid = (stats: FileStatus, uid: number): FileStatus => ({
  dev: stats.dev,
  ino: stats.ino,
  mode: stats.mode,
  uid,
  isFile: () => stats.isFile(),
  isDirectory: () => stats.isDirectory(),
  isSymbolicLink: () => stats.isSymbolicLink(),
});

/** Asserts every operation on the store is refused as insecure. */
async function refusedEverywhere(store: SecretStore, name: string): Promise<void> {
  expect(failure(await store.get(name)).kind, "get").toBe("insecure");
  expect(failure(await store.put(name, "x")).kind, "put").toBe("insecure");
  expect(failure(await store.list()).kind, "list").toBe("insecure");
}

describe("connector-secrets-file", () => {
  const bases: string[] = [];
  const root = (): string => {
    const made = makeRoot();
    bases.push(made.base);
    return made.root;
  };
  afterEach(() => {
    for (const base of bases.splice(0)) rmSync(base, { recursive: true, force: true });
  });

  // Why: other local users must never be able to read a secret, whatever the process umask.
  test("put writes files 0600 and folders 0700, and leaves no temporary file", async () => {
    const dir = root();
    const store = fileSecretStore({ root: dir });
    // A umask that strips owner bits: modes must be exact anyway.
    const umask = process.umask(0o277);
    try {
      // Concurrent, and the folders do not exist yet: every call must still succeed.
      for (const result of await Promise.all([1, 2, 3].map((n) => store.put("provider/claude/main", `value-${n}`))))
        succeeded(result);
    } finally {
      process.umask(umask);
    }
    if ((lstatSync(join(dir, "provider")).mode & 0o777) !== 0o700) expect.unreachable();
    if ((lstatSync(join(dir, "provider/claude")).mode & 0o777) !== 0o700) expect.unreachable();
    if ((lstatSync(join(dir, "provider/claude/main")).mode & 0o777) !== 0o600) expect.unreachable();
    expect(readdirSync(join(dir, "provider/claude"))).toStrictEqual(["main"]);
  });

  // Why: two processes (each its own store) may create the same new folder at once; both puts must succeed.
  test("stores on one root create the same folders concurrently", async () => {
    const dir = root();
    const stores = Array.from({ length: 4 }, () => fileSecretStore({ root: dir }));
    const results = await Promise.all(stores.map((store, n) => store.put("x/y/z", `value-${n}`)));
    for (const result of results) succeeded(result);
  });

  // Why: a root others can enter or read exposes every secret; the store refuses it rather than use it.
  test("a root whose mode is not 0700 is refused", async () => {
    for (const mode of [0o755, 0o750, 0o711, 0o500, 0o1700]) {
      const dir = root();
      chmodSync(dir, mode);
      await refusedEverywhere(fileSecretStore({ root: dir }), "token");
      chmodSync(dir, 0o700);
    }
  });

  // Why: a secret file or folder that became readable by others must not be served or written through.
  test("a file not 0600 or a folder not 0700 below the root is refused", async () => {
    const dir = root();
    const store = fileSecretStore({ root: dir });
    succeeded(await store.put("a/b", "v"));
    chmodSync(join(dir, "a/b"), 0o644);
    expect(failure(await store.get("a/b"))).toStrictEqual({
      kind: "insecure",
      path: "a/b",
      reason: "mode is 0644, not 0600",
    });
    if (failure(await store.list()).kind !== "insecure") expect.unreachable();
    chmodSync(join(dir, "a/b"), 0o600);
    chmodSync(join(dir, "a"), 0o755);
    if (failure(await store.get("a/b")).kind !== "insecure") expect.unreachable();
    if (failure(await store.put("a/c", "v")).kind !== "insecure") expect.unreachable();
  });

  // Why: files owned by another user may have been planted or be readable by them; only the service user's are trusted.
  // Changing an owner needs the superuser, so the file system reports another owner through the test seam.
  test("storage owned by another user is refused", async () => {
    const dir = root();
    succeeded(await fileSecretStore({ root: dir }).put("a/b", "v"));
    const other = (process.geteuid?.() ?? 0) + 1;
    const ownedBy = (target: string) =>
      seam({
        lstat: async (path) => {
          const stats = await nodeFileSystem.lstat(path);
          return path === target ? withUid(stats, other) : stats;
        },
      });
    await refusedEverywhere(fileSecretStore({ root: dir, fs: ownedBy(dir) }), "a/b");
    if (failure(await fileSecretStore({ root: dir, fs: ownedBy(join(dir, "a")) }).get("a/b")).kind !== "insecure")
      expect.unreachable();
    const fileOwned = seam({
      open: async (path, flags, mode) => {
        const file = await nodeFileSystem.open(path, flags, mode);
        return path === join(dir, "a/b")
          ? { ...delegate(file), stat: async () => withUid(await file.stat(), other) }
          : file;
      },
    });
    if (failure(await fileSecretStore({ root: dir, fs: fileOwned }).get("a/b")).kind !== "insecure")
      expect.unreachable();
  });

  // Why: health is the factory's pre-run check; a store it would refuse to use must not report healthy.
  test("health reports an insecure root as unavailable, naming no value", async () => {
    const dir = root();
    chmodSync(dir, 0o755);
    expect(await fileSecretStore({ root: dir }).health()).toStrictEqual({
      status: "unavailable",
      reason: "insecure: . mode is 0755, not 0700",
    });
    chmodSync(dir, 0o700);
  });

  // Why: the mode passed at creation is what protects a file or folder before its chmod; without it others could open it.
  test("files and folders are created private, before their mode is set again", async () => {
    const dir = root();
    const created: Record<string, number> = {};
    const fs = seam({
      mkdir: async (path, mode) => {
        await nodeFileSystem.mkdir(path, mode);
        created[path.slice(dir.length + 1)] = lstatSync(path).mode & 0o7777;
      },
      open: async (path, flags, mode) => {
        const file = await nodeFileSystem.open(path, flags, mode);
        if (basename(path).startsWith(".tmp-")) created.temporary = lstatSync(path).mode & 0o7777;
        return file;
      },
    });
    const umask = process.umask(0o022);
    try {
      succeeded(await fileSecretStore({ root: dir, fs }).put("a/b", "v"));
    } finally {
      process.umask(umask);
    }
    expect(created).toStrictEqual({ a: 0o700, temporary: 0o600 });
  });

  // Why: a put acknowledged before its data, its rename or a new folder reach the disk can be lost in a crash.
  test("put syncs the data, then renames, then syncs every folder on the path", async () => {
    const dir = root();
    const events: string[] = [];
    let failSync: string | null = null;
    const relative = (path: string): string =>
      path === dir ? "." : path.slice(dir.length + 1).replace(/\.tmp-[0-9a-f]+$/, ".tmp");
    const fs = seam({
      mkdir: async (path, mode) => {
        events.push(`mkdir ${relative(path)}`);
        await nodeFileSystem.mkdir(path, mode);
      },
      rename: async (from, to) => {
        events.push(`rename ${relative(from)} ${relative(to)}`);
        await nodeFileSystem.rename(from, to);
      },
      open: async (path, flags, mode) => {
        const file = await nodeFileSystem.open(path, flags, mode);
        return {
          ...delegate(file),
          writeFile: async (data) => {
            events.push(`write ${relative(path)}`);
            await file.writeFile(data);
          },
          sync: async () => {
            events.push(`sync ${relative(path)}`);
            if (failSync === relative(path)) throw Object.assign(new Error("injected"), { code: "EIO" });
            await file.sync();
          },
        };
      },
    });
    succeeded(await fileSecretStore({ root: dir, fs }).put("a/b/c", "v"));
    expect(events).toStrictEqual([
      "mkdir a",
      "mkdir a/b",
      "write a/b/.tmp",
      "sync a/b/.tmp",
      "rename a/b/.tmp a/b/c",
      "sync a/b",
      "sync a",
      "sync .",
    ]);

    // Why: a folder whose sync failed must be synced again by the next put that relies on it, not trusted as durable.
    events.length = 0;
    failSync = ".";
    expect(await fileSecretStore({ root: dir, fs }).put("x/y", "v")).toStrictEqual({
      ok: false,
      error: { kind: "io", name: "x/y", message: "EIO" },
    });
    failSync = null;
    events.length = 0;
    succeeded(await fileSecretStore({ root: dir, fs }).put("x/z", "v"));
    expect(events).toStrictEqual(["write x/.tmp", "sync x/.tmp", "rename x/.tmp x/z", "sync x", "sync ."]);
  });

  // Why: a failed put must not leave a copy of the value behind, and must never remove a file it did not create.
  test("a failed put removes its own temporary file and nothing else", async () => {
    const dir = root();
    const unlinked: string[] = [];
    const failing = (fault: "write" | "rename" | "create") =>
      seam({
        unlink: async (path) => {
          unlinked.push(fault);
          await nodeFileSystem.unlink(path);
        },
        rename: async (from, to) => {
          if (fault === "rename") throw Object.assign(new Error("injected"), { code: "EXDEV" });
          await nodeFileSystem.rename(from, to);
        },
        open: async (path, flags, mode) => {
          if (fault === "create" && basename(path).startsWith(".tmp-"))
            throw Object.assign(new Error("injected"), { code: "EEXIST" });
          const file = await nodeFileSystem.open(path, flags, mode);
          return fault === "write"
            ? {
                ...delegate(file),
                writeFile: async () => {
                  throw Object.assign(new Error("injected"), { code: "ENOSPC" });
                },
              }
            : file;
        },
      });
    succeeded(await fileSecretStore({ root: dir }).put("a/b", "old"));
    for (const [fault, code] of [
      ["write", "ENOSPC"],
      ["rename", "EXDEV"],
      ["create", "EEXIST"],
    ] as const) {
      expect(await fileSecretStore({ root: dir, fs: failing(fault) }).put("a/b", "new")).toStrictEqual({
        ok: false,
        error: { kind: "io", name: "a/b", message: code },
      });
      expect(readdirSync(join(dir, "a")), fault).toStrictEqual(["b"]);
    }
    expect(unlinked).toStrictEqual(["write", "rename"]);
    expect(succeeded(await fileSecretStore({ root: dir }).get("a/b")).revealText()).toBe("old");
  });

  // Why: a folder or file swapped after its check (by a process that can write the root) must not redirect a read or a write.
  test("a folder or file replaced between its check and its use is refused", async () => {
    const dir = root();
    succeeded(await fileSecretStore({ root: dir }).put("a/b", "real"));
    const replaced = { kind: "insecure", reason: "was replaced while in use" };
    /** Runs `swap` right after the store opens the file `when` picks. */
    const swapOnOpen = (when: (path: string) => boolean, swap: (path: string) => void) =>
      seam({
        open: async (path, flags, mode) => {
          const file = await nodeFileSystem.open(path, flags, mode);
          if (when(path)) swap(path);
          return file;
        },
      });
    // A new folder `a` holding hard links to the same files, so only the folder check can tell.
    const swapFolder = (opened: string): void => {
      renameSync(join(dir, "a"), join(dir, "a-old"));
      mkdirSync(join(dir, "a"), { mode: 0o700 });
      chmodSync(join(dir, "a"), 0o700);
      for (const entry of new Set(["b", basename(opened)])) linkSync(join(dir, "a-old", entry), join(dir, "a", entry));
    };
    const restore = (): void => {
      rmSync(join(dir, "a"), { recursive: true });
      renameSync(join(dir, "a-old"), join(dir, "a"));
    };
    const isTarget = (path: string): boolean => path === join(dir, "a/b");
    const isTemporary = (path: string): boolean => basename(path).startsWith(".tmp-");

    const get = await fileSecretStore({ root: dir, fs: swapOnOpen(isTarget, swapFolder) }).get("a/b");
    expect<unknown>(failure(get)).toStrictEqual({ ...replaced, path: "a" });
    restore();
    const put = await fileSecretStore({ root: dir, fs: swapOnOpen(isTemporary, swapFolder) }).put("a/b", "new");
    expect<unknown>(failure(put)).toStrictEqual({ ...replaced, path: "a" });
    restore();
    // The folder stays; the temporary file at the path is another one.
    const swapTemporary = (opened: string): void => {
      renameSync(opened, `${opened}-moved`);
      writeFileSync(opened, "planted", { mode: 0o600 });
    };
    const putFile = await fileSecretStore({ root: dir, fs: swapOnOpen(isTemporary, swapTemporary) }).put("a/b", "new");
    expect<unknown>(failure(putFile)).toStrictEqual({ ...replaced, path: "a/b" });
    for (const entry of readdirSync(join(dir, "a"))) if (entry !== "b") rmSync(join(dir, "a", entry));
    // The folder stays; the file at the path is another one, on every attempt.
    let swaps = 0;
    const swapFile = (): void => {
      swaps += 1;
      renameSync(join(dir, "a/b"), join(dir, `a/b-${swaps}`));
      writeFileSync(join(dir, "a/b"), "planted", { mode: 0o600 });
    };
    const getFile = await fileSecretStore({ root: dir, fs: swapOnOpen(isTarget, swapFile) }).get("a/b");
    expect<unknown>(failure(getFile)).toStrictEqual({ ...replaced, path: "a/b" });
    expect(swaps, "a get retries a file replaced under it, up to three times").toBe(3);
    renameSync(join(dir, "a/b-1"), join(dir, "a/b"));
    expect(succeeded(await fileSecretStore({ root: dir }).get("a/b")).revealText()).toBe("real");
  });

  // Why: whoever can write a folder above the root can swap the root for a link between checks; only a sticky folder is safe.
  test("a root below a folder others can write is refused, unless that folder is sticky", async () => {
    const dir = root();
    const parent = join(dir, "..");
    chmodSync(parent, 0o777);
    await refusedEverywhere(fileSecretStore({ root: dir }), "token");
    chmodSync(parent, 0o1777);
    succeeded(await fileSecretStore({ root: dir }).put("token", "v"));
    chmodSync(parent, 0o700);
  });

  // Why: a link lets whoever controls its target redirect reads and writes; links are refused anywhere on the path.
  test("a link anywhere on the path is refused", async () => {
    const dir = root();
    const store = fileSecretStore({ root: dir });
    succeeded(await store.put("real/value", "v"));

    symlinkSync(join(dir, "real/value"), join(dir, "file-link"));
    if (failure(await store.get("file-link")).kind !== "insecure") expect.unreachable();
    if (failure(await store.put("file-link", "x")).kind !== "insecure") expect.unreachable();
    rmSync(join(dir, "file-link"));

    symlinkSync(join(dir, "real"), join(dir, "dir-link"));
    if (failure(await store.get("dir-link/value")).kind !== "insecure") expect.unreachable();
    if (failure(await store.put("dir-link/other", "x")).kind !== "insecure") expect.unreachable();
    if (failure(await store.list()).kind !== "insecure") expect.unreachable();
    rmSync(join(dir, "dir-link"));

    const linkedRoot = `${dir}-link`;
    symlinkSync(dir, linkedRoot);
    await refusedEverywhere(fileSecretStore({ root: linkedRoot }), "real/value");
    await refusedEverywhere(fileSecretStore({ root: join(linkedRoot, "real") }), "value");
  });
});
