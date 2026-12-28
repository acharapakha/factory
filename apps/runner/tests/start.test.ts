import assert from "node:assert/strict";
import { execFile, spawn, spawnSync } from "node:child_process";
import { once } from "node:events";
import { chmodSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { type TestContext, test } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { type HostQuestions, serveHostQuestions } from "@acharapakha/factory-features/session/api";
import { ACCOUNT, KEY, MAIN, machine, PROJECT, runnerAnswers } from "./machine.ts";
import "@acharapakha/factory-testkit/leftovers";

const second = "22222222-aaaa-4111-8111-111111111111";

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
  const output = start({ ...env, FACTORY_PROJECTS: `${PROJECT},${second}` });
  assert.match(output, /Runner stopped: .*(connect|transport)/i);
});

// A failed check must leave the other program available. Reaching the closed Temporal port proves it did.
for (const missing of ["claude", "codex", "agy"])
  test(`the runner still connects when only ${missing} fails its check`, (t) => {
    const { env, home } = machine(t, { loggedOut: missing === "claude" });
    writeFileSync(
      join(home, "account"),
      `claude: ${ACCOUNT}\ncodex: worker@example.invalid\nagy: worker@example.invalid\n`,
    );
    const program = join(home, "codex");
    // The stand-in recognizes check turns by this folder name.
    const checks = join(home, "checks");
    mkdirSync(checks);
    const model = "gpt-6-luna";
    if (missing === "claude") {
      const fake = fileURLToPath(
        new URL("../../../packages/connectors/runtime-codex/tests/fake-codex.ts", import.meta.url),
      );
      const control = join(home, "models.json");
      const entry = {
        slug: model,
        base_instructions: "Use the tools.",
        supported_reasoning_levels: [{ effort: "low" }],
        tool_mode: "code_mode_only",
        apply_patch_tool_type: "freeform",
        experimental_supported_tools: [],
      };
      writeFileSync(control, JSON.stringify({ version: "0.179.0", models: { models: [entry] }, leaks: [] }));
      writeFileSync(program, `#!/bin/sh\nexec '${process.execPath}' '${fake}' '${control}' "$@"\n`, { mode: 0o700 });
    }
    const agy = missing === "agy";
    const other = { provider: agy ? "agy" : "codex", model: agy ? "gemini-test" : model };
    const output = start({
      ...env,
      TMPDIR: checks,
      [agy ? "FACTORY_AGY_PROGRAM" : "FACTORY_CODEX_PROGRAM"]: program,
      FACTORY_PROFILES: JSON.stringify({ ...MAIN, second: { ...other, effort: "low", modelClass: "review" } }),
    });
    assert.match(output, /Runner stopped: .*(connect|transport)/i);
    assert.ok(output.includes(`(${missing}) did not pass`), output);
    assert.ok(output.includes(missing === "claude" ? "Claude is not logged in" : `${missing} --version`), output);
  });

// Why: a session's own listener and a worker that can't stop outlive a failure. The start would wait for this program.
test("a runner that failed ends, though something is still open", () => {
  const open = 'data:text/javascript,import{createServer}from"node:net";createServer().listen(0,"127.0.0.1")';
  const { status, stderr } = spawnSync(process.execPath, ["--import", open, "src/main.ts"], {
    cwd: new URL("../", import.meta.url),
    env: {},
    encoding: "utf8",
    timeout: 10_000,
  });
  assert.equal(status, 1, stderr);
  assert.match(stderr, /^Runner stopped: /);
});

/** An API that receives checks and knows whether work is open. The runner runs beside it, because it has to answer meanwhile. */
async function startBeside(
  t: TestContext,
  open: (id: string) => boolean,
  made: Parameters<typeof machine>[1],
  projects = [PROJECT],
  broken = false,
  separate = false,
) {
  const { env, data } = machine(t, made);
  if (broken) {
    for (const id of projects) {
      const root = join(data, id, "host");
      mkdirSync(root, { recursive: true, mode: 0o700 });
      writeFileSync(join(root, "active.json"), "{");
    }
  }
  const reports: string[] = [];
  const url = await runnerAnswers(t, projects, open, async ({ projectId, passed }) => {
    reports.push(`${projectId}=${passed.length}`);
    return true;
  });
  if (separate) {
    const host = { profiles: MAIN, allowedHosts: [] };
    env.FACTORY_PROJECT_HOSTS = JSON.stringify(Object.fromEntries(projects.map((id) => [id, host])));
    delete env.FACTORY_PROFILES;
  }
  const child = spawn(process.execPath, ["src/main.ts"], {
    cwd: new URL("../", import.meta.url),
    env: { ...env, FACTORY_PROJECTS: projects.join(","), FACTORY_RUNNER_URL: url },
    stdio: ["ignore", "ignore", "pipe"],
    timeout: 60_000,
  });
  const lines: string[] = [];
  child.stderr.on("data", (chunk: Buffer) => lines.push(chunk.toString()));
  const [code]: unknown[] = await once(child, "close");
  return { reports, code, last: lines.join("").trim().split("\n").at(-1) ?? "" };
}

