import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { once } from "node:events";
import { chmodSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { type TestContext, test } from "node:test";
import { serveHostQuestions } from "@acharapakha/factory-features/session/api";
import { ACCOUNT, KEY, machine, PROJECT } from "./machine.ts";

function start(env: Readonly<Record<string, string>>) {
  const { status, stdout, stderr } = spawnSync(process.execPath, ["src/main.ts"], {
    cwd: new URL("../", import.meta.url),
    env,
    encoding: "utf8",
    timeout: 60_000,
  });
  assert.deepEqual([status, stdout], [1, ""], stderr);
  assert.ok(!stderr.includes(ACCOUNT) && !stderr.includes(KEY));
  return stderr;
}

// Why: only the connection is missing here, so everything before it passed: files, scanner, the check of the program
// and an answer for every called activity. A runner that took work without the check would have to refuse each start.
test("the runner checks the program before it connects", (t) => {
  const { env } = machine(t);
  assert.match(start(env), /^Runner stopped: .*(connect|transport)/i);
});

// Why: the last line is what the owner sees of a start that ended, so it must say what to do and not only that it failed.
test("a program that can't be used ends the start with what to do about it", (t) => {
  const last = (made: Parameters<typeof machine>[1]) => start(machine(t, made).env).trim().split("\n").at(-1) ?? "";
  assert.match(last({ leaks: ["extraTool"] }), /^Runner stopped: .*did not pass.*Install the version that last passed/);
  assert.match(last({ version: "none" }), /^Runner stopped: .*did not pass.*claude --version/);
});

/** An API that knows only whether work is open. The runner runs beside it, because it has to answer meanwhile. */
async function startBeside(t: TestContext, open: boolean, made: Parameters<typeof machine>[1]) {
  const unasked = async () => assert.fail("not asked at a start");
  const server = await serveHostQuestions(
    {
      ...{ binding: unasked, original: unasked, policy: unasked, turn: unasked, staged: unasked },
      ended: async () => [],
      open: async ({ projectId }) => projectId === PROJECT && open,
    },
    KEY,
  );
  t.after(() => server.close());
  const child = spawn(process.execPath, ["src/main.ts"], {
    cwd: new URL("../", import.meta.url),
    env: { ...machine(t, made).env, FACTORY_RUNNER_URL: server.url },
    stdio: ["ignore", "ignore", "pipe"],
    timeout: 60_000,
  });
  const lines: string[] = [];
  child.stderr.on("data", (chunk: Buffer) => lines.push(chunk.toString()));
  const [code]: unknown[] = await once(child, "close");
  return { code, last: lines.join("").trim().split("\n").at(-1) ?? "" };
}

// Why: Claude updates itself and its login ends. If the runner then took the API down, nobody could see or cancel the
// open ticket. Exit code 75 tells the start to go on without the runner. Without open work nothing is lost by stopping.
test("with open work a runner without a usable program sits out and says why", async (t) => {
  for (const [made, why] of [
    [{ leaks: ["extraTool"] }, "Install the version that last passed"],
    [{ version: "none" }, "claude --version"],
    [{ loggedOut: true }, "Claude is not logged in"],
  ] as const) {
    const { code, last } = await startBeside(t, true, made);
    assert.equal(code, 75, last);
    assert.match(last, /^Runner stopped: .*did not pass.*No agent runs.*open ticket/);
    assert.ok(last.includes(why), last);
  }
  assert.equal((await startBeside(t, false, { version: "none" })).code, 1);
});

// Why: without the address or the key the host could not find them in an output, or could not ask for the live run.
test("a missing or readable private file stops the start and names its place", (t) => {
  for (const name of ["account", "key"]) {
    const { env, home } = machine(t);
    const path = join(home, name);
    chmodSync(path, 0o644);
    assert.ok(start(env).includes(`chmod 600 '${path}'`));
    rmSync(path);
    assert.ok(start(env).includes(`(${path})`));
  }
  const { env, home } = machine(t);
  writeFileSync(join(home, "account"), "not an address");
  assert.match(start(env), /account must hold one e-mail address/);
});

// Why: each forgotten setting must be named at the start, not in the middle of the first run.
test("every setting of the host is required, and a second project is refused", (t) => {
  const { env } = machine(t);
  for (const name of Object.keys(env).filter((key) => key.startsWith("FACTORY_"))) {
    const { [name]: _, ...others } = env;
    // Without the word that allows it, the stand-in is what is wrong. Without the stand-in, the real program is missing.
    const missing =
      { FACTORY_TEST_STAND_INS: "FACTORY_CLAUDE_PROGRAM", FACTORY_CLAUDE_PROGRAM: "not in PATH" }[name] ?? name;
    assert.ok(start({ ...others, PATH: "/usr/bin:/bin" }).includes(missing), name);
  }
  assert.match(start({ ...env, FACTORY_TEST_STAND_INS: "1" }), /Unset FACTORY_CLAUDE_PROGRAM/);
  assert.match(start({ ...env, FACTORY_ALLOWED_HOSTS: "example.invalid" }), /FACTORY_PROXY_ID_FILE/);
  // A run of an earlier start may still be connected to the proxy, so the proxy counts without any host now, too.
  const proxy = { FACTORY_PROXY_ID_FILE: "/nonexistent/proxy.id", FACTORY_PROXY_SETTINGS: "/nonexistent/settings" };
  assert.match(start({ ...env, ...proxy }), /proxy's container is not known/);
  assert.match(start({ ...env, FACTORY_SANDBOX_IMAGE: "sandbox-base:local" }), /by digest/);
  const second = `${env.FACTORY_PROJECTS},22222222-aaaa-4111-8111-111111111111`;
  assert.match(start({ ...env, FACTORY_PROJECTS: second }), /exactly one project/);
});
