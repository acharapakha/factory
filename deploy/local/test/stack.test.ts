// Exercise the wrapper in a disposable checkout. The Docker substitute changes
// container and volume state so even a failed command can reveal an unsafe write.
import { expect, onTestFinished, test } from "bun:test";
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
import { setTimeout as delay } from "node:timers/promises";
import { detection } from "../../../apps/api/src/bindings/incident-case.ts";
import { type Program, supervise } from "../supervisor.ts";
import "../../../packages/testkit/src/leftovers.ts";

/** Only a script that hangs takes this long. A busy computer needs more than five seconds for some. */
const SCRIPT_MS = 30_000;

function stack() {
  const dir = mkdtempSync(join(tmpdir(), "stack-"));
  onTestFinished(() => rmSync(dir, { recursive: true, force: true }));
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
test("reset checks every resolved name and existing owner before tearing anything down", () => {
  const { run, render, has, put } = stack();
  for (const [name, owner] of [
    ["beta_db", "blue"],
    ["blue_other", "beta"],
    ["blue_other", ""],
  ] as const) {
    put(name, owner);
    render({ postgres: {} }, { db: { name: "blue_db" }, other: { name } });
    expect(run("reset").status).not.toBe(0);
    for (const resource of ["running", "blue_db", name, ".runtime/blue"]) expect(has(resource), resource).toBeTruthy();
  }
});

// An extra publish can expose a service before the first smoke check.
test("up rejects missing and wildcard host IPs before starting containers", () => {
  const { run, render, has } = stack();
  expect(run("down").status).toBe(0);
  for (const host_ip of [undefined, "0.0.0.0", "::"]) {
    render({ postgres: { ports: [{ host_ip: "127.0.0.1" }, { host_ip, target: 5432, published: "15432" }] } });
    expect(run("up").stderr).toMatch(/127\.0\.0\.1/);
    expect(!has("running")).toBeTruthy();
  }
});

test("up rejects host networking even without published ports", () => {
  const { run, render, has } = stack();
  expect(run("down").status).toBe(0);
  render({ postgres: {}, debug: { network_mode: "host" } });
  expect(run("up").status).not.toBe(0);
  expect(!has("running")).toBeTruthy();
});

// Healthy containers prove nothing if the stack was rendered without its limits.
test("check refuses a drifted config before it looks at containers", () => {
  const { run } = stack();
  const result = run("check");
  expect(result.status).not.toBe(0);
  expect(result.stderr).toMatch(/FAIL {2}compose_config/);
});

// A missing inspection must not give the stack a clean bill of health.
test("check stops when it cannot inspect a live port binding", () => {
  const { render, run, put } = stack();
  put("check-compose.ts"); // the contract has its own tests
  const names =
    "postgres temporal temporal-ui nats jaeger trace-gate postgres-bootstrap temporal-schema temporal-namespace nats-bootstrap";
  render(Object.fromEntries(names.split(" ").map((service) => [service, {}])));
  expect(run("check").stderr).toMatch(/could not inspect container/);
});

// A failed query is not proof of cleanup. A foreign endpoint can keep a network alive.
test("cleanup fails on listing errors or a surviving project network", () => {
  for (const fault of ["attached", "fail-network", "fail-volume", "fail-ps"]) {
    const { run, put, has } = stack();
    put(fault);
    expect(run(fault === "fail-ps" ? "down" : "reset").status, fault).not.toBe(0);
    expect(has(".runtime/blue"), fault).toBeTruthy();
  }
});

// The rendered name can come from an overlay even without a shell override.
test("down preserves data and reset removes only the rendered project's state", () => {
  const { run, has, put, render } = stack();
  render({ postgres: {} }, { db: { name: "blue_db" }, shared: { name: "shared", external: true } });
  put(".runtime/sibling");
  expect(run("down").status).toBe(0);
  expect(has("blue_db") && has(".runtime/blue")).toBeTruthy();
  expect(run("reset").status).toBe(0);
  expect(!has("blue_db") && !has(".runtime/blue") && has(".runtime/sibling")).toBeTruthy();
});

// The smoke test wipes what it made. A variable in a developer's shell must not add a target.
test("the smoke test only ever wipes projects it made itself", () => {
  const dir = mkdtempSync(join(tmpdir(), "smoke-"));
  onTestFinished(() => rmSync(dir, { recursive: true, force: true }));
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
    expect(spawnSync(script, args, { env, timeout: SCRIPT_MS }).status).not.toBe(0);
    const targets = readFileSync(log, "utf8").trim().split("\n");
    for (const target of targets) expect(target, args.join()).toMatch(/^nats-test-[0-9a-f]{16}$/);
    expect(existsSync(script), "the inherited runtime path was removed").toBeTruthy();
  }
});

// A parser's crash report would hide Docker's message, which names the fault.
test("unreadable settings end in one line before anything starts or is removed", () => {
  // With an env file, the first read of the settings is a different call.
  for (const [command, fault] of [
    ["up", "fail-config"],
    ["reset", "fail-config"],
    ["up", "fail--f"],
    ["reset", "fail--f"],
  ] as const) {
    const { run, has, put } = stack();
    if (command === "up") expect(run("down").status).toBe(0);
    if (fault === "fail--f") put(".env");
    put(fault);
    const result = run(command);
    expect(result.status, `${command} ${fault}`).toBe(1);
    expect(result.stderr).toBe("FAIL  stack: Docker Compose can't read the stack's settings. Its message is above.\n");
    expect(has("running"), `${command} ${fault}`).toBe(command === "reset");
    expect(has("blue_db") && has(".runtime/blue"), `${command} ${fault}`).toBeTruthy();
  }
});