// A restarted runner must withdraw the previous pass before checking a possibly different program.
test("a failed connection or probe clears all projects before and after the start", async (t) => {
  const good = await startBeside(t, () => false, {});
  assert.deepEqual(good.reports, [`${PROJECT}=0`, `${PROJECT}=0`]);
  const failed = await startBeside(t, () => true, { loggedOut: true }, [PROJECT, second]);
  assert.deepEqual(failed.reports.sort(), [`${PROJECT}=0`, `${PROJECT}=0`, `${second}=0`, `${second}=0`]);
});

// Why: Claude updates itself and its login ends. If the runner then took the API down, nobody could see or cancel the
// open ticket. Exit code 75 tells the start to go on without the runner. Without open work nothing is lost by stopping.
test("with open work a runner without a usable program sits out and says why", async (t) => {
  for (const [made, why] of [
    [{ leaks: ["extraTool"] }, "Install the version that last passed"],
    [{ version: "none" }, "claude --version"],
    [{ loggedOut: true }, "Claude is not logged in"],
  ] as const) {
    const { code, last } = await startBeside(t, () => true, made);
    assert.equal(code, 75, last);
    assert.match(last, /^Runner stopped: .*did not pass.*No agent runs.*open ticket/);
    assert.ok(last.includes(why), last);
    // The last line is what the owner sees of a start that ended, so there it must say what to do, too.
    const closed = await startBeside(t, () => false, made);
    assert.equal(closed.code, 1, closed.last);
    assert.ok(closed.last.includes(why) && !closed.last.includes("open ticket"), closed.last);
  }
});

// Why: the login is shared. A ticket in either project must keep the board available.
test("a failed check counts every project, including one that cannot answer", async (t) => {
  const made = { loggedOut: true };
  for (const projects of [
    [PROJECT, second],
    [second, PROJECT],
  ]) {
    const asked = new Set<string>();
    const result = await startBeside(
      t,
      (id) => {
        asked.add(id);
        return id === second;
      },
      made,
      projects,
    );
    assert.equal(result.code, 75, result.last);
    assert.deepEqual(asked, new Set(projects));
    assert.match(result.last, /cancel the open ticket/);
  }
  const unknown = await startBeside(t, (id) => id === second && assert.fail("busy"), made, [PROJECT, second]);
  assert.equal(unknown.code, 75, unknown.last);
  assert.match(unknown.last, /could not be found out/);
  assert.equal((await startBeside(t, () => false, made, [PROJECT, second])).code, 1);
});

// Why: an empty runner cannot take work, but the owner may still need to cancel a ticket.
test("when no host recovers the runner stops and leaves the board up for open work", async (t) => {
  for (const open of [true, false]) {
    const result = await startBeside(t, (id) => open && id === second, {}, [PROJECT, second], true);
    assert.equal(result.code, open ? 75 : 1, result.last);
    assert.match(result.last, /stop the factory and start it again/i);
  }
});

// Why: one lost answer must not take the API away from an open ticket, and no answer is not the same as "none is open".
test("without an answer the runner asks again, and then doesn't claim that nothing is open", async (t) => {
  let asked = 0;
  const once = await startBeside(t, () => ++asked > 1 || assert.fail("busy"), { version: "none" });
  assert.equal(once.code, 75, once.last);
  assert.match(once.last, /cancel the open ticket/);
  const never = await startBeside(t, () => assert.fail("busy"), { version: "none" });
  assert.equal(never.code, 75, never.last);
  assert.match(never.last, /did not pass.*could not be found out whether a ticket is open/);
});

