// Black-box tests of connector-secrets-file through its entry point, on real files in a
// fresh temporary directory per test. No real credential store is ever touched.

import assert from "node:assert/strict";
import { chmodSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, realpathSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, test } from "node:test";
import { fileSecretStore } from "@acharapakha/factory-connector-secrets-file";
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
  if (result.ok) assert.fail("expected a failure, got success");
  return result.error;
}

function succeeded<T>(result: SecretStoreResult<T>): T {
  if (!result.ok) assert.fail(`expected success, got ${JSON.stringify(result.error)}`);
  return result.value;
}

/** Asserts every operation on the store is refused as insecure. */
async function refusedEverywhere(store: SecretStore, name: string): Promise<void> {
  assert.equal(failure(await store.get(name)).kind, "insecure", "get");
  assert.equal(failure(await store.put(name, "x")).kind, "insecure", "put");
  assert.equal(failure(await store.list()).kind, "insecure", "list");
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
    assert.equal(lstatSync(join(dir, "provider")).mode & 0o777, 0o700);
    assert.equal(lstatSync(join(dir, "provider/claude")).mode & 0o777, 0o700);
    assert.equal(lstatSync(join(dir, "provider/claude/main")).mode & 0o777, 0o600);
    assert.deepEqual(readdirSync(join(dir, "provider/claude")), ["main"]);
  });

  // Why: a root others can enter or read exposes every secret; the store refuses it rather than use it.
  test("a root whose mode is not 0700 is refused", async () => {
    for (const mode of [0o755, 0o750, 0o711, 0o500]) {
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
    assert.deepEqual(failure(await store.get("a/b")), {
      kind: "insecure",
      path: "a/b",
      reason: "mode is 0644, not 0600",
    });
    assert.equal(failure(await store.list()).kind, "insecure");
    chmodSync(join(dir, "a/b"), 0o600);
    chmodSync(join(dir, "a"), 0o755);
    assert.equal(failure(await store.get("a/b")).kind, "insecure");
    assert.equal(failure(await store.put("a/c", "v")).kind, "insecure");
  });

  // Why: files owned by another user may have been planted or be readable by them; only the service user's are trusted.
  // Changing an owner needs the superuser, so this reaches the root's check; folders and files share the same check.
  test("storage owned by another user is refused", async () => {
    const dir = root();
    const uid = process.geteuid?.() ?? 0;
    await refusedEverywhere(fileSecretStore({ root: dir, owner: uid + 1 }), "token");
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
    assert.equal(failure(await store.get("file-link")).kind, "insecure");
    assert.equal(failure(await store.put("file-link", "x")).kind, "insecure");
    rmSync(join(dir, "file-link"));

    symlinkSync(join(dir, "real"), join(dir, "dir-link"));
    assert.equal(failure(await store.get("dir-link/value")).kind, "insecure");
    assert.equal(failure(await store.put("dir-link/other", "x")).kind, "insecure");
    assert.equal(failure(await store.list()).kind, "insecure");
    rmSync(join(dir, "dir-link"));

    const linkedRoot = `${dir}-link`;
    symlinkSync(dir, linkedRoot);
    await refusedEverywhere(fileSecretStore({ root: linkedRoot }), "real/value");
    await refusedEverywhere(fileSecretStore({ root: join(linkedRoot, "real") }), "value");
  });
});
