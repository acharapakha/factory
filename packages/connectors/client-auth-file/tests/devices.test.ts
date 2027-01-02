import { afterEach, describe, expect, it } from "bun:test";
import { createHash } from "node:crypto";
import { linkSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { deviceLogins } from "@acharapakha/factory-connectors/client-auth-file";

const testCleanups: (() => unknown)[] = [];
function registerTestCleanup(cleanup: () => unknown): void {
  testCleanups.push(cleanup);
}

function setup(now = Date.now) {
  const root = mkdtempSync(join(tmpdir(), "devices-"));
  registerTestCleanup(() => rmSync(root, { recursive: true, force: true }));
  const file = join(root, "logins");
  const store = {
    health: async () => ({ status: "ok" }),
    get: async (name: string) => ({ ok: true as const, value: { reveal: () => readFileSync(join(root, name)) } }),
    async put(name: string, value: string) {
      writeFileSync(join(root, name), value, { mode: 0o600 });
      return { ok: true };
    },
  };
  return { root, file, store, logins: deviceLogins(root, () => store, now) };
}

describe("devices", () => {
  it("issues and revokes a named takeover login in the device snapshot", async () => {
    const { root, logins } = setup();
    const grant = (name: string) => logins.create(name, undefined, undefined, false, true);
    await expect(grant("delegate")).rejects.toMatchObject({ code: "none" });
    const owner = (await logins.create("desk"))();
    await expect(grant("desk")).rejects.toMatchObject({ code: "takeover" });
    await expect(logins.revoke("desk", true)).rejects.toMatchObject({ code: "takeover" });
    const token = (await grant("delegate"))();
    expect(await logins.clientAuth(token).authenticate()).toMatchObject({
      ok: true,
      value: {
        origin: "takeover",
        actor: { kind: "client", via: "delegate", onBehalfOf: "owner" },
        verifiedOwnerChannel: false,
      },
    });
    expect(await logins.list()).toMatchObject([
      { device: "desk", revoked: false },
      { device: "delegate", revoked: false, takeover: true },
    ]);
    await expect(logins.create("delegate")).rejects.toMatchObject({ code: "takeover" });
    const renewed = (await grant("delegate"))();
    expect(await logins.clientAuth(token).authenticate()).toEqual({ ok: false, error: "unauthenticated" });
    await logins.revoke("delegate", true);
    expect(await logins.clientAuth(renewed).authenticate()).toEqual({ ok: false, error: "unauthenticated" });
    expect(await logins.clientAuth(owner).authenticate()).toMatchObject({ ok: true });
    expect(readdirSync(root)).toEqual(["logins"]);
  });

  // Start the second command while the first is committing, without relying on scheduling.
  it("a competing command cannot remove the writer's lock or undo its revocation", async () => {
    const { root, store, logins } = setup();
    const token = (await logins.create("desk"))();
    const writer = deviceLogins(root, () => ({
      ...store,
      async put(name, value) {
        await expect(logins.create("desk")).rejects.toMatchObject({ code: "locked" });
        if (!statSync(join(root, ".writer")).isDirectory()) expect.unreachable();
        return store.put(name, value);
      },
    }));
    const login = await logins.clientAuth(token).authenticate();
    if (!login.ok) expect.unreachable();
    expect(await logins.stands(login.value)).toBe(true);
    expect(await logins.stands({ ...login.value, sessionId: "earlier" })).toBe(false);
    await writer.revoke("desk");
    expect(await logins.stands(login.value)).toBe(false);
    expect(await logins.clientAuth(token).authenticate()).toStrictEqual({ ok: false, error: "unauthenticated" });
    if ((await logins.list())[0]?.revoked !== true) expect.unreachable();
  });

  // A second name for the snapshot could retain a credential after replacement.
  it("a hard link blocks authentication and updates", async () => {
    const { root, file, logins } = setup();
    const token = (await logins.create("desk"))();
    linkSync(file, join(root, "copy"));
    expect(await logins.clientAuth(token).authenticate()).toStrictEqual({ ok: false, error: "unavailable" });
    await expect(logins.revoke("desk")).rejects.toMatchObject({ code: "store" });
  });

  // An uninitialized clock must not establish the first validity window.
  it("zero time prevents first issuance", async () => {
    const { logins } = setup(() => 0);
    await expect(logins.create("desk")).rejects.toMatchObject({ code: "clock" });
  });

  // Issuance survives reopening the store, while a backward step inside the window is allowed.
  it("the clock must reach issuance before authentication or further creation", async () => {
    let now = 100;
    const { root, store, logins } = setup(() => now);
    const token = (await logins.create("desk"))();
    const reopened = deviceLogins(
      root,
      () => store,
      () => now,
    );
    now = 99;
    expect(await reopened.clientAuth(token).authenticate()).toStrictEqual({ ok: false, error: "unavailable" });
    await expect(reopened.create("phone")).rejects.toMatchObject({ code: "clock" });
    now = 100 + 30 * 24 * 60 * 60 * 1000;
    expect(await reopened.clientAuth(token).authenticate()).toStrictEqual({ ok: false, error: "unauthenticated" });
    now--;
    if (!(await reopened.clientAuth(token).authenticate()).ok) expect.unreachable();
  });

  for (const state of ["missing", "damaged"]) {
    // Listing must distinguish store failure from an empty device list.
    it(`list reports a ${state} store`, async () => {
      const { file, logins } = setup();
      if (state === "damaged") writeFileSync(file, "{");
      await expect(logins.list()).rejects.toMatchObject({ code: state === "damaged" ? "store" : "none" });
    });
  }

  // The operator's next step is a first login, so this is not reported as damage.
  it("an empty folder has no login to list or revoke, and stays empty", async () => {
    const { root, logins } = setup();
    await expect(logins.list()).rejects.toMatchObject({ code: "none" });
    await expect(logins.revoke("desk")).rejects.toMatchObject({ code: "none" });
    expect(readdirSync(root)).toStrictEqual([]);
  });

  // The file store throws on an unset or relative root and reports other unusable folders in its health.
  it("every command names a folder the store refuses", async () => {
    const { root, store } = setup();
    const refusals = [
      () => {
        throw new TypeError("root must be an absolute path");
      },
      () => ({ ...store, health: async () => ({ status: "unavailable" }) }),
    ];
    for (const files of refusals) {
      const logins = deviceLogins(root, files);
      for (const command of [() => logins.list(), () => logins.create("desk"), () => logins.revoke("desk")])
        await expect(command()).rejects.toMatchObject({ code: "folder" });
    }
  });

  // Renewal cannot transfer the device to another intermediary.
  it("a different --via leaves the original delegated login intact", async () => {
    const { logins } = setup();
    const token = (await logins.create("bot", "bridge"))();
    await expect(logins.create("bot", "other")).rejects.toMatchObject({ code: "via" });
    const result = await logins.clientAuth(token).authenticate();
    if (!result.ok) expect.unreachable();
    if (result.value.actor.via !== "bridge") expect.unreachable();
  });

  // Why: a dropped option would leave the owner believing in a login that they don't have.
  it("a login for chats takes no program and no channel, new or renewed", async () => {
    const { file, logins } = setup();
    await logins.create("chats", undefined, undefined, true);
    const before = readFileSync(file, "utf8");
    await expect(logins.create("more", "bridge", undefined, true)).rejects.toMatchObject({ code: "chats" });
    await expect(logins.create("more", undefined, "web", true)).rejects.toMatchObject({ code: "chats" });
    await expect(logins.create("chats", undefined, "api")).rejects.toMatchObject({ code: "chats" });
    expect(readFileSync(file, "utf8")).toBe(before);
  });

  // A replacement after the size check can still be a valid checksummed snapshot.
  it("the limit applies to the actual bytes returned by the store", async () => {
    const { root, file, store, logins } = setup();
    await logins.create("desk");
    const {
      devices: [sample],
    } = JSON.parse(readFileSync(file, "utf8")) as { devices: [object] };
    const digest = (text: string) => createHash("sha256").update(text).digest("hex");
    const devices = Array.from({ length: 3000 }, (_, i) => ({
      ...sample,
      device: String(i),
      digest: digest(String(i)),
    }));
    const bytes = Buffer.from(JSON.stringify({ devices, checksum: digest(JSON.stringify(devices)) }));
    if (!(bytes.byteLength > 1024 * 1024)) expect.unreachable();
    const replaced = deviceLogins(root, () => ({
      ...store,
      get: async () => ({ ok: true, value: { reveal: () => bytes } }),
    }));
    await expect(replaced.list()).rejects.toMatchObject({ code: "store" });
  });
});

afterEach(async () => {
  const errors: unknown[] = [];
  for (const cleanup of testCleanups.splice(0).reverse()) {
    try {
      await cleanup();
    } catch (error) {
      errors.push(error);
    }
  }
  if (errors.length) throw new AggregateError(errors, "Test cleanup failed");
});