// Why: without the address or the key the host could not find them in an output, or could not ask for the live run.
test("a missing or readable private file stops the start and names its place", (t) => {
  for (const name of ["account", "key"]) {
    const { env, home } = machine(t);
    const path = join(home, name);
    writeFileSync(path, "a@b.co");
    assert.match(start(env), /at least 8 bytes/);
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
test("every setting of the host is required, and a repeated project is refused", (t) => {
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
  assert.match(start({ ...env, FACTORY_PROJECTS: `${PROJECT}, ${PROJECT}` }), /more than once/);
});

// Why: a malformed profile must stop startup without showing its contents or falling back to the primary model.
test("the runner refuses malformed extra profiles and requires the configured program and address", (t) => {
  const { env, home } = machine(t);
  const profile = { provider: "codex", model: "test", effort: "low", modelClass: "review" };
  for (const value of [
    "canary",
    "null",
    "[]",
    '{"second":null}',
    "{}",
    JSON.stringify({ second: { ...profile, provider: "other" } }),
    JSON.stringify({ second: { ...profile, model: "a b" } }),
    JSON.stringify({ second: { ...profile, token: "canary" } }),
  ]) {
    assert.equal(start({ ...env, FACTORY_PROFILES: value }), "Runner stopped: Invalid FACTORY_PROFILES\n");
  }
  for (const [provider, name] of [
    ["codex", "FACTORY_CODEX_PROGRAM"],
    ["agy", "FACTORY_AGY_PROGRAM"],
  ] as const) {
    // Without a Claude profile the runner needs no Claude.
    const { FACTORY_CLAUDE_PROGRAM: _, FACTORY_TEST_STAND_INS: __, ...without } = env;
    const alone = { ...without, PATH: "", FACTORY_PROFILES: JSON.stringify({ first: { ...profile, provider } }) };
    assert.match(start(alone), new RegExp(`Set ${name}`));
    const both = { ...env, FACTORY_PROFILES: JSON.stringify({ ...MAIN, second: { ...profile, provider } }) };
    assert.match(start(both), new RegExp(`Set ${name}`));
    assert.match(start({ ...both, [name]: "relative" }), /must be an absolute path/);
    assert.match(start({ ...both, [name]: join(home, provider) }), /one e-mail address per provider/);
  }
});

// The first version question precedes the connection. Even a runner that can't handle a signal must end it.
test("killing the runner ends a stuck version question", async (t) => {
  const { env, home } = machine(t, { leaks: ["versionHangs"] });
  const path = join(home, "control.json.children");
  const runner = spawn(process.execPath, ["src/main.ts"], {
    cwd: new URL("../", import.meta.url),
    env,
    stdio: "ignore",
  });
  const exit = once(runner, "exit");
  const pid = () => (existsSync(path) ? Number(readFileSync(path, "utf8").trim()) : 0);
  const alive = (id: number) => {
    try {
      process.kill(id, 0);
      return true;
    } catch {
      return false;
    }
  };
  try {
    const start = Date.now();
    while (!pid() && runner.exitCode === null && Date.now() - start < 10_000) await delay(10);
    const id = pid();
    assert.ok(id > 1 && alive(id));
    runner.kill("SIGKILL");
    assert.deepEqual(await exit, [null, "SIGKILL"]);
    const killed = Date.now();
    while (alive(id) && Date.now() - killed < 5_000) await delay(10);
    assert.ok(!alive(id), "version question stayed");
  } finally {
    runner.kill("SIGKILL");
    await exit;
    const id = pid();
    if (id > 1 && alive(id)) process.kill(id, "SIGKILL");
  }
});

// A project whose model fails the probe must not keep another host from connecting.
test("only the project with a failed program check sits out", (t) => {
  const { env, home } = machine(t);
  const wrapper = join(home, "check");
  writeFileSync(
    wrapper,
    `#!/bin/sh
case "$*" in *bad-model*) exit 1 ;; esac
exec '${env.FACTORY_CLAUDE_PROGRAM}' "$@"
`,
    { mode: 0o700 },
  );
  const { FACTORY_PROFILES: _, ...common } = env;
  const host = { profiles: MAIN, allowedHosts: [] };
  const hosts = {
    [PROJECT]: { ...host, profiles: { profile: { ...MAIN.profile, model: "bad-model" } } },
    [second]: host,
  };
  const run = (input: object, more = {}) =>
    start({
      ...more,
      ...common,
      FACTORY_CLAUDE_PROGRAM: wrapper,
      FACTORY_PROJECTS: `${PROJECT},${second}`,
      FACTORY_PROJECT_HOSTS: JSON.stringify(input),
    });
  const output = run(hosts);
  assert.ok(output.includes(`Runner skipped project ${PROJECT}`), output);
  assert.match(output, /Runner stopped: .*(connect|transport)/i);
  for (const invalid of [
    { [PROJECT]: host },
    { ...hosts, other: host },
    { ...hosts, [second]: { ...host, program: "untrusted" } },
    { ...hosts, [second]: { ...host, allowedHosts: ["a.example,b.example"] } },
  ])
    assert.equal(run(invalid), "Runner stopped: Invalid FACTORY_PROJECT_HOSTS\n");
  assert.equal(run(hosts, { FACTORY_HELPERS: "on" }), "Runner stopped: Invalid FACTORY_PROJECT_HOSTS\n");
});

test("when every project fails its program check the last line explains how to fix it", async (t) => {
  const { code, last } = await startBeside(t, () => false, { loggedOut: true }, [PROJECT, second], false, true);
  assert.equal(code, 1, last);
  assert.match(last, /Runner stopped: .*Claude is not logged in/);
});

// Start the real runner with a stand-in for Temporal. The API can keep answering while the child runs.
function connected(env: Record<string, string>, scenario: string) {
  return promisify(execFile)(
    process.execPath,
    [
      "--experimental-test-module-mocks",
      "--disable-warning=ExperimentalWarning",
      "--import",
      "./tests/workers.ts",
      "src/main.ts",
      scenario,
    ],
    { cwd: new URL("../", import.meta.url), env, timeout: 30_000 },
  );
}

test("each session host gets the installed places and a bad count stops the runner before readiness", async (t) => {
  const { env } = machine(t);
  for (const places of ["0", "1.5", ""])
    assert.match(start({ ...env, FACTORY_AGENT_PLACES: places }), /FACTORY_AGENT_PLACES must be a whole number/);
  const shared = await connected({ ...env, FACTORY_AGENT_PLACES: "4" }, "places");
  assert.match(shared.stdout, new RegExp(`Places ${PROJECT} 4\nRunner ready`));
  const { FACTORY_PROFILES: _, ...common } = env;
  const host = { profiles: MAIN, allowedHosts: [] };
  const separate = await connected(
    {
      ...common,
      FACTORY_PROJECTS: `${PROJECT},${second}`,
      FACTORY_PROJECT_HOSTS: JSON.stringify({ [PROJECT]: host, [second]: host }),
      FACTORY_AGENT_PLACES: "3",
    },
    "places",
  );
  assert.match(separate.stdout, new RegExp(`Places ${PROJECT} 3\nPlaces ${second} 3\nRunner ready`));
});

test("the first withdrawal can time out before probing and workers still connect", async (t) => {
  const { env, home } = machine(t);
  const wrapper = join(home, "claude");
  writeFileSync(
    wrapper,
    `#!/bin/sh
test -f '${join(home, "withdrawal-timed-out")}' || exit 1
exec '${env.FACTORY_CLAUDE_PROGRAM}' "$@"
`,
    { mode: 0o700 },
  );
  env.FACTORY_CLAUDE_PROGRAM = wrapper;
  const { stdout } = await connected(env, "initial-withdrawal");
  assert.equal(stdout, `Runner ready for ${PROJECT} on host mac-1\n`);
});

test("a signal during worker startup prevents readiness and pass reports", async (t) => {
  const { env } = machine(t);
  for (const signal of ["SIGINT", "SIGTERM"]) {
    const reports: number[] = [];
    env.FACTORY_RUNNER_URL = await runnerAnswers(t, [PROJECT], assert.fail, async ({ passed }) => {
      reports.push(passed.length);
      return true;
    });
    const { stdout } = await connected(env, signal);
    assert.equal(stdout, "", signal);
    assert.deepEqual(reports, [0, 0], signal);
  }
});

test("workers serve before confirmation and each project keeps reporting independently", async (t) => {
  const { env } = machine(t);
  env.FACTORY_PROJECTS = `${PROJECT},${second}`;
  env.FACTORY_RUNNER_URL = await runnerAnswers(t, [PROJECT, second], assert.fail, async () => true);
  const { stdout, stderr } = await connected(env, "retry");
  assert.equal(stdout, `Runner ready for ${PROJECT}, ${second} on host mac-1\nWorkers connected\n`);
  assert.ok(stderr.includes(`confirmed program checks for ${PROJECT}`));
  assert.ok(stderr.includes(`Waiting for the API to confirm program checks for ${second}`));
  assert.ok(!stderr.includes(KEY));
});

// A stop has to interrupt the request while the workers are still draining.
test("a stop aborts an in-flight report and withdraws immediately", async (t) => {
  const { env } = machine(t);
  env.FACTORY_RUNNER_URL = await runnerAnswers(t, [PROJECT], assert.fail, async () => true);
  const { stdout, stderr } = await connected(env, "stop");
  assert.equal(stdout, `Runner ready for ${PROJECT} on host mac-1\n`);
  assert.equal(stderr, "");
});

// A replacement probe invalidates only its own earlier pass, even with the first answer still in flight.
test("the API loses one pass on a new probe and the remaining pass on shutdown", async (t) => {
  const { env } = machine(t);
  const reports: (readonly string[])[] = [];
  env.FACTORY_RUNNER_URL = await runnerAnswers(t, [PROJECT], assert.fail, async ({ passed }) => {
    reports.push(passed);
    return true;
  });
  env.FACTORY_PROFILES = JSON.stringify({
    reviewer: { ...MAIN.profile, modelClass: "review" },
    ...MAIN,
  });
  await connected(env, "withdraw");
  const both = reports[1];
  assert.ok(both && new Set(both).size === 2);
  assert.deepEqual(reports, [[], both, [both[1]], []]);
});

// Both workers answer the same activity names. Only the registered host may answer for each project.
test("each project has its own host activities", async (t) => {
  const { env } = machine(t);
  env.FACTORY_PROJECTS = `${PROJECT},${second}`;
  const { stdout } = await connected(env, "poll");
  assert.equal(stdout, `Runner ready for ${PROJECT}, ${second} on host mac-1\n`);
});

test("only the host that could not recover is left out of the runner", async (t) => {
  const { env, data } = machine(t);
  const root = join(data, PROJECT, "host");
  mkdirSync(root, { recursive: true, mode: 0o700 });
  writeFileSync(join(root, "active.json"), "{");
  env.FACTORY_PROJECTS = `${PROJECT},${second}`;
  const { stdout, stderr } = await connected(env, "skipped");
  assert.equal(stdout, `Runner ready for ${second} on host mac-1\n`);
  assert.match(
    stderr.split("\n").find((line) => line.includes(`skipped project ${PROJECT}`)) ?? "",
    /stop the factory and start it again/i,
  );
});

// Why: another project's API can accept the same attempt numbers. Its acknowledgement would erase our checkpoint.
test("old usage stays pending when only the other project answers for the same run", { timeout: 60_000 }, async (t) => {
  const { env, data } = machine(t);
  const folder = join(data, PROJECT, "host", "usage", "pending", "mac-1");
  mkdirSync(folder, { recursive: true, mode: 0o700 });
  const file = join(folder, `journal-${"1".repeat(64)}.json`);
  const attempt = { runId: "shared", generation: 1, turn: 1 };
  writeFileSync(file, JSON.stringify({ ...attempt, newInputTokens: 1, cachedInputTokens: 2, outputTokens: 3 }));
  let credited = false;
  const unasked = async () => assert.fail("not asked at a start");
  const other: HostQuestions = {
    binding: unasked,
    original: unasked,
    policy: unasked,
    turn: unasked,
    staged: unasked,
    open: unasked,
    ended: async () => [],
    used: async ({ runId, generation, turn, outputTokens }) => {
      assert.deepEqual({ runId, generation, turn }, attempt);
      credited = true;
      assert.equal(outputTokens, 3);
      return true;
    },
  };
  const api = await serveHostQuestions(new Map([[second, other]]), KEY);
  t.after(() => api.close());
  const { stderr } = await connected({ ...env, FACTORY_RUNNER_URL: api.url }, "serve");
  assert.match(stderr, /usage_store_failed/);
  assert.equal(credited, false);
  assert.ok(existsSync(file));
});
