import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { linkSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type TestContext, test } from "node:test";
import { deviceLogins } from "@acharapakha/factory-connectors/client-auth-file";

function setup(t: TestContext, now = Date.now) {
  const root = mkdtempSync(join(tmpdir(), "devices-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const file = join(root, "logins");
  const store = {
    health: async () => ({ status: "ok" }),
    get: async () => ({ ok: true as const, value: { reveal: () => readFileSync(file) } }),
    async put(name: string, value: string) {
      writeFileSync(join(root, name), value, { mode: 0o600 });
      return { ok: true };
    },
  };
  return { root, file, store, logins: deviceLogins(root, () => store, now) };
}

// Start the second command while the first is committing, without relying on scheduling.
test("a competing command cannot remove the writer's lock or undo its revocation", async (t) => {
  const { root, store, logins } = setup(t);
  const token = (await logins.create("desk"))();
  const writer = deviceLogins(root, () => ({
    ...store,
    async put(name, value) {
      await assert.rejects(logins.create("desk"), { code: "locked" });
      assert.ok(statSync(join(root, ".writer")).isDirectory());
      return store.put(name, value);
    },
  }));
  await writer.revoke("desk");
  assert.deepEqual(await logins.clientAuth(token).authenticate(), { ok: false, error: "unauthenticated" });
  assert.equal((await logins.list())[0]?.revoked, true);
});

// A second name for the snapshot could retain a credential after replacement.
test("a hard link blocks authentication and updates", async (t) => {
  const { root, file, logins } = setup(t);
  const token = (await logins.create("desk"))();
  linkSync(file, join(root, "copy"));
  assert.deepEqual(await logins.clientAuth(token).authenticate(), { ok: false, error: "unavailable" });
  await assert.rejects(logins.revoke("desk"), { code: "store" });
});

// An uninitialized clock must not establish the first validity window.
test("zero time prevents first issuance", async (t) => {
  const { logins } = setup(t, () => 0);
  await assert.rejects(logins.create("desk"), { code: "clock" });
});

// Issuance survives reopening the store, while a backward step inside the window is allowed.
test("the clock must reach issuance before authentication or further creation", async (t) => {
  let now = 100;
  const { root, store, logins } = setup(t, () => now);
  const token = (await logins.create("desk"))();
  const reopened = deviceLogins(
    root,
    () => store,
    () => now,
  );
  now = 99;
  assert.deepEqual(await reopened.clientAuth(token).authenticate(), { ok: false, error: "unavailable" });
  await assert.rejects(reopened.create("phone"), { code: "clock" });
  now = 100 + 30 * 24 * 60 * 60 * 1000;
  assert.deepEqual(await reopened.clientAuth(token).authenticate(), { ok: false, error: "unauthenticated" });
  now--;
  assert.ok((await reopened.clientAuth(token).authenticate()).ok);
});

for (const state of ["missing", "damaged"]) {
  // Listing must distinguish store failure from an empty device list.
  test(`list reports a ${state} store`, async (t) => {
    const { file, logins } = setup(t);
    if (state === "damaged") writeFileSync(file, "{");
    await assert.rejects(logins.list(), { code: state === "damaged" ? "store" : "none" });
  });
}

// The operator's next step is a first login, so this is not reported as damage.
test("an empty folder has no login to list or revoke, and stays empty", async (t) => {
  const { root, logins } = setup(t);
  await assert.rejects(logins.list(), { code: "none" });
  await assert.rejects(logins.revoke("desk"), { code: "none" });
  assert.deepEqual(readdirSync(root), []);
});

// The file store throws on an unset or relative root and reports other unusable folders in its health.
test("every command names a folder the store refuses", async (t) => {
  const { root, store } = setup(t);
  const refusals = [
    () => {
      throw new TypeError("root must be an absolute path");
    },
    () => ({ ...store, health: async () => ({ status: "unavailable" }) }),
  ];
  for (const files of refusals) {
    const logins = deviceLogins(root, files);
    for (const command of [() => logins.list(), () => logins.create("desk"), () => logins.revoke("desk")])
      await assert.rejects(command(), { code: "folder" });
  }
});

// Renewal cannot transfer the device to another intermediary.
test("a different --via leaves the original delegated login intact", async (t) => {
  const { logins } = setup(t);
  const token = (await logins.create("bot", "bridge"))();
  await assert.rejects(logins.create("bot", "other"), { code: "via" });
  const result = await logins.clientAuth(token).authenticate();
  assert.ok(result.ok);
  assert.equal(result.value.actor.via, "bridge");
});

// Why: a dropped option would leave the owner believing in a login that they don't have.
test("a login for chats takes no program and no channel, new or renewed", async (t) => {
  const { file, logins } = setup(t);
  await logins.create("chats", undefined, undefined, true);
  const before = readFileSync(file, "utf8");
  await assert.rejects(logins.create("more", "bridge", undefined, true), { code: "chats" });
  await assert.rejects(logins.create("more", undefined, "web", true), { code: "chats" });
  await assert.rejects(logins.create("chats", undefined, "api"), { code: "chats" });
  assert.equal(readFileSync(file, "utf8"), before);
});

// A replacement after the size check can still be a valid checksummed snapshot.
test("the limit applies to the actual bytes returned by the store", async (t) => {
  const { root, file, store, logins } = setup(t);
  await logins.create("desk");
  const {
    devices: [sample],
  } = JSON.parse(readFileSync(file, "utf8")) as { devices: [object] };
  const digest = (text: string) => createHash("sha256").update(text).digest("hex");
  const devices = Array.from({ length: 3000 }, (_, i) => ({ ...sample, device: String(i), digest: digest(String(i)) }));
  const bytes = Buffer.from(JSON.stringify({ devices, checksum: digest(JSON.stringify(devices)) }));
  assert.ok(bytes.byteLength > 1024 * 1024);
  const replaced = deviceLogins(root, () => ({
    ...store,
    get: async () => ({ ok: true, value: { reveal: () => bytes } }),
  }));
  await assert.rejects(replaced.list(), { code: "store" });
});
