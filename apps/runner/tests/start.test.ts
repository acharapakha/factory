import { expect, onTestFinished, test } from "bun:test";
import { execFile, spawn, spawnSync } from "node:child_process";
import { once } from "node:events";
import { chmodSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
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
  expect([status, stdout], stderr).toStrictEqual([1, ""]);
  if (!(!stderr.includes(ACCOUNT) && !stderr.includes(KEY))) expect.unreachable();
  return stderr;
}

test("the runner reads the program before it connects", () => {
  const { env } = machine();
  const output = start({ ...env, FACTORY_PROJECTS: `${PROJECT},${second}` });
  expect(output).toMatch(/Runner stopped: .*(connect|transport)/i);
});

// A missing program must leave the other program available. Reaching the closed Temporal port proves it did.
for (const missing of ["claude", "codex", "agy"])
  test(`the runner still connects when only ${missing} is missing`, () => {
    const { env, home } = machine();
    const address = "worker@example.invalid";
    writeFileSync(join(home, "account"), `claude: ${address}\ncodex: ${address}\nagy: ${address}\n`);
    const program = join(home, "codex");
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
      ...(missing === "claude" && { FACTORY_CLAUDE_PROGRAM: "", PATH: "/usr/bin:/bin" }),
      [agy ? "FACTORY_AGY_PROGRAM" : "FACTORY_CODEX_PROGRAM"]: program,
      FACTORY_PROFILES: JSON.stringify({ ...MAIN, second: { ...other, effort: "low", modelClass: "review" } }),
    });
    expect(output).toMatch(/Runner stopped: .*(connect|transport)/i);
    if (!output.includes(`(${missing}) is unavailable`)) expect.unreachable(output);
    if (!output.includes(`${missing} --version`)) expect.unreachable(output);
  });

test("the runner still connects when no connector knows one profile's provider", () => {
  const { env } = machine();
  const second = { provider: "other", model: "test", effort: "low", modelClass: "review" };
  const output = start({ ...env, FACTORY_PROFILES: JSON.stringify({ ...MAIN, second }) });
  expect(output).toMatch(/Runner stopped: .*(connect|transport)/i);
  if (!output.includes("Profile second (other) is unavailable")) expect.unreachable(output);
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
  expect(status, stderr).toBe(1);
  expect(stderr).toMatch(/^Runner stopped: /);
});

