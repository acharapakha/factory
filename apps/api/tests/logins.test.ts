import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { once } from "node:events";
import {
  chmodSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmdirSync,
  rmSync,
  statSync,
  symlinkSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { type TestContext, test } from "node:test";
import { deviceLogins } from "@acharapakha/factory-connectors/client-auth-file";
import { fileSecretStore } from "@acharapakha/factory-connectors/secrets-file";
import { PROGRAM_LIMIT_MS } from "./fixtures/programs.ts";
import "@acharapakha/factory-testkit/leftovers";

const cwd = new URL("../", import.meta.url);
const ENDED =
  "FACTORY_TOKEN holds no valid login. If you are the owner, run: unset FACTORY_TOKEN. Then make a new login with: login create <device>";

function setup(t: TestContext) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "logins-")));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const env = { FACTORY_LOGIN_ROOT: root, FACTORY_API_PORT: "0" };
  function command(...args: string[]) {
    return spawnSync(process.execPath, ["src/main.ts", "login", ...args], {
      cwd,
      env,
      encoding: "utf8",
      timeout: PROGRAM_LIMIT_MS,
    });
  }
  function run(...args: string[]) {
    const { status, stdout, stderr } = command(...args);
    assert.equal(status, 0);
    assert.ok(!stderr);
    return stdout;
  }
  function create(device: string, ...args: string[]) {
    const output = run("create", device, ...args);
    assert.ok(/^[A-Za-z0-9_-]{43}\n$/.test(output));
    return output.trim();
  }
  return { root, file: join(root, "logins"), env, command, run, create };
}

async function serve(t: TestContext, env: Record<string, string>) {
  const child = spawn(process.execPath, ["src/main.ts"], {
    cwd,
    env,
    stdio: ["ignore", "pipe", "pipe"],
    timeout: PROGRAM_LIMIT_MS,
  });
  const closed = once(child, "close");
  t.after(async () => {
    child.kill();
    await closed;
  });
  const lines = createInterface({ input: child.stdout });
  const { value } = await lines[Symbol.asyncIterator]().next();
  lines.close();
  assert.ok(typeof value === "string" && /^Listening on http:\/\/127\.0\.0\.1:\d+$/.test(value));
  const base = value.slice("Listening on ".length);
  return async (token: string) => {
    const response = await fetch(`${base}/v2/unknown`, { headers: { authorization: `Bearer ${token}` } });
    const body = await response.text();
    assert.ok(!body.includes(token));
    return (JSON.parse(body) as { code: string }).code;
  };
}

// The real shell has no protected handlers. Only authenticated callers reach version negotiation.
test("operator rotation and revocation take effect on the next request, per device", async (t) => {
  const { env, create, run, file } = setup(t);
  const check = await serve(t, env);
  assert.equal(await check("synthetic"), "login_unavailable");
  const phone = create("phone", "--channel", "ios");
  const desk = create("desk", "--channel", "api");
  const persisted = readFileSync(file, "utf8");
  assert.equal(statSync(file).mode & 0o7777, 0o600);
  for (const token of [phone, desk]) {
    assert.ok(!persisted.includes(token));
    assert.ok(persisted.includes(createHash("sha256").update(token).digest("hex")));
    assert.equal(await check(token), "unsupported_version");
  }
  assert.equal(await check("synthetic"), "unauthenticated");
  const renewed = create("phone", "--channel", "ios");
  assert.ok(renewed !== phone);
  assert.equal(await check(phone), "unauthenticated");
  assert.equal(await check(renewed), "unsupported_version");
  assert.ok(!run("revoke", "phone"));
  assert.equal(await check(renewed), "unauthenticated");
  assert.equal(await check(desk), "unsupported_version");
  const list = run("list");
  assert.ok(![phone, desk, renewed].some((token) => list.includes(token)));
  const devices = JSON.parse(list) as { device: string; channel: string; expiresAt: number; revoked: boolean }[];
  assert.deepEqual(
    devices.map(({ device, channel, expiresAt, revoked }) => {
      assert.ok(expiresAt > Date.now());
      return { device, channel, revoked };
    }),
    [
      { device: "phone", channel: "ios", revoked: true },
      { device: "desk", channel: "api", revoked: false },
    ],
  );
  const restarted = await serve(t, env);
  assert.equal(await restarted(renewed), "unauthenticated");
  assert.equal(await restarted(desk), "unsupported_version");
});

