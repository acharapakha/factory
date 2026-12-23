// The factory's start and stop, with small programs in place of the real ones and private folders in a temporary home.
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type TestContext, test } from "node:test";
import { type Machine, places, plan, prepare, readStack } from "../factory.ts";
import { type Program, type Supervision, supervise } from "../supervisor.ts";

const repository = realpathSync(join(import.meta.dirname, "../../.."));
const PROJECT = "11111111-aaaa-4111-8111-111111111111";
const machine: Machine = {
  project: PROJECT,
  dockerSocket: "/d",
  image: `sandbox-base@sha256:${"a".repeat(64)}`,
  scanner: "/scanner",
  claudeProgram: "/claude",
};

function home(t: TestContext): string {
  const path = realpathSync(mkdtempSync(join(tmpdir(), "factory-home-")));
  t.after(() => rmSync(path, { recursive: true, force: true }));
  return path;
}
function factory(command: string, HOME: string, PATH = process.env.PATH ?? "", more: Record<string, string> = {}) {
  const { status, stdout, stderr } = spawnSync(process.execPath, ["deploy/local/factory.ts", command], {
    cwd: repository,
    env: { HOME, PATH, ...more },
    encoding: "utf8",
  });
  return { status, stdout, stderr };
}
function alive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

/** A program that says it is ready and notes in `log` when it was told to stop. */
const lasting = (name: string, log: string, more = ""): Program => ({
  name,
  cwd: tmpdir(),
  env: {},
  ready: /^ready$/,
  command: [
    process.execPath,
    "-e",
    `const say = (text) => require("node:fs").appendFileSync(${JSON.stringify(log)}, text + "\\n");
     process.on("SIGTERM", () => { say("stop ${name}"); process.exit(0); });
     setInterval(() => {}, 1000); say("start ${name}"); ${more}; console.log("ready");`,
  ],
});
const step = (name: string, code: string, undo?: string): Program => ({
  name,
  cwd: tmpdir(),
  env: {},
  command: [process.execPath, "-e", code],
  ...(undo === undefined ? {} : { undo: [process.execPath, "-e", undo] }),
});

/** Runs the programs and gives what was reported, what they noted and every process ID they had. */
async function run(t: TestContext, programs: (log: string) => Program[], more: Partial<Supervision> = {}) {
  const log = join(home(t), "log");
  const reported: string[] = [];
  const pids = new Set<number>();
  const stop = new AbortController();
  const result = await supervise({
    programs: programs(log),
    signal: stop.signal,
    report: (line) => reported.push(line),
    running: (all) => {
      for (const { pid } of all) pids.add(pid);
    },
    onReady: () => stop.abort(),
    ...more,
  }).then(
    () => "stopped",
    (error: Error) => error.message,
  );
  assert.deepEqual([...pids].filter(alive), [], "a program is still running");
  return { result, reported, noted: existsSync(log) ? readFileSync(log, "utf8").trim().split("\n") : [] };
}

// Why: the worker needs the migrated database, and a stop in the wrong order takes the database from under it.
test("programs start one after another and stop in the opposite order, with the steps taken back last", async (t) => {
  const append = (log: string, text: string) =>
    `require("node:fs").appendFileSync(${JSON.stringify(log)}, "${text}\\n")`;
  const { result, noted } = await run(t, (log) => [
    step("stack", append(log, "stack up"), append(log, "stack down")),
    lasting("api", log),
    lasting("worker", log),
  ]);
  assert.equal(result, "stopped");
  assert.deepEqual(noted, ["stack up", "start api", "start worker", "stop worker", "stop api", "stack down"]);
});

// Why: a factory of which one part is gone looks alive and does nothing, so it must stop and say which part it was.
test("a program that fails or ends by itself stops the others and is named", async (t) => {
  const broken = await run(t, (log) => [lasting("api", log), step("migration", "process.exit(3)")]);
  assert.equal(broken.result, "migration ended with exit code 3");
  assert.deepEqual(broken.noted, ["start api", "stop api"]);

  const lost = await run(
    t,
    (log) => [
      lasting("api", log),
      lasting("worker", log, "setImmediate(() => { console.error('lost'); process.exit(4); })"),
    ],
    { onReady: () => {} },
  );
  assert.equal(lost.result, "worker ended with exit code 4: lost");
  assert.deepEqual(lost.noted, ["start api", "start worker", "stop api"]);

  const absent = await run(t, () => [{ ...step("proxy", ""), command: [join(tmpdir(), "no-such-program")] }]);
  assert.match(absent.result, /^proxy could not start: /);
  const slow = await run(t, (log) => [{ ...lasting("api", log), ready: /^never$/, withinMs: 300 }]);
  assert.equal(slow.result, "api was not ready in 0.3 s");
});

