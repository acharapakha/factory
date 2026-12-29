// Exercise the wrapper in a disposable checkout. The Docker substitute changes
// container and volume state so even a failed command can reveal an unsafe write.
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import {
  chmodSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type TestContext, test } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { detection } from "../../../apps/api/src/bindings/incident-case.ts";
import { type Program, supervise } from "../supervisor.ts";
import "../../../packages/testkit/src/leftovers.ts";

/** Only a script that hangs takes this long. A busy computer needs more than five seconds for some. */
const SCRIPT_MS = 30_000;

function stack(t: TestContext) {
  const dir = mkdtempSync(join(tmpdir(), "stack-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  for (const file of ["stack.sh", "check.sh", "check-compose.ts"]) {
    copyFileSync(join(import.meta.dirname, "..", file), join(dir, file));
  }
  const path = (file: string) => join(dir, file);
  symlinkSync(join(import.meta.dirname, "../maintenance.ts"), path("maintenance.ts"));
  const put = (file: string, value = "") => writeFileSync(path(file), value);
  const has = (file: string) => existsSync(path(file));
  mkdirSync(path(".runtime/blue"), { recursive: true });
  put("blue_db", "blue");
  put("running");
  writeFileSync(
    path("docker"),
    `#!/bin/bash
set -eu
cd "$FIXTURE"
if [[ $1 == compose ]]; then shift; fi
[[ ! -f "fail-$1" ]] || exit 42
case "$1" in
  -f) ! grep -qx 'COMPOSE_PROJECT_NAME=' "\${COMPOSE_ENV_FILES:-.env}" ;;
  config) cat config.json ;;
  info) echo "29.0.0" ;;
  port) echo "127.0.0.1:12345" ;;
  inspect) exit 42 ;;
  up)
    touch running
    if [[ -f incident ]]; then mv incident .factory/incident.json; fi
    if [[ -f block ]]; then exec sleep 15; fi
    [[ ! -f unhealthy ]] ;;
  ps)
    if [[ -f unhealthy ]]; then echo 'temporal|running|0|unhealthy'
    elif [[ "$*" == *Health* ]]; then echo healthy
    elif [[ "$*" == *ExitCode* ]]; then echo '0 exited'
    elif [[ -f running ]]; then echo container; fi ;;
  down)
    rm -f running
    if [[ " $* " == *" --volumes "* ]]; then rm -f blue_db beta_db; fi ;;
  volume)
    if [[ $2 == inspect ]]; then
      cat "\${!#}"
    else
      for v in blue_db blue_other beta_db; do
        if [[ -f $v ]]; then echo "$v"; fi
      done
    fi ;;
  network) if [[ -f attached ]]; then echo blue_data; fi ;;
  *) exit 2 ;;
esac
`,
    { mode: 0o755 },
  );
  const env: NodeJS.ProcessEnv = { ...process.env, HOME: dir, PATH: `${dir}:${process.env.PATH}`, FIXTURE: dir };
  delete env.FACTORY_HOME;
  delete env.COMPOSE_PROJECT_NAME;
  delete env.COMPOSE_FILE;
  delete env.COMPOSE_ENV_FILES;
  const script = path("stack.sh");
  const render = (services: object, volumes: object = { db: { name: "blue_db" } }) =>
    put("config.json", JSON.stringify({ name: "blue", services, volumes }));
  render({ postgres: {} });
  const run = (...args: string[]) => spawnSync(script, args, { env, encoding: "utf8", timeout: SCRIPT_MS });
  return { env, script, run, put, has, render };
}

// Compose removes volumes by name even if another checkout owns them.
test("reset checks every resolved name and existing owner before tearing anything down", (t) => {
  const { run, render, has, put } = stack(t);
  for (const [name, owner] of [
    ["beta_db", "blue"],
    ["blue_other", "beta"],
    ["blue_other", ""],
  ] as const) {
    put(name, owner);
    render({ postgres: {} }, { db: { name: "blue_db" }, other: { name } });
    assert.notEqual(run("reset").status, 0);
    for (const resource of ["running", "blue_db", name, ".runtime/blue"]) assert.ok(has(resource), resource);
  }
});

// An extra publish can expose a service before the first smoke check.
test("up rejects missing and wildcard host IPs before starting containers", (t) => {
  const { run, render, has } = stack(t);
  assert.equal(run("down").status, 0);
  for (const host_ip of [undefined, "0.0.0.0", "::"]) {
    render({ postgres: { ports: [{ host_ip: "127.0.0.1" }, { host_ip, target: 5432, published: "15432" }] } });
    assert.match(run("up").stderr, /127\.0\.0\.1/);
    assert.ok(!has("running"));
  }
});

test("up rejects host networking even without published ports", (t) => {
  const { run, render, has } = stack(t);
  assert.equal(run("down").status, 0);
  render({ postgres: {}, debug: { network_mode: "host" } });
  assert.notEqual(run("up").status, 0);
  assert.ok(!has("running"));
});

// Healthy containers prove nothing if the stack was rendered without its limits.
test("check refuses a drifted config before it looks at containers", (t) => {
  const { run } = stack(t);
  const result = run("check");
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /FAIL {2}compose_config/);
});

