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
import { deviceLogins } from "@acharapakha/factory-connector-client-auth-file";
import { fileSecretStore } from "@acharapakha/factory-connector-secrets-file";

const cwd = new URL("../", import.meta.url);

function setup(t: TestContext) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "logins-")));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const env = { FACTORY_LOGIN_ROOT: root, FACTORY_API_PORT: "0" };
  function command(...args: string[]) {
    return spawnSync(process.execPath, ["src/main.ts", "login", ...args], {
      cwd,
      env,
      encoding: "utf8",
      timeout: 3000,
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
  const child = spawn(process.execPath, ["src/main.ts"], { cwd, env, stdio: ["ignore", "pipe", "pipe"] });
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
  return async (token: string, path = "/v2/unknown", method = "GET") => {
    const response = await fetch(base + path, { method, headers: { authorization: `Bearer ${token}` } });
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
  const phone = create("phone");
  const desk = create("desk");
  const persisted = readFileSync(file, "utf8");
  assert.equal(statSync(file).mode & 0o7777, 0o600);
  for (const token of [phone, desk]) {
    assert.ok(!persisted.includes(token));
    assert.ok(persisted.includes(createHash("sha256").update(token).digest("hex")));
    assert.equal(await check(token), "unsupported_version");
  }
  assert.equal(await check("synthetic"), "unauthenticated");
  for (const verb of ["create", "list", "revoke"]) {
    assert.equal(await check(desk, `/v1/login/${verb}`, "POST"), "access_denied");
  }
  const renewed = create("phone");
  assert.ok(renewed !== phone);
  assert.equal(await check(phone), "unauthenticated");
  assert.equal(await check(renewed), "unsupported_version");
  assert.ok(!run("revoke", "phone"));
  assert.equal(await check(renewed), "unauthenticated");
  assert.equal(await check(desk), "unsupported_version");
  const list = run("list");
  assert.ok(![phone, desk, renewed].some((token) => list.includes(token)));
  const devices = JSON.parse(list) as { device: string; expiresAt: number; revoked: boolean }[];
  assert.deepEqual(
    devices.map(({ device, expiresAt, revoked }) => {
      assert.ok(expiresAt > Date.now());
      return { device, revoked };
    }),
    [
      { device: "phone", revoked: true },
      { device: "desk", revoked: false },
    ],
  );
  const restarted = await serve(t, env);
  assert.equal(await restarted(renewed), "unauthenticated");
  assert.equal(await restarted(desk), "unsupported_version");
});

test("one owner survives renewal, delegated clients never gain owner authorship", async (t) => {
  const { root, create } = setup(t);
  let now = Date.now();
  const logins = deviceLogins(root, fileSecretStore, () => now);
  async function identity(token: string) {
    const result = await logins.clientAuth(token).authenticate();
    assert.ok(result.ok);
    return result.value;
  }
  const first = await identity(create("desk"));
  const other = await identity(create("phone"));
  const renewed = await identity(create("desk"));
  assert.ok(first.verifiedOwnerChannel);
  assert.deepEqual(first.actor, other.actor);
  assert.equal(first.principalScopeId, other.principalScopeId);
  assert.equal(first.accountId, other.accountId);
  assert.notEqual(first.clientId, other.clientId);
  assert.notEqual(first.sessionId, renewed.sessionId);
  assert.deepEqual({ ...first, sessionId: renewed.sessionId }, renewed);
  const delegated = await identity(create("bot", "--via", "bridge"));
  assert.equal(delegated.verifiedOwnerChannel, false);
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
    assert.ok(!result.stdout && !result.stderr.includes(token));
    assert.ok(readFileSync(file, "utf8") === damage);
  }
  unlinkSync(file);
  assert.equal(await check(token), "login_unavailable");
  const copy = join(root, "copy");
  writeFileSync(copy, original, { mode: 0o600 });
  symlinkSync(copy, file);
  assert.equal(await check(token), "login_unavailable");
});

test("wrong arguments and a competing writer cannot mutate or disclose a login", async (t) => {
  const { root, create, command, file } = setup(t);
  create("desk");
  const original = readFileSync(file, "utf8");
  for (const args of [
    ["create", "../escape"],
    ["create", "a\nb"],
    ["list", "extra"],
    ["revoke"],
    ["create", "desk", "--via", "relay"],
  ]) {
    const result = command(...args);
    assert.equal(result.status, 1);
    assert.ok(!result.stdout);
  }
  mkdirSync(join(root, ".writer"));
  const blocked = command("revoke", "desk");
  assert.equal(blocked.status, 1);
  assert.ok(blocked.stderr === "Login command failed.\n");
  assert.ok(readFileSync(file, "utf8") === original);
});
