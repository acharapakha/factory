import { afterEach, describe, expect, it } from "bun:test";
import { createHash } from "node:crypto";
import {
  chmodSync,
  mkdirSync,
  readFileSync,
  rmdirSync,
  statSync,
  symlinkSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { deviceLogins } from "@acharapakha/factory-connectors/client-auth-file";
import { fileSecretStore } from "@acharapakha/factory-connectors/secrets-file";
import { closeFixtures, privateRoot } from "./fixtures/folder.ts";
import { service } from "./fixtures/http.ts";
import { runMain } from "./fixtures/main.ts";

const ENDED =
  "FACTORY_TOKEN holds no valid login. If you are the owner, run: unset FACTORY_TOKEN. Then make a new login with: login create <device>";

function setup(root = privateRoot()) {
  const env = { FACTORY_LOGIN_ROOT: root };
  const as = (token: string | undefined, ...args: string[]) => runMain({ ...env, FACTORY_TOKEN: token }, args);
  const command = (...args: string[]) => as("", "login", ...args);
  async function run(...args: string[]) {
    const result = await command(...args);
    expect(result.status, result.stderr).toBe(0);
    expect(result.stderr).toBe("");
    return result.stdout;
  }
  async function create(...args: string[]) {
    const output = await run("create", ...args);
    expect(output).toMatch(/^[A-Za-z0-9_-]{43}\n$/);
    return output.trim();
  }
  return { root, env, as, file: join(root, "logins"), command, run, create };
}
function serve(env: { FACTORY_LOGIN_ROOT: string }) {
  const send = service({ clientAuth: deviceLogins(env.FACTORY_LOGIN_ROOT, fileSecretStore).clientAuth }, []);
  return async (token: string) => {
    const response = await send("/v2/unknown", { headers: { authorization: `Bearer ${token}` } });
    const body = await response.text();
    if (body.includes(token)) expect.unreachable();
    return (JSON.parse(body) as { code: string }).code;
  };
}

describe("logins", () => {
  afterEach(() => closeFixtures());
  it("only an owner login can grant or revoke takeover access", async () => {
    const { env, as, create } = setup();
    const owner = await create("desk");
    const grant = (token?: string) => as(token, "login", "create", "delegate", "--takeover");
    expect((await grant()).status).toBe(1);
    const issued = await grant(owner);
    expect(issued.status, issued.stderr).toBe(0);
    const token = issued.stdout.trim();
    const check = serve(env);
    expect(await check(token)).toBe("unsupported_version");
    expect((await as(owner, "login", "list", "--takeover")).status).toBe(1);
    expect((await grant(token)).status).toBe(1);
    const revoke = (login: string) => as(login, "login", "revoke", "delegate", "--takeover");
    expect((await revoke(token)).status).toBe(1);
    expect((await revoke(owner)).status).toBe(0);
    expect(await check(token)).toBe("unauthenticated");
    expect(await check(owner)).toBe("unsupported_version");
  });

  it("MCP grants require the owner and retain distinct rights on renewal", async () => {
    const { env, as, create } = setup();
    const owner = await create("desk");
    const issue = (name: string, flag: string, token: string) => as(token, "login", "create", name, flag);
    const issued = await issue("reader", "--mcp", owner);
    expect(issued.status).toBe(0);
    const reader = issued.stdout.trim();
    const manager = await issue("delegate", "--mcp-takeover", owner);
    expect(manager.status).toBe(0);
    expect((await issue("reader", "--mcp-takeover", owner)).status).toBe(1);
    expect((await issue("delegate", "--mcp", owner)).status).toBe(1);
    expect((await issue("delegate", "--mcp-takeover", reader)).status).toBe(1);
    const logins = deviceLogins(env.FACTORY_LOGIN_ROOT, fileSecretStore);
    expect(await logins.clientAuth(reader).authenticate()).toMatchObject({
      ok: true,
      value: { origin: "mcp-read", actor: { via: "reader" } },
    });
    expect(await logins.clientAuth(manager.stdout.trim()).authenticate()).toMatchObject({
      ok: true,
      value: { origin: "mcp-takeover", actor: { via: "delegate" } },
    });
    expect((await as(owner, "login", "revoke", "reader", "--mcp")).status).toBe(0);
    expect(await logins.clientAuth(reader).authenticate()).toMatchObject({ ok: false });
  });

  // The real shell has no protected handlers. Only authenticated callers reach version negotiation.
  it("operator rotation and revocation take effect on the next request, per device", async () => {
    const { env, create, run, file } = setup();
    const check = serve(env);
    expect(await check("synthetic")).toBe("login_unavailable");
    const phone = await create("phone", "--channel", "ios");
    const desk = await create("desk", "--channel", "api");
    const persisted = readFileSync(file, "utf8");
    if ((statSync(file).mode & 0o7777) !== 0o600) expect.unreachable();
    for (const token of [phone, desk]) {
      if (persisted.includes(token)) expect.unreachable();
      if (!persisted.includes(createHash("sha256").update(token).digest("hex"))) expect.unreachable();
      expect(await check(token)).toBe("unsupported_version");
    }
    expect(await check("synthetic")).toBe("unauthenticated");
    const renewed = await create("phone", "--channel", "ios");
    if (!(renewed !== phone)) expect.unreachable();
    expect(await check(phone)).toBe("unauthenticated");
    expect(await check(renewed)).toBe("unsupported_version");
    if (await run("revoke", "phone")) expect.unreachable();
    expect(await check(renewed)).toBe("unauthenticated");
    expect(await check(desk)).toBe("unsupported_version");
    const list = await run("list");
    if ([phone, desk, renewed].some((token) => list.includes(token))) expect.unreachable();
    const devices = JSON.parse(list) as { device: string; channel: string; expiresAt: number; revoked: boolean }[];
    expect(
      devices.map(({ device, channel, expiresAt, revoked }) => {
        if (!(expiresAt > Date.now())) expect.unreachable();
        return { device, channel, revoked };
      }),
    ).toStrictEqual([
      { device: "phone", channel: "ios", revoked: true },
      { device: "desk", channel: "api", revoked: false },
    ]);
    const restarted = serve(env);
    expect(await restarted(renewed)).toBe("unauthenticated");
    expect(await restarted(desk)).toBe("unsupported_version");
  });

  // The CLI and verifier must agree on identity and expiry across renewals.
  it("one owner survives renewal, delegated clients never gain owner authorship", async () => {
    const { root, create } = setup();
    let now: number | undefined;
    const logins = deviceLogins(root, fileSecretStore, () => now ?? Date.now());
    async function identity(token: string) {
      const result = await logins.clientAuth(token).authenticate();
      if (!result.ok) expect.unreachable();
      return result.value;
    }
    const first = await identity(await create("desk", "--channel", "macos"));
    const other = await identity(await create("phone", "--channel", "ios"));
    const renewed = await identity(await create("desk"));
    if (!first.verifiedOwnerChannel) expect.unreachable();
    if (first.channel !== "macos") expect.unreachable();
    if (other.channel !== "ios") expect.unreachable();
    if ((await identity(await create("terminal"))).channel !== "api") expect.unreachable();
    if ((await identity(await create("terminal", "--channel", "api"))).channel !== "api") expect.unreachable();
    if ((await identity(await create("board", "--channel", "web"))).channel !== "web") expect.unreachable();
    expect(first.actor).toStrictEqual(other.actor);
    expect(first.principalScopeId).toBe(other.principalScopeId);
    expect(first.accountId).toBe(other.accountId);
    expect(first.clientId).not.toBe(other.clientId);
    expect(first.sessionId).not.toBe(renewed.sessionId);
    expect<unknown>({ ...first, sessionId: renewed.sessionId }).toStrictEqual(renewed);
    const delegated = await identity(await create("bot", "--via", "bridge"));
    if (delegated.verifiedOwnerChannel !== false) expect.unreachable();
    if (delegated.channel !== undefined) expect.unreachable();
    expect(delegated.actor.onBehalfOf).toBe(first.actor.actorId);
    if (delegated.actor.via !== "bridge") expect.unreachable();
    const token = await create("bot");
    const next = await identity(token);
    expect<unknown>({ ...delegated, sessionId: next.sessionId }).toStrictEqual(next);
    const device = (await logins.list()).find((item) => item.device === "bot");
    if (!device) expect.unreachable();
    now = device.expiresAt;
    expect(await logins.clientAuth(token).authenticate()).toStrictEqual({ ok: false, error: "unauthenticated" });
  });

  // Why: this login goes to every chat. It must never be mistaken for the owner's, turn into another kind, or make a login.
  it("the owner makes, renews and withdraws a login for chats, and a chat can't", async () => {
    const { root, as, file, create, command, run } = setup();
    const desk = await create("desk");
    const made = async (token: string, ...args: string[]) => {
      const { status, stdout, stderr } = await as(token, "login", "create", ...args);
      expect(status, stderr).toBe(0);
      return stdout.trim();
    };
    let now: number | undefined;
    const logins = deviceLogins(root, fileSecretStore, () => now ?? Date.now());
    const identity = async (token: string) => {
      const result = await logins.clientAuth(token).authenticate();
      return result.ok ? result.value : result.error;
    };
    const owner = await identity(desk);
    if (!(typeof owner !== "string")) expect.unreachable();

    const chat = await made(desk, "chats", "--chats");
    const first = await identity(chat);
    if (!(typeof first !== "string")) expect.unreachable();
    expect(first).toStrictEqual({
      kind: "client",
      accountId: "owner",
      clientId: first.clientId,
      sessionId: first.sessionId,
      principalScopeId: first.clientId,
      origin: "chat",
      verifiedOwnerChannel: false,
      actor: {
        instanceId: owner.actor.instanceId,
        kind: "client",
        actorId: first.clientId,
        onBehalfOf: owner.actor.actorId,
        via: "chats",
      },
    });
    expect(await run("list")).toMatch(/"device":"chats",[^}]*"via":"chats","chats":true/);

    await create("bot", "--via", "chats");
    let before = readFileSync(file, "utf8");
    const refuse = async (message: string, token: string | undefined, ...args: string[]) => {
      const { status, stdout, stderr } = await as(token, ...args);
      expect([status, stdout, stderr]).toStrictEqual([1, "", `${message}\n`]);
      if (!(readFileSync(file, "utf8") === before)) expect.unreachable();
    };
    const ownerOnly = "Only the owner can do this. Set FACTORY_TOKEN to the owner's own login.";
    for (const token of [undefined, chat]) await refuse(ownerOnly, token, "login", "create", "more", "--chats");
    await refuse(ownerOnly, chat, "login", "create", "terminal");
    await refuse(ownerOnly, chat, "login", "create", "chats");
    await refuse(ownerOnly, chat, "login", "revoke", "desk");
    await refuse(ownerOnly, chat, "stepup", "enroll");
    await refuse("Only the owner's own login can run this command, not a delegated one.", chat, "project", "inventory");
    const fixed = "Cannot change --chats on renewal.";
    await refuse(fixed, desk, "login", "create", "desk", "--chats");
    await refuse(fixed, desk, "login", "create", "bot", "--chats");
    await refuse(fixed, desk, "login", "create", "chats", "--via", "chats");
    if ((await command("create", "x", "--chats", "extra")).stderr !== "Invalid login command.\n") expect.unreachable();

    // Renewal keeps what it is. The old credential ends, and so does a withdrawn or expired one.
    const second = await made(desk, "chats");
    expect(await identity(chat)).toBe("unauthenticated");
    const renewed = await identity(second);
    if (!(typeof renewed !== "string")) expect.unreachable();
    expect({ ...renewed, sessionId: first.sessionId }).toStrictEqual(first);
    now = Date.now() + 30 * 24 * 60 * 60 * 1000 + 60_000;
    expect(await identity(second)).toBe("unauthenticated");
    now = undefined;
    if ((await as(desk, "login", "revoke", "chats")).status !== 0) expect.unreachable();
    expect(await identity(second)).toBe("unauthenticated");
    if (typeof (await identity(desk)) !== "object") expect.unreachable();

    // A token that has ended opens no more than it did before, and neither does one that never was a login.
    before = readFileSync(file, "utf8");
    for (const token of [second, "synthetic"])
      for (const args of [
        ["login", "create", "chats"],
        ["login", "create", "more"],
        ["login", "create", "more", "--chats"],
        ["login", "revoke", "desk"],
        ["stepup", "enroll"],
      ])
        await refuse(ENDED, token, ...args);
  });

  // Why: the owner's shell still holds the old token when it runs out, or when the folder is new. They need a way on.
  it("the owner whose token has ended is told to unset it, and then makes a new login", async () => {
    const { root, as, file, create } = setup();
    const enter = (token: string) => as(token, "login", "create", "desk");
    expect((await enter("synthetic")).stderr).toBe(`${ENDED}\n`);
    const past = () => Date.now() - 31 * 24 * 60 * 60 * 1000;
    const expired = (await deviceLogins(root, fileSecretStore, past).create("desk"))();
    expect((await enter(expired)).stderr).toBe(`${ENDED}\n`);
    if ((await enter("")).status !== 0) expect.unreachable();
    if ((await enter(await create("desk"))).status !== 0) expect.unreachable();
    writeFileSync(file, "{");
    if ((await enter(expired)).stderr !== "Login store is damaged or missing.\n") expect.unreachable();
  });

  // The same unsafe snapshot must fail closed in the running API and local commands.
  it("damage, missing files, loose permissions and links never authenticate or erase the store", async () => {
    const { env, root, file, create, command } = setup();
    const token = await create("desk");
    const check = serve(env);
    const original = readFileSync(file, "utf8");
    chmodSync(root, 0o755);
    expect(await check(token)).toBe("login_unavailable");
    chmodSync(root, 0o700);
    chmodSync(file, 0o644);
    expect(await check(token)).toBe("login_unavailable");
    chmodSync(file, 0o600);
    for (const damage of ["{", "[]", original.replace("desk", "disk"), `\uFEFF${original}`]) {
      writeFileSync(file, damage);
      expect(await check(token)).toBe("login_unavailable");
      expect(await check("synthetic")).toBe("login_unavailable");
      const result = await command("create", "phone");
      if (result.status !== 1) expect.unreachable();
      if (result.stdout) expect.unreachable();
      if (result.stderr !== "Login store is damaged or missing.\n") expect.unreachable();
      if (!(readFileSync(file, "utf8") === damage)) expect.unreachable();
    }
    unlinkSync(file);
    expect(await check(token)).toBe("login_unavailable");
    const copy = join(root, "copy");
    writeFileSync(copy, original, { mode: 0o600 });
    symlinkSync(copy, file);
    expect(await check(token)).toBe("login_unavailable");
  });

  // Operator diagnostics must not echo command arguments or file contents.
  it("invalid commands explain the failure without changing the store", async () => {
    const { create, command, file } = setup();
    await create("desk");
    await create("phone", "--channel", "ios");
    await create("bot", "--via", "bridge");
    const original = readFileSync(file, "utf8");
    for (const [message, ...args] of [
      ["Invalid login name.", "create", "../escape"],
      ["Invalid login name.", "create", "a\nb"],
      ["Invalid login name.", "revoke", "../escape"],
      ["Unknown device.", "revoke", "unknown"],
      ["Invalid login command.", "list", "extra"],
      ["Invalid login command.", "revoke"],
      ["Cannot change --via on renewal.", "create", "desk", "--via", "relay"],
      ["Cannot change --channel on renewal.", "create", "desk", "--channel", "macos"],
      ["Cannot change --channel on renewal.", "create", "phone", "--channel", "api"],
      ["Cannot change --channel on renewal.", "create", "bot", "--channel", "ios"],
      ["Invalid login channel.", "create", "phone", "--channel", "cli"],
      ["Invalid login command.", "create", "phone", "--channel", "ios", "--via", "relay"],
    ]) {
      const result = await command(...args);
      if (result.status !== 1) expect.unreachable();
      if (result.stdout) expect.unreachable();
      expect(result.stderr).toBe(`${message}\n`);
    }
    if (!(readFileSync(file, "utf8") === original)) expect.unreachable();
  });

  // Each of these needs another step from the operator, so each has its own line.
  it("a wrong login folder and an empty one are named", async () => {
    const { env, root, create } = setup();
    const says = async (folder: Record<string, string>, message: string, ...args: string[]) => {
      const result = await setup(folder.FACTORY_LOGIN_ROOT ?? "").command(...args);
      if (result.status !== 1) expect.unreachable();
      if (result.stdout !== "") expect.unreachable();
      expect(result.stderr).toBe(`${message}\n`);
    };
    const unusable = "FACTORY_LOGIN_ROOT must be an absolute folder of this user with mode 0700, without links.";
    const none = "No login exists yet. Create one with: login create <device>";
    const commands = [["list"], ["create", "desk"], ["revoke", "desk"]];
    await says(env, none, "list");
    await says(env, none, "revoke", "desk");
    await create("desk");
    const link = join(root, "link");
    symlinkSync(root, link);
    for (const args of commands) await says({}, unusable, ...args);
    for (const path of ["relative", join(root, "missing"), link])
      await says({ FACTORY_LOGIN_ROOT: path }, unusable, "list");
    chmodSync(root, 0o755);
    for (const args of commands) await says(env, unusable, ...args);
  });

  // A crashed command must leave the operator a safe way to cut off the device.
  it("following the lock diagnostic restores revocation", async () => {
    const { root, create, command, env, run } = setup();
    const token = await create("desk");
    const check = serve(env);
    const lock = join(root, ".writer");
    mkdirSync(lock);
    const blocked = await command("revoke", "desk");
    if (blocked.status !== 1) expect.unreachable();
    if (blocked.stdout) expect.unreachable();
    if (
      blocked.stderr !==
      "Login store locked by another command. Remove the .writer folder in FACTORY_LOGIN_ROOT only if no login command is running.\n"
    )
      expect.unreachable();
    expect(await check(token)).toBe("unsupported_version");
    rmdirSync(lock);
    if (await run("revoke", "desk")) expect.unreachable();
    expect(await check(token)).toBe("unauthenticated");
  });
});