// A missing inspection must not give the stack a clean bill of health.
test("check stops when it cannot inspect a live port binding", (t) => {
  const { render, run, put } = stack(t);
  put("check-compose.ts"); // the contract has its own tests
  const names =
    "postgres temporal temporal-ui nats jaeger trace-gate postgres-bootstrap temporal-schema temporal-namespace nats-bootstrap";
  render(Object.fromEntries(names.split(" ").map((service) => [service, {}])));
  assert.match(run("check").stderr, /could not inspect container/);
});

// A failed query is not proof of cleanup. A foreign endpoint can keep a network alive.
test("cleanup fails on listing errors or a surviving project network", (t) => {
  for (const fault of ["attached", "fail-network", "fail-volume", "fail-ps"]) {
    const { run, put, has } = stack(t);
    put(fault);
    assert.notEqual(run(fault === "fail-ps" ? "down" : "reset").status, 0, fault);
    assert.ok(has(".runtime/blue"), fault);
  }
});

// The rendered name can come from an overlay even without a shell override.
test("down preserves data and reset removes only the rendered project's state", (t) => {
  const { run, has, put, render } = stack(t);
  render({ postgres: {} }, { db: { name: "blue_db" }, shared: { name: "shared", external: true } });
  put(".runtime/sibling");
  assert.equal(run("down").status, 0);
  assert.ok(has("blue_db") && has(".runtime/blue"));
  assert.equal(run("reset").status, 0);
  assert.ok(!has("blue_db") && !has(".runtime/blue") && has(".runtime/sibling"));
});

// The smoke test wipes what it made. A variable in a developer's shell must not add a target.
test("the smoke test only ever wipes projects it made itself", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "smoke-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  mkdirSync(join(dir, "deploy/local/test"), { recursive: true });
  const script = join(dir, "deploy/local/test/nats.test.sh");
  copyFileSync(join(import.meta.dirname, "nats.test.sh"), script);
  // Every command fails at once, so the run goes straight to its cleanup.
  for (const tool of ["docker", "pnpm"]) {
    const record = `#!/bin/sh\necho "\${COMPOSE_PROJECT_NAME-unset}" >> "$LOG"\nexit 1\n`;
    writeFileSync(join(dir, tool), record, { mode: 0o755 });
  }
  const inherited = { second: "factory-local", stack_mode: "1", runtime: dir, COMPOSE_PROJECT_NAME: "factory-local" };
  for (const args of [[], ["--stack"]]) {
    const log = join(dir, `log${args.length}`);
    const env = { ...process.env, ...inherited, PATH: `${dir}:${process.env.PATH}`, LOG: log };
    assert.notEqual(spawnSync(script, args, { env, timeout: SCRIPT_MS }).status, 0);
    const targets = readFileSync(log, "utf8").trim().split("\n");
    for (const target of targets) assert.match(target, /^nats-test-[0-9a-f]{16}$/, args.join());
    assert.ok(existsSync(script), "the inherited runtime path was removed");
  }
});