// Compose reads the settings without the running service, so only asking the service shows that it is down.
test("a Docker that does not answer ends in one line before anything starts or is removed", () => {
  for (const command of ["up", "down", "reset"]) {
    const { run, has, put } = stack();
    if (command === "up") expect(run("down").status).toBe(0);
    put("fail-info");
    const result = run(command);
    expect(result.status, command).toBe(1);
    expect(result.stdout, command).toBe("");
    expect(result.stderr).toBe("FAIL  stack: Docker does not answer. Start it (on a Mac: OrbStack) and try again.\n");
    expect(has("running"), command).toBe(command !== "up");
    expect(has("blue_db") && has(".runtime/blue"), command).toBeTruthy();
  }
});

test("a missing docker program is named", () => {
  const { env, run, has } = stack();
  // Only what the script needs to get this far, so an installed docker stays out of reach.
  const bin = join(env.FIXTURE as string, "bin");
  mkdirSync(bin);
  for (const tool of ["bash", "dirname"]) {
    const found = spawnSync("sh", ["-c", `command -v ${tool}`], { encoding: "utf8" }).stdout.trim();
    symlinkSync(found, join(bin, tool));
  }
  env.PATH = bin;
  const result = run("up");
  expect(result.status).toBe(1);
  expect(result.stderr).toBe("FAIL  stack: the docker program is not installed\n");
  expect(has("running")).toBeTruthy();
});

// A typo must never wipe the default checkout.
test("reset refuses an explicitly empty project", () => {
  const { env, run, has } = stack();
  env.COMPOSE_PROJECT_NAME = "";
  expect(run("reset").status).not.toBe(0);
  expect(has("running") && has("blue_db")).toBeTruthy();
});

test("reset refuses an empty project in COMPOSE_ENV_FILES despite a named overlay", () => {
  const { env, run, has, put } = stack();
  env.COMPOSE_ENV_FILES = "dev.env";
  put("dev.env", "COMPOSE_PROJECT_NAME=\nCOMPOSE_FILE=compose.yaml:overlay.yaml\n");
  expect(run("reset").status).not.toBe(0);
  expect(has("running") && has("blue_db")).toBeTruthy();
});

// Operators need the service log that explains a failed wait.
test("failed startup identifies the unhealthy service", () => {
  const { run, put } = stack();
  put("unhealthy");
  expect(run("up").stderr).toMatch(/pnpm stack:logs temporal/);
});

// Interrupting a wait must leave a stopped, recoverable stack.
test("cancellation removes partial containers and keeps data", async () => {
  const { run, env, script, put, has } = stack();
  expect(run("down").status).toBe(0);
  put("block");
  const child = spawn(script, ["up"], { env, timeout: SCRIPT_MS });
  const closed = once(child, "close");
  while (!has("running") && child.exitCode === null && !child.signalCode) await delay(20);
  child.kill("SIGINT");
  expect((await closed)[0]).toBe(130);
  expect(!has("running") && has("blue_db")).toBeTruthy();
});

// Docker can stop answering while the factory stops. An undo command that hangs must not keep the factory from ending.
test("an undo command that never ends is killed, and the others still run", async () => {
  const dir = mkdtempSync(join(tmpdir(), "undo-"));
  const pids = () => readFileSync(join(dir, "pids"), "utf8").trim().split(" ").map(Number);
  onTestFinished(() => {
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
  expect(reported.includes("stack could not be undone: it was not done in 1 s"), reported.join("\n")).toBeTruthy();
  expect(existsSync(join(dir, "undone"))).toBeTruthy();
  const started = pids();
  expect(started.length).toBe(2);
  const gone = () => {
    for (const pid of started) expect(() => process.kill(pid, 0)).toThrow(expect.objectContaining({ code: "ESRCH" }));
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
}, 20_000);

test("a direct stack start also respects an open incident", () => {
  const { env, run, put, has } = stack();
  expect(run("down").status).toBe(0);
  mkdirSync(join(env.HOME ?? "", ".factory/maintenance"), { recursive: true });
  put(".factory/maintenance/register.json", JSON.stringify({ incident: "open" }));
  expect(run("up").stderr).toMatch(/incident register/);
  expect(!has("running")).toBeTruthy();
});

test("a direct stack start checks the complete private register", () => {
  const { env, run, put, has } = stack();
  expect(run("down").status).toBe(0);
  const root = join(env.HOME ?? "", ".factory");
  mkdirSync(root, { mode: 0o700 });
  const path = join(root, "incident.json");
  writeFileSync(path, '{"incident":"clear"}', { mode: 0o600 });
  expect(run("up").stderr).toMatch(/incident register/);
  put(".factory/incident.json", JSON.stringify({ installation: randomUUID(), generation: 0, incident: "clear" }));
  chmodSync(path, 0o644);
  expect(run("up").stderr).toMatch(/incident register/);
  expect(!has("running")).toBeTruthy();
  chmodSync(path, 0o600);
  expect(run("up").status).toBe(0);
});

for (const unhealthy of [false, true]) {
  test(`an incident during a ${unhealthy ? "failed" : "successful"} Compose start takes the stack down`, () => {
    const { env, run, put, has } = stack();
    mkdirSync(join(env.HOME ?? "", ".factory"), { mode: 0o700 });
    if (unhealthy) put("unhealthy");
    const current = detection([randomUUID(), randomUUID(), "empty"], randomUUID());
    put("incident", JSON.stringify({ installation: randomUUID(), generation: 0, incident: "open", cases: [current] }));
    chmodSync(join(env.HOME ?? "", "incident"), 0o600);
    const result = run("up");
    expect(!has("running") && has("blue_db")).toBeTruthy();
    expect(result.status).toBe(1);
    expect(result.stderr).toMatch(/incident register/);
  });
}