// The CLI and verifier must agree on identity and expiry across renewals.
test("one owner survives renewal, delegated clients never gain owner authorship", async (t) => {
  const { root, create } = setup(t);
  let now: number | undefined;
  const logins = deviceLogins(root, fileSecretStore, () => now ?? Date.now());
  async function identity(token: string) {
    const result = await logins.clientAuth(token).authenticate();
    assert.ok(result.ok);
    return result.value;
  }
  const first = await identity(create("desk", "--channel", "macos"));
  const other = await identity(create("phone", "--channel", "ios"));
  const renewed = await identity(create("desk"));
  assert.ok(first.verifiedOwnerChannel);
  assert.equal(first.channel, "macos");
  assert.equal(other.channel, "ios");
  assert.equal((await identity(create("terminal"))).channel, "api");
  assert.equal((await identity(create("terminal", "--channel", "api"))).channel, "api");
  assert.equal((await identity(create("board", "--channel", "web"))).channel, "web");
  assert.deepEqual(first.actor, other.actor);
  assert.equal(first.principalScopeId, other.principalScopeId);
  assert.equal(first.accountId, other.accountId);
  assert.notEqual(first.clientId, other.clientId);
  assert.notEqual(first.sessionId, renewed.sessionId);
  assert.deepEqual({ ...first, sessionId: renewed.sessionId }, renewed);
  const delegated = await identity(create("bot", "--via", "bridge"));
  assert.equal(delegated.verifiedOwnerChannel, false);
  assert.equal(delegated.channel, undefined);
  assert.equal(delegated.actor.onBehalfOf, first.actor.actorId);
  assert.equal(delegated.actor.via, "bridge");
  const token = create("bot");
  const next = await identity(token);
  assert.deepEqual({ ...delegated, sessionId: next.sessionId }, next);
  const device = (await logins.list()).find((item) => item.device === "bot");
  assert.ok(device);
  now = device.expiresAt;
  assert.deepEqual(await logins.clientAuth(token).authenticate(), { ok: false, error: "unauthenticated" });
});

// Why: this login goes to every chat. It must never be mistaken for the owner's, turn into another kind, or make a login.
test("the owner makes, renews and withdraws a login for chats, and a chat can't", async (t) => {
  const { root, env, file, create, command, run } = setup(t);
  const desk = create("desk");
  const as = (token: string | undefined, ...args: string[]) =>
    spawnSync(process.execPath, ["src/main.ts", ...args], {
      cwd,
      env: { ...env, ...(token !== undefined && { FACTORY_TOKEN: token }) },
      encoding: "utf8",
      timeout: PROGRAM_LIMIT_MS,
    });
  const made = (token: string, ...args: string[]) => {
    const { status, stdout, stderr } = as(token, "login", "create", ...args);
    assert.equal(status, 0, stderr);
    return stdout.trim();
  };
  let now: number | undefined;
  const logins = deviceLogins(root, fileSecretStore, () => now ?? Date.now());
  const identity = async (token: string) => {
    const result = await logins.clientAuth(token).authenticate();
    return result.ok ? result.value : result.error;
  };
  const owner = await identity(desk);
  assert.ok(typeof owner !== "string");

  const chat = made(desk, "chats", "--chats");
  const first = await identity(chat);
  assert.ok(typeof first !== "string");
  assert.deepEqual(first, {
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
  assert.match(run("list"), /"device":"chats",[^}]*"via":"chats","chats":true/);

  create("bot", "--via", "chats");
  let before = readFileSync(file, "utf8");
  const refuse = (message: string, token: string | undefined, ...args: string[]) => {
    const { status, stdout, stderr } = as(token, ...args);
    assert.deepEqual([status, stdout, stderr], [1, "", `${message}\n`]);
    assert.ok(readFileSync(file, "utf8") === before);
  };
  const ownerOnly = "Only the owner can do this. Set FACTORY_TOKEN to the owner's own login.";
  for (const token of [undefined, chat]) refuse(ownerOnly, token, "login", "create", "more", "--chats");
  refuse(ownerOnly, chat, "login", "create", "terminal");
  refuse(ownerOnly, chat, "login", "create", "chats");
  refuse(ownerOnly, chat, "login", "revoke", "desk");
  refuse(ownerOnly, chat, "stepup", "enroll");
  refuse("Only the owner's own login can run this command, not a delegated one.", chat, "project", "inventory");
  const fixed = "Cannot change --chats on renewal.";
  refuse(fixed, desk, "login", "create", "desk", "--chats");
  refuse(fixed, desk, "login", "create", "bot", "--chats");
  refuse(fixed, desk, "login", "create", "chats", "--via", "chats");
  assert.equal(command("create", "x", "--chats", "extra").stderr, "Invalid login command.\n");

  // Renewal keeps what it is. The old credential ends, and so does a withdrawn or expired one.
  const second = made(desk, "chats");
  assert.equal(await identity(chat), "unauthenticated");
  const renewed = await identity(second);
  assert.ok(typeof renewed !== "string");
  assert.deepEqual({ ...renewed, sessionId: first.sessionId }, first);
  now = Date.now() + 30 * 24 * 60 * 60 * 1000 + 60_000;
  assert.equal(await identity(second), "unauthenticated");
  now = undefined;
  assert.equal(as(desk, "login", "revoke", "chats").status, 0);
  assert.equal(await identity(second), "unauthenticated");
  assert.equal(typeof (await identity(desk)), "object");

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
      refuse(ENDED, token, ...args);
});

// Why: the owner's shell still holds the old token when it runs out, or when the folder is new. They need a way on.
test("the owner whose token has ended is told to unset it, and then makes a new login", async (t) => {
  const { root, env, file, create } = setup(t);
  const enter = (FACTORY_TOKEN: string) =>
    spawnSync(process.execPath, ["src/main.ts", "login", "create", "desk"], {
      cwd,
      env: { ...env, FACTORY_TOKEN },
      encoding: "utf8",
      timeout: PROGRAM_LIMIT_MS,
    });
  assert.equal(enter("synthetic").stderr, `${ENDED}\n`);
  const past = () => Date.now() - 31 * 24 * 60 * 60 * 1000;
  const expired = (await deviceLogins(root, fileSecretStore, past).create("desk"))();
  assert.equal(enter(expired).stderr, `${ENDED}\n`);
  assert.equal(enter("").status, 0);
  assert.equal(enter(create("desk")).status, 0);
  writeFileSync(file, "{");
  assert.equal(enter(expired).stderr, "Login store is damaged or missing.\n");
});

// The same unsafe snapshot must fail closed in the running API and local commands.
test("damage, missing files, loose permissions and links never authenticate or erase the store", async (t) => {
  const { env, root, file, create, command } = setup(t);
  const token = create("desk");
  const check = await serve(t, env);
  const original = readFileSync(file, "utf8");
  chmodSync(root, 0o755);
  assert.equal(await check(token), "login_unavailable");
  chmodSync(root, 0o700);
  chmodSync(file, 0o644);
  assert.equal(await check(token), "login_unavailable");
  chmodSync(file, 0o600);
  for (const damage of ["{", "[]", original.replace("desk", "disk"), `\uFEFF${original}`]) {
    writeFileSync(file, damage);
    assert.equal(await check(token), "login_unavailable");
    assert.equal(await check("synthetic"), "login_unavailable");
    const result = command("create", "phone");
    assert.equal(result.status, 1);
    assert.ok(!result.stdout);
    assert.equal(result.stderr, "Login store is damaged or missing.\n");
    assert.ok(readFileSync(file, "utf8") === damage);
  }
  unlinkSync(file);
  assert.equal(await check(token), "login_unavailable");
  const copy = join(root, "copy");
  writeFileSync(copy, original, { mode: 0o600 });
  symlinkSync(copy, file);
  assert.equal(await check(token), "login_unavailable");
});

// Operator diagnostics must not echo command arguments or file contents.
test("invalid commands explain the failure without changing the store", (t) => {
  const { create, command, file } = setup(t);
  create("desk");
  create("phone", "--channel", "ios");
  create("bot", "--via", "bridge");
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
    const result = command(...args);
    assert.equal(result.status, 1);
    assert.ok(!result.stdout);
    assert.equal(result.stderr, `${message}\n`);
  }
  assert.ok(readFileSync(file, "utf8") === original);
});