// A parser's crash report would hide Docker's message, which names the fault.
test("unreadable settings end in one line before anything starts or is removed", (t) => {
  // With an env file, the first read of the settings is a different call.
  for (const [command, fault] of [
    ["up", "fail-config"],
    ["reset", "fail-config"],
    ["up", "fail--f"],
    ["reset", "fail--f"],
  ] as const) {
    const { run, has, put } = stack(t);
    if (command === "up") assert.equal(run("down").status, 0);
    if (fault === "fail--f") put(".env");
    put(fault);
    const result = run(command);
    assert.equal(result.status, 1, `${command} ${fault}`);
    assert.equal(result.stderr, "FAIL  stack: Docker Compose can't read the stack's settings. Its message is above.\n");
    assert.equal(has("running"), command === "reset", `${command} ${fault}`);
    assert.ok(has("blue_db") && has(".runtime/blue"), `${command} ${fault}`);
  }
});

// Compose reads the settings without the running service, so only asking the service shows that it is down.
test("a Docker that does not answer ends in one line before anything starts or is removed", (t) => {
  for (const command of ["up", "down", "reset"]) {
    const { run, has, put } = stack(t);
    if (command === "up") assert.equal(run("down").status, 0);
    put("fail-info");
    const result = run(command);
    assert.equal(result.status, 1, command);
    assert.equal(result.stdout, "", command);
    assert.equal(result.stderr, "FAIL  stack: Docker does not answer. Start it (on a Mac: OrbStack) and try again.\n");
    assert.equal(has("running"), command !== "up", command);
    assert.ok(has("blue_db") && has(".runtime/blue"), command);
  }
});

test("a missing docker program is named", (t) => {
  const { env, run, has } = stack(t);
  // Only what the script needs to get this far, so an installed docker stays out of reach.
  const bin = join(env.FIXTURE as string, "bin");
  mkdirSync(bin);
  for (const tool of ["bash", "dirname"]) {
    const found = spawnSync("sh", ["-c", `command -v ${tool}`], { encoding: "utf8" }).stdout.trim();
    symlinkSync(found, join(bin, tool));
  }
  env.PATH = bin;
  const result = run("up");
  assert.equal(result.status, 1);
  assert.equal(result.stderr, "FAIL  stack: the docker program is not installed\n");
  assert.ok(has("running"));
});

// A typo must never wipe the default checkout.
test("reset refuses an explicitly empty project", (t) => {
  const { env, run, has } = stack(t);
  env.COMPOSE_PROJECT_NAME = "";
  assert.notEqual(run("reset").status, 0);
  assert.ok(has("running") && has("blue_db"));
});

test("reset refuses an empty project in COMPOSE_ENV_FILES despite a named overlay", (t) => {
  const { env, run, has, put } = stack(t);
  env.COMPOSE_ENV_FILES = "dev.env";
  put("dev.env", "COMPOSE_PROJECT_NAME=\nCOMPOSE_FILE=compose.yaml:overlay.yaml\n");
  assert.notEqual(run("reset").status, 0);
  assert.ok(has("running") && has("blue_db"));
});

// Operators need the service log that explains a failed wait.
test("failed startup identifies the unhealthy service", (t) => {
  const { run, put } = stack(t);
  put("unhealthy");
  assert.match(run("up").stderr, /pnpm stack:logs temporal/);
});

// Interrupting a wait must leave a stopped, recoverable stack.
test("cancellation removes partial containers and keeps data", async (t) => {
  const { run, env, script, put, has } = stack(t);
  assert.equal(run("down").status, 0);
  put("block");
  const child = spawn(script, ["up"], { env, timeout: SCRIPT_MS });
  const closed = once(child, "close");
  while (!has("running") && child.exitCode === null && !child.signalCode) await delay(20);
  child.kill("SIGINT");
  assert.equal((await closed)[0], 130);
  assert.ok(!has("running") && has("blue_db"));
});

