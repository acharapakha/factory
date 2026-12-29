// The owner's own layer over HTTP. The folder and its Git history are real, the logins and the scanner are stand-ins.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { existsSync, mkdtempSync, readFileSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type TestContext, test } from "node:test";
import { ApiError, createClient } from "@acharapakha/factory-contracts/sdk";
import { acceptOwn, listOwn } from "@acharapakha/factory-platform/own";
import { endsWithTest } from "@acharapakha/factory-testkit/leftovers";
import { PROGRAM_LIMIT_MS } from "./fixtures/programs.ts";

const SERVICE = `
  ${endsWithTest}
  import { startHttp } from "./src/bindings/http.ts";
  import { ownBindings } from "./src/bindings/own.ts";
  import { chatOf, principal } from "./tests/fixtures/client-sessions.ts";
  const owner = principal("holder");
  const { channel, ...unverified } = owner;
  const callers = {
    owner, leaving: owner, chat: chatOf(owner), stranger: principal("stranger"),
    // As login create <device> --via <program> makes it.
    program: { ...unverified, actor: { ...owner.actor, via: "bridge" }, origin: "connector", verifiedOwnerChannel: false },
  };
  // Such a login is withdrawn as soon as its first request has begun.
  const known = (who) => {
    const caller = callers[who];
    if (who === "leaving") delete callers[who];
    return caller ? { ok: true, value: caller } : { ok: false, error: "unauthenticated" };
  };
  const server = await startHttp({
    host: "127.0.0.1", port: 0,
    clientAuth: (token) => ({ authenticate: async () => known(token.slice(6)) }),
    checks: { protectedValues: ["protected-value"], scanner: { scan: async (bytes) =>
      ({ ok: true, value: Buffer.from(bytes).includes('key = "synthetic-key"') ? [{ kind: "rule" }] : [] }) } },
  }, ownBindings(process.env.FACTORY_OWN_ROOT, async ({ actor }) => actor.actorId === owner.actor.actorId));
  console.log("http://127.0.0.1:" + server.address().port);
`;

async function service(t: TestContext) {
  const home = realpathSync(mkdtempSync(join(tmpdir(), "own-api-")));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const root = join(home, "own");
  const child = spawn(process.execPath, ["--input-type=module", "--eval", SERVICE], {
    cwd: new URL("../", import.meta.url),
    env: { PATH: process.env.PATH, FACTORY_OWN_ROOT: root },
    stdio: ["ignore", "pipe", "inherit"],
    timeout: PROGRAM_LIMIT_MS,
  });
  const closed = once(child, "close");
  t.after(async () => {
    child.kill();
    await closed;
  });
  const [line]: unknown[] = await Promise.race([once(child.stdout, "data"), closed]);
  const baseUrl = String(line).trim();
  assert.match(baseUrl, /^http:/, "the service did not start");
  const as = (who: string) => createClient({ baseUrl, token: `token-${who}` });
  const add = (who: string, content: string, fields: object = {}) =>
    as(who).addOwn({
      requestId: randomUUID(),
      kind: "skill",
      name: "greeting",
      files: [{ path: "SKILL.md", content }],
      why: "Greet people",
      ...fields,
    });
  return { root, as, add };
}

const problem = (code: string) => (error: unknown) => error instanceof ApiError && error.problem.code === code;

// Why: what stands here is added to the rules of every agent, so whoever may write it steers all of them.
test("only the owner's login may add, list and undo", async (t) => {
  const { root, as, add } = await service(t);
  for (const who of ["chat", "program", "stranger"]) {
    await assert.rejects(add(who, "Say hello."), problem("access_denied"), who);
    await assert.rejects(as(who).listOwn(), problem("access_denied"), who);
    await assert.rejects(as(who).undoOwn({ requestId: randomUUID(), commit: "abcd" }), problem("access_denied"), who);
  }
  await assert.rejects(add("leaving", "Say hello."), problem("unauthenticated"));
  assert.ok(!existsSync(root));

  const { answer } = await add("owner", "Say hello.");
  assert.equal(answer.variant, "changed");
  assert.equal(readFileSync(join(root, "skills/greeting/SKILL.md"), "utf8"), "Say hello.");
  const listed = await as("owner").listOwn();
  assert.ok(answer.variant === "changed" && listed.answer.variant === "listed");
  const [{ time, ...entry } = assert.fail("nothing is listed"), ...others] = listed.answer.entries;
  const { commit } = answer;
  assert.deepEqual(entry, { kind: "skill", name: "greeting", state: "on", commit, why: "Greet people" });
  assert.ok(Math.abs(Date.now() - Date.parse(time)) < 60_000);
  assert.deepEqual(others, []);
});

// Why: the list must not call a connector or tool on whose code the owner hasn't accepted, or still ask for a yes already given.
test("a connector or tool is on only while its files are the ones that the owner accepted", async (t) => {
  const { root, as, add } = await service(t);
  const files = [{ path: "connector.yaml", content: "kind: work-source\n" }];
  const connector = { kind: "connector", name: "tracker", files };
  await add("owner", "", connector);
  await add("owner", "", { kind: "tool", name: "lookup" });
  const states = async () => {
    const { answer } = await as("owner").listOwn();
    assert.ok(answer.variant === "listed");
    return answer.entries.map(({ name, state }) => [name, state]);
  };
  const waiting = [
    ["lookup", "waiting"],
    ["tracker", "waiting"],
  ];
  assert.deepEqual(await states(), waiting);
  const accept = async (kind: "connector" | "tool", name: string) => {
    const digest = (await listOwn(root)).find((entry) => entry.name === name)?.digest ?? assert.fail(`no ${name}`);
    assert.equal(await acceptOwn(root, name, digest, kind), true);
  };
  await accept("connector", "tracker");
  assert.deepEqual(await states(), [
    ["lookup", "waiting"],
    ["tracker", "on"],
  ]);
  await accept("tool", "lookup");
  assert.deepEqual(await states(), [
    ["lookup", "on"],
    ["tracker", "on"],
  ]);
  await add("owner", "", { ...connector, files: [...files, { path: "index.ts", content: "export {};\n" }] });
  assert.deepEqual(await states(), [
    ["lookup", "on"],
    ["tracker", "waiting"],
  ]);
});

// Why: the folder's history keeps a key for good, and every agent would read it.
test("a key in the content or the reason is refused before anything is written", async (t) => {
  const { root, add } = await service(t);
  await assert.rejects(add("owner", 'first line\nkey = "synthetic-key"\n'), problem("quarantined"));
  await assert.rejects(add("owner", "It is protected-value."), problem("quarantined"));
  await assert.rejects(add("owner", "Say hello.", { why: "Uses protected-value" }), problem("quarantined"));
  await assert.rejects(add("owner", "Say hello.", { why: 'key = "synthetic-key"' }), problem("quarantined"));
  assert.ok(!existsSync(root));
});