// Each of these needs another step from the operator, so each has its own line.
test("a wrong login folder and an empty one are named", (t) => {
  const { env, root, create } = setup(t);
  const says = (folder: Record<string, string>, message: string, ...args: string[]) => {
    const result = spawnSync(process.execPath, ["src/main.ts", "login", ...args], {
      cwd,
      env: folder,
      encoding: "utf8",
      timeout: PROGRAM_LIMIT_MS,
    });
    assert.equal(result.status, 1);
    assert.equal(result.stdout, "");
    assert.equal(result.stderr, `${message}\n`);
  };
  const unusable = "FACTORY_LOGIN_ROOT must be an absolute folder of this user with mode 0700, without links.";
  const none = "No login exists yet. Create one with: login create <device>";
  const commands = [["list"], ["create", "desk"], ["revoke", "desk"]];
  says(env, none, "list");
  says(env, none, "revoke", "desk");
  create("desk");
  const link = join(root, "link");
  symlinkSync(root, link);
  for (const args of commands) says({}, unusable, ...args);
  for (const path of ["relative", join(root, "missing"), link]) says({ FACTORY_LOGIN_ROOT: path }, unusable, "list");
  chmodSync(root, 0o755);
  for (const args of commands) says(env, unusable, ...args);
});

// A crashed command must leave the operator a safe way to cut off the device.
test("following the lock diagnostic restores revocation", async (t) => {
  const { root, create, command, env, run } = setup(t);
  const token = create("desk");
  const check = await serve(t, env);
  const lock = join(root, ".writer");
  mkdirSync(lock);
  const blocked = command("revoke", "desk");
  assert.equal(blocked.status, 1);
  assert.ok(!blocked.stdout);
  assert.equal(
    blocked.stderr,
    "Login store locked by another command. Remove the .writer folder in FACTORY_LOGIN_ROOT only if no login command is running.\n",
  );
  assert.equal(await check(token), "unsupported_version");
  rmdirSync(lock);
  assert.ok(!run("revoke", "desk"));
  assert.equal(await check(token), "unauthenticated");
});