// Docker can stop answering while the factory stops. An undo command that hangs must not keep the factory from ending.
test("an undo command that never ends is killed, and the others still run", { timeout: 20_000 }, async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "undo-"));
  const pids = () => readFileSync(join(dir, "pids"), "utf8").trim().split(" ").map(Number);
  t.after(() => {
    // Only a failed run leaves the command's group behind.
    try {
      process.kill(-(pids()[0] as number), "SIGKILL");
    } catch {
      // It is gone.
    }
    rmSync(dir, { recursive: true, force: true });
  });
  const step = (name: string, undo: string): Program => ({
    name,
    cwd: dir,
    env: { PATH: process.env.PATH ?? "" },
    command: ["sh", "-c", ":"],
    undo: ["sh", "-c", undo],
  });
  const reported: string[] = [];
  const stop = new AbortController();
  await supervise({
    // Undone in the opposite order, so the one that hangs comes first.
    programs: [step("first", "touch undone"), step("stack", 'sleep 60 & echo "$$ $!" > pids; wait')],
    signal: stop.signal,
    report: (line) => reported.push(line),
    onReady: () => stop.abort(),
    undoWithinMs: 1000,
  });
  assert.ok(reported.includes("stack could not be undone: it was not done in 1 s"), reported.join("\n"));
  assert.ok(existsSync(join(dir, "undone")));
  const started = pids();
  assert.equal(started.length, 2);
  const gone = () => {
    for (const pid of started) assert.throws(() => process.kill(pid, 0), { code: "ESRCH" });
  };
  // What the killed command started is gone once its new parent has collected it.
  for (let tries = 0; tries < 100; tries += 1)
    try {
      gone();
      break;
    } catch {
      await delay(20);
    }
  gone();
});

test("a direct stack start also respects an open incident", (t) => {
  const { env, run, put, has } = stack(t);
  assert.equal(run("down").status, 0);
  mkdirSync(join(env.HOME ?? "", ".factory/maintenance"), { recursive: true });
  put(".factory/maintenance/register.json", JSON.stringify({ incident: "open" }));
  assert.match(run("up").stderr, /incident register/);
  assert.ok(!has("running"));
});

test("a direct stack start checks the complete private register", (t) => {
  const { env, run, put, has } = stack(t);
  assert.equal(run("down").status, 0);
  const root = join(env.HOME ?? "", ".factory");
  mkdirSync(root, { mode: 0o700 });
  const path = join(root, "incident.json");
  writeFileSync(path, '{"incident":"clear"}', { mode: 0o600 });
  assert.match(run("up").stderr, /incident register/);
  put(".factory/incident.json", JSON.stringify({ installation: randomUUID(), generation: 0, incident: "clear" }));
  chmodSync(path, 0o644);
  assert.match(run("up").stderr, /incident register/);
  assert.ok(!has("running"));
  chmodSync(path, 0o600);
  assert.equal(run("up").status, 0);
});

for (const unhealthy of [false, true]) {
  test(`an incident during a ${unhealthy ? "failed" : "successful"} Compose start takes the stack down`, (t) => {
    const { env, run, put, has } = stack(t);
    mkdirSync(join(env.HOME ?? "", ".factory"), { mode: 0o700 });
    if (unhealthy) put("unhealthy");
    const current = detection([randomUUID(), randomUUID(), "empty"], randomUUID());
    put("incident", JSON.stringify({ installation: randomUUID(), generation: 0, incident: "open", cases: [current] }));
    chmodSync(join(env.HOME ?? "", "incident"), 0o600);
    const result = run("up");
    assert.ok(!has("running") && has("blue_db"));
    assert.equal(result.status, 1);
    assert.match(result.stderr, /incident register/);
  });
}