// Why: a program that ignores the request to stop would otherwise stay for ever with its port and its connections.
test("a program that does not stop is killed, with what it started", async (t) => {
  const { result, reported } = await run(
    t,
    () => [
      {
        ...step("runner", ""),
        ready: /^ready$/,
        command: ["/bin/sh", "-c", "trap '' TERM; (trap '' TERM; sleep 60) & echo child $!; echo ready; wait"],
        env: { PATH: "/bin:/usr/bin" },
      },
    ],
    { stopWithinMs: 200 },
  );
  assert.equal(result, "stopped");
  assert.ok(reported.includes("runner did not stop in 0.2 s and is killed"));
  const child = Number(/child (\d+)/.exec(reported.join("\n"))?.[1]);
  assert.ok(child > 0);
  // The killed child is gone once its new parent has collected it.
  for (let tries = 0; alive(child) && tries < 1000; tries += 1) await new Promise((next) => setImmediate(next));
  assert.equal(alive(child), false);
});

const config = execFileSync("docker", ["compose", "-f", "deploy/local/compose.yaml", "config", "--format", "json"], {
  cwd: repository,
  encoding: "utf8",
});
const secretNames = /PASSWORD|SECRET|TOKEN|LOGIN|PG|DOCKER_HOST|COMPOSE/;

// Why: a password that reaches the runner reaches a program that a model steers, and an address other than loopback
// opens the factory to the network.
test("the runner gets no secret, every address is loopback and no port is used twice", () => {
  const caller = {
    HOME: "/home/x",
    PATH: "/bin",
    GITHUB_TOKEN: "canary",
    DOCKER_HOST: "unix:///d",
    NODE_OPTIONS: "canary",
    FACTORY_CLAUDE_PROGRAM: "canary",
    FACTORY_TEST_STAND_INS: "canary",
  };
  const stack = readStack(config);
  const programs = plan(places("/home/x/.factory"), stack, machine, caller, false);
  assert.deepEqual(
    programs.map(({ name }) => name),
    ["local stack", "database migration", "API", "proxy", "worker", "runner"],
  );
  // The stack itself is started as by hand, with the caller's variables. No other program gets one of them.
  for (const { name, env, command } of programs.slice(1)) {
    const values = JSON.stringify([env, command]);
    assert.ok(!values.includes("canary"), name);
    for (const password of Object.values(stack.passwords)) assert.ok(!values.includes(password), name);
    for (const [, address] of values.matchAll(/\b(\d+\.\d+\.\d+\.\d+)\b/g)) assert.equal(address, "127.0.0.1", name);
  }
  assert.ok(!programs.some(({ command }) => command.includes("--publish") || command.includes("-p")));
  const runner = programs.at(-1)?.env ?? {};
  assert.deepEqual(
    Object.keys(runner).filter((name) => secretNames.test(name)),
    [],
  );
  assert.equal(runner.FACTORY_PROJECTS, PROJECT);

  const services: Record<string, { ports?: { published: string }[] }> = JSON.parse(config).services;
  const used = Object.values(services).flatMap(({ ports = [] }) => ports.map(({ published }) => published));
  const api = programs.find(({ name }) => name === "API")?.env ?? {};
  const ports = [api.FACTORY_API_PORT, api.FACTORY_MCP_PORT, api.FACTORY_RUNNER_PORT];
  assert.equal(new Set([...used, ...ports]).size, new Set(used).size + 3);
  assert.equal(runner.FACTORY_MCP_URL, `http://127.0.0.1:${api.FACTORY_MCP_PORT}/mcp/v1`);
  assert.equal(runner.FACTORY_RUNNER_URL, `http://127.0.0.1:${api.FACTORY_RUNNER_PORT}`);
});