/** An API that receives checks and knows whether work is open. The runner runs beside it, because it has to answer meanwhile. */
async function startBeside(
  open: (id: string) => boolean,
  made: Parameters<typeof machine>[1],
  projects = [PROJECT],
  broken = false,
  separate = false,
) {
  const { env, data } = machine(made);
  if (broken) {
    for (const id of projects) {
      const root = join(data, id, "host");
      mkdirSync(root, { recursive: true, mode: 0o700 });
      writeFileSync(join(root, "active.json"), "{");
    }
  }
  const reports: string[] = [];
  const url = await runnerAnswers(projects, open, async ({ projectId, passed }) => {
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
test("a failed connection or missing version clears all projects before and after the start", async () => {
  const good = await startBeside(() => false, {});
  expect(good.reports).toStrictEqual([`${PROJECT}=0`, `${PROJECT}=0`]);
  const failed = await startBeside(() => true, { version: "none" }, [PROJECT, second]);
  expect(failed.reports.sort()).toStrictEqual([`${PROJECT}=0`, `${PROJECT}=0`, `${second}=0`, `${second}=0`]);
});

// Why: Claude updates itself. If the runner then took the API down, nobody could see or cancel the
// open ticket. Exit code 75 tells the start to go on without the runner. Without open work nothing is lost by stopping.
test("with open work a runner without a usable program sits out and says why", async () => {
  const made = { version: "none" };
  const { code, last } = await startBeside(() => true, made);
  expect(code, last).toBe(75);
  expect(last).toMatch(/^Runner stopped: .*No configured profile.*No agent runs.*open ticket/);
  if (!last.includes("claude --version")) expect.unreachable(last);
  // The last line is what the owner sees of a start that ended, so there it must say what to do, too.
  const closed = await startBeside(() => false, made);
  expect(closed.code, closed.last).toBe(1);
  if (!(closed.last.includes("claude --version") && !closed.last.includes("open ticket")))
    expect.unreachable(closed.last);
});

// Why: the login is shared. A ticket in either project must keep the board available.
test("an unavailable program counts every project, including one that cannot answer", async () => {
  const made = { version: "none" };
  for (const projects of [
    [PROJECT, second],
    [second, PROJECT],
  ]) {
    const asked = new Set<string>();
    const result = await startBeside(
      (id) => {
        asked.add(id);
        return id === second;
      },
      made,
      projects,
    );
    expect(result.code, result.last).toBe(75);
    expect(asked).toStrictEqual(new Set(projects));
    expect(result.last).toMatch(/cancel the open ticket/);
  }
  const unknown = await startBeside((id) => id === second && expect.unreachable("busy"), made, [PROJECT, second]);
  expect(unknown.code, unknown.last).toBe(75);
  expect(unknown.last).toMatch(/could not be found out/);
  if ((await startBeside(() => false, made, [PROJECT, second])).code !== 1) expect.unreachable();
});

// Why: an empty runner cannot take work, but the owner may still need to cancel a ticket.
test("when no host recovers the runner stops and leaves the board up for open work", async () => {
  for (const open of [true, false]) {
    const result = await startBeside((id) => open && id === second, {}, [PROJECT, second], true);
    expect(result.code, result.last).toBe(open ? 75 : 1);
    expect(result.last).toMatch(/stop the factory and start it again/i);
  }
});

// Why: one lost answer must not take the API away from an open ticket, and no answer is not the same as "none is open".
test("without an answer the runner asks again, and then doesn't claim that nothing is open", async () => {
  let asked = 0;
  const once = await startBeside(() => ++asked > 1 || expect.unreachable("busy"), { version: "none" });
  expect(once.code, once.last).toBe(75);
  expect(once.last).toMatch(/cancel the open ticket/);
  const never = await startBeside(() => expect.unreachable("busy"), { version: "none" });
  expect(never.code, never.last).toBe(75);
  expect(never.last).toMatch(/No configured profile.*could not be found out whether a ticket is open/);
});

// Why: without the address or the key the host could not find them in an output, or could not ask for the live run.
test("a missing or readable key stops the start and names its place", () => {
  const { env, home } = machine();
  const path = join(home, "key");
  writeFileSync(path, "short");
  expect(start(env)).toMatch(/at least 8 bytes/);
  chmodSync(path, 0o644);
  if (!start(env).includes(`chmod 600 '${path}'`)) expect.unreachable();
  rmSync(path);
  if (!start(env).includes(`(${path})`)) expect.unreachable();
});

// Why: each forgotten setting must be named at the start, not in the middle of the first run.
test("every setting of the host is required, and a repeated project is refused", () => {
  const { env } = machine();
  for (const name of Object.keys(env).filter((key) => key.startsWith("FACTORY_") && key !== "FACTORY_CLAUDE_PROGRAM")) {
    const { [name]: _, ...others } = env;
    const missing = name === "FACTORY_TEST_STAND_INS" ? "FACTORY_CLAUDE_PROGRAM" : name;
    if (!start({ ...others, PATH: "/usr/bin:/bin" }).includes(missing)) expect.unreachable(name);
  }
  expect(start({ ...env, FACTORY_TEST_STAND_INS: "1" })).toMatch(/Unset FACTORY_CLAUDE_PROGRAM/);
  expect(start({ ...env, FACTORY_ALLOWED_HOSTS: "example.invalid" })).toMatch(/FACTORY_PROXY_ID_FILE/);
  // A run of an earlier start may still be connected to the proxy, so the proxy counts without any host now, too.
  const proxy = { FACTORY_PROXY_ID_FILE: "/nonexistent/proxy.id", FACTORY_PROXY_SETTINGS: "/nonexistent/settings" };
  expect(start({ ...env, ...proxy })).toMatch(/proxy's container is not known/);
  expect(start({ ...env, FACTORY_SANDBOX_IMAGE: "sandbox-base:local" })).toMatch(/by digest/);
  expect(start({ ...env, FACTORY_PROJECTS: `${PROJECT}, ${PROJECT}` })).toMatch(/more than once/);
});

// Why: a malformed profile must stop startup without showing its contents or falling back to the primary model.
test("the runner refuses malformed extra profiles and requires the configured program", () => {
  const { env } = machine();
  const profile = { provider: "codex", model: "test", effort: "low", modelClass: "review" };
  for (const value of [
    "canary",
    "null",
    "[]",
    '{"second":null}',
    "{}",
    JSON.stringify({ second: { ...profile, provider: "Not an ID" } }),
    JSON.stringify({ second: { ...profile, model: "a b" } }),
    JSON.stringify({ second: { ...profile, token: "canary" } }),
  ]) {
    expect(start({ ...env, FACTORY_PROFILES: value })).toBe("Runner stopped: Invalid FACTORY_PROFILES\n");
  }
  for (const [provider, name] of [
    ["codex", "FACTORY_CODEX_PROGRAM"],
    ["agy", "FACTORY_AGY_PROGRAM"],
  ] as const) {
    // Without a Claude profile the runner needs no Claude.
    const { FACTORY_CLAUDE_PROGRAM: _, FACTORY_TEST_STAND_INS: __, ...without } = env;
    const alone = { ...without, PATH: "", FACTORY_PROFILES: JSON.stringify({ first: { ...profile, provider } }) };
    expect(start(alone)).toMatch(new RegExp(`Set ${name}`));
    const both = { ...env, FACTORY_PROFILES: JSON.stringify({ ...MAIN, second: { ...profile, provider } }) };
    expect(start(both)).toMatch(new RegExp(`Set ${name}`));
    expect(start({ ...both, [name]: "relative" })).toMatch(/must be an absolute path/);
  }
});

// The first version question precedes the connection. Even a runner that can't handle a signal must end it.
test("killing the runner ends a stuck version question", async () => {
  const { env, home } = machine({ leaks: ["versionHangs"] });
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
    if (!(id > 1 && alive(id))) expect.unreachable();
    runner.kill("SIGKILL");
    expect(await exit).toStrictEqual([null, "SIGKILL"]);
    const killed = Date.now();
    while (alive(id) && Date.now() - killed < 5_000) await delay(10);
    if (alive(id)) expect.unreachable("version question stayed");
  } finally {
    runner.kill("SIGKILL");
    await exit;
    const id = pid();
    if (id > 1 && alive(id)) process.kill(id, "SIGKILL");
  }
});

test("the runner validates separate project hosts", () => {
  const { env } = machine();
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
      FACTORY_PROJECTS: `${PROJECT},${second}`,
      FACTORY_PROJECT_HOSTS: JSON.stringify(input),
    });
  for (const invalid of [
    { [PROJECT]: host },
    { ...hosts, other: host },
    { ...hosts, [second]: { ...host, program: "untrusted" } },
    { ...hosts, [second]: { ...host, allowedHosts: ["a.example,b.example"] } },
  ])
    expect(run(invalid)).toBe("Runner stopped: Invalid FACTORY_PROJECT_HOSTS\n");
  expect(run(hosts, { FACTORY_HELPERS: "on" })).toBe("Runner stopped: Invalid FACTORY_PROJECT_HOSTS\n");
});

test("when every project lacks an available profile the last line explains how to fix it", async () => {
  const { code, last } = await startBeside(() => false, { version: "none" }, [PROJECT, second], false, true);
  expect(code, last).toBe(1);
  expect(last).toMatch(/Runner stopped: .*claude --version/);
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

test("each session host gets the installed places and a bad count stops the runner before readiness", async () => {
  const { env } = machine();
  for (const places of ["0", "1.5", ""])
    expect(start({ ...env, FACTORY_AGENT_PLACES: places })).toMatch(/FACTORY_AGENT_PLACES must be a whole number/);
  const shared = await connected({ ...env, FACTORY_AGENT_PLACES: "4" }, "places");
  expect(shared.stdout).toMatch(new RegExp(`Places ${PROJECT} 4\nRunner ready`));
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
  expect(separate.stdout).toMatch(new RegExp(`Places ${PROJECT} 3\nPlaces ${second} 3\nRunner ready`));
});

test("the first withdrawal can time out before reading programs and workers still connect", async () => {
  const { env, home } = machine();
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
  expect(stdout).toBe(`Runner ready for ${PROJECT} on host mac-1\n`);
});

test("a signal during worker startup prevents readiness and pass reports", async () => {
  const { env } = machine();
  for (const signal of ["SIGINT", "SIGTERM"]) {
    const reports: number[] = [];
    env.FACTORY_RUNNER_URL = await runnerAnswers([PROJECT], expect.unreachable, async ({ passed }) => {
      reports.push(passed.length);
      return true;
    });
    const { stdout } = await connected(env, signal);
    expect(stdout, signal).toBe("");
    expect(reports, signal).toStrictEqual([0, 0]);
  }
});

test("workers serve before confirmation and each project keeps reporting independently", async () => {
  const { env } = machine();
  env.FACTORY_PROJECTS = `${PROJECT},${second}`;
  env.FACTORY_RUNNER_URL = await runnerAnswers([PROJECT, second], expect.unreachable, async () => true);
  const { stdout, stderr } = await connected(env, "retry");
  expect(stdout).toBe(`Runner ready for ${PROJECT}, ${second} on host mac-1\nWorkers connected\n`);
  if (!stderr.includes(`confirmed program checks for ${PROJECT}`)) expect.unreachable();
  if (!stderr.includes(`Waiting for the API to confirm program checks for ${second}`)) expect.unreachable();
  if (stderr.includes(KEY)) expect.unreachable();
});

// A stop has to interrupt the request while the workers are still draining.
test("a stop aborts an in-flight report and withdraws immediately", async () => {
  const { env } = machine();
  env.FACTORY_RUNNER_URL = await runnerAnswers([PROJECT], expect.unreachable, async () => true);
  const { stdout, stderr } = await connected(env, "stop");
  expect(stdout).toBe(`Runner ready for ${PROJECT} on host mac-1\n`);
  if (stderr !== "") expect.unreachable();
});

// Both workers answer the same activity names. Only the registered host may answer for each project.
test("each project has its own host activities", async () => {
  const { env } = machine();
  env.FACTORY_PROJECTS = `${PROJECT},${second}`;
  const { stdout } = await connected(env, "poll");
  expect(stdout).toBe(`Runner ready for ${PROJECT}, ${second} on host mac-1\n`);
});

test("only the host that could not recover is left out of the runner", async () => {
  const { env, data } = machine();
  const root = join(data, PROJECT, "host");
  mkdirSync(root, { recursive: true, mode: 0o700 });
  writeFileSync(join(root, "active.json"), "{");
  env.FACTORY_PROJECTS = `${PROJECT},${second}`;
  const { stdout, stderr } = await connected(env, "skipped");
  expect(stdout).toBe(`Runner ready for ${second} on host mac-1\n`);
  expect(stderr.split("\n").find((line) => line.includes(`skipped project ${PROJECT}`)) ?? "").toMatch(
    /stop the factory and start it again/i,
  );
});

// Why: another project's API can accept the same attempt numbers. Its acknowledgement would erase our checkpoint.
test("old usage stays pending when only the other project answers for the same run", async () => {
  const { env, data } = machine();
  const folder = join(data, PROJECT, "host", "usage", "pending", "mac-1");
  mkdirSync(folder, { recursive: true, mode: 0o700 });
  const file = join(folder, `journal-${"1".repeat(64)}.json`);
  const attempt = { runId: "shared", generation: 1, turn: 1 };
  writeFileSync(file, JSON.stringify({ ...attempt, newInputTokens: 1, cachedInputTokens: 2, outputTokens: 3 }));
  let credited = false;
  const unasked = async () => expect.unreachable("not asked at a start");
  const other: HostQuestions = {
    binding: unasked,
    original: unasked,
    policy: unasked,
    turn: unasked,
    staged: unasked,
    open: unasked,
    ended: async () => [],
    used: async ({ runId, generation, turn, outputTokens }) => {
      expect<unknown>({ runId, generation, turn }).toStrictEqual(attempt);
      credited = true;
      if (outputTokens !== 3) expect.unreachable();
      return true;
    },
  };
  const api = await serveHostQuestions(new Map([[second, other]]), KEY);
  onTestFinished(() => api.close());
  const { stderr } = await connected({ ...env, FACTORY_RUNNER_URL: api.url }, "serve");
  expect(stderr).toMatch(/usage_store_failed/);
  if (credited !== false) expect.unreachable();
  if (!existsSync(file)) expect.unreachable();
}, 60_000);