// Why: without a project the worker and the runner can't start, but the owner needs the API to make one. A stack that
// someone else uses must survive the factory's stop.
test("without a project only the base starts, and a stack that already ran is left alone", () => {
  const programs = plan(places("/home/x/.factory"), readStack(config), undefined, {}, true);
  assert.deepEqual(
    programs.map(({ name }) => name),
    ["local stack", "database migration", "API"],
  );
  assert.equal(programs[0]?.undo, undefined);
});

// Why: whoever has this key can ask about every live run, so an old one must stop working and no other user may read it.
test("each start makes a new key for the runner, in two files that only this user can read", (t) => {
  const user = home(t);
  assert.equal(factory("secrets", user).status, 0);
  const at = places(join(user, ".factory"));
  const files = [join(at.secrets, "runner/key"), join(at.runner, "key")];
  const keys = [1, 2].map(() => {
    prepare(at, { passwords: {} });
    const [first, second] = files.map((path) => {
      assert.equal(statSync(path).mode & 0o7777, 0o600);
      return readFileSync(path, "utf8");
    });
    assert.equal(first, second);
    assert.match(first ?? "", /^[\w-]{43}$/);
    return first;
  });
  assert.notEqual(keys[0], keys[1]);
});

// Why: the owner should learn everything that is missing at once, and nothing may be started before it is there.
test("a start that can't work says everything that is missing and starts nothing", (t) => {
  const user = home(t);
  const tools = join(user, "tools");
  mkdirSync(tools);
  writeFileSync(join(tools, "docker"), `#!/bin/sh\necho "$1" >> '${user}/calls'\nexit 1\n`);
  chmodSync(join(tools, "docker"), 0o755);
  const { status, stdout, stderr } = factory("up", user, `${tools}:/bin:/usr/bin`, {
    FACTORY_PROJECTS: `${PROJECT},22222222-aaaa-4111-8111-111111111111`,
    FACTORY_CLAUDE_PROGRAM: "/stand-in",
    FACTORY_TEST_STAND_INS: "allowed",
  });
  // A stand-in in place of the real program would do no work and report it as done.
  assert.match(stderr, /Unset FACTORY_CLAUDE_PROGRAM/);
  assert.match(stderr, /Unset FACTORY_TEST_STAND_INS/);
  assert.equal(status, 1);
  assert.equal(stdout, "");
  assert.match(stderr, /Docker does not answer/);
  assert.match(stderr, /names more than one project/);
  assert.match(stderr, /there is no folder .*secrets\. Run: pnpm factory:secrets/);
  assert.equal(readFileSync(join(user, "calls"), "utf8"), "info\n");
  assert.equal(existsSync(join(user, ".factory")), false);
});

// Why: the approval secret will lie here, so no other user may read it and the owner has to know the place. The command
// must only name the enrolment: its output is for the owner's eyes alone.
test("the secrets command makes a private folder, prints its place and enrols nothing", (t) => {
  const user = home(t);
  const { secrets, logins, runner, data } = places(join(user, ".factory"));
  for (let round = 0; round < 2; round += 1) {
    const { status, stdout } = factory("secrets", user);
    assert.equal(status, 0);
    assert.ok(stdout.startsWith(`The secrets folder is ${secrets}\n`));
    assert.match(stdout, /stepup enroll/);
    assert.ok(stdout.includes(join(runner, "account")));
  }
  for (const path of [secrets, logins, runner, data]) assert.equal(statSync(path).mode & 0o7777, 0o700);
  assert.equal(existsSync(join(secrets, "stepup")), false);
  assert.equal(existsSync(join(runner, "account")), false);

  chmodSync(secrets, 0o755);
  const open = factory("secrets", user);
  assert.equal(open.status, 1);
  assert.match(open.stderr, /other users can open .*chmod 700/);
  rmSync(secrets, { recursive: true });
  symlinkSync(logins, secrets);
  assert.match(factory("secrets", user).stderr, /not a link/);

  // A link further up moves the folder just as well.
  const other = home(t);
  symlinkSync(join(user, ".factory"), join(other, ".factory"));
  rmSync(secrets);
  assert.match(factory("secrets", other).stderr, /not a link/);
});
