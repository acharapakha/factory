// Exercise the wrapper in a disposable checkout. The Docker substitute changes
// container and volume state so even a failed command can reveal an unsafe write.
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { once } from "node:events";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type TestContext, test } from "node:test";
import { setTimeout as delay } from "node:timers/promises";

function stack(t: TestContext) {
  const dir = mkdtempSync(join(tmpdir(), "stack-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  for (const file of ["stack.sh", "check.sh"]) {
    copyFileSync(join(import.meta.dirname, "..", file), join(dir, file));
  }
  const path = (file: string) => join(dir, file);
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
  config) cat config.json ;;
  port) echo "127.0.0.1:12345" ;;
  inspect) exit 42 ;;
  up)
    touch running
    if [[ " $* " == *" migrate "* ]]; then
      [[ "$*" != *--wait* ]] || exit 1
      touch migrated
    fi
    if [[ -f block ]]; then exec sleep 15; fi
    [[ ! -f unhealthy ]] ;;
  ps)
    if [[ -f unhealthy ]]; then echo 'temporal|running|0|unhealthy'
    elif [[ "$*" == *Health* ]]; then echo healthy
    elif [[ "$*" == *migrate* && -f failed-job ]]; then echo '1 exited'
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
  const env: NodeJS.ProcessEnv = { ...process.env, PATH: `${dir}:${process.env.PATH}`, FIXTURE: dir };
  delete env.COMPOSE_PROJECT_NAME;
  delete env.COMPOSE_FILE;
  const script = path("stack.sh");
  const render = (services: object, volumes: object = { db: { name: "blue_db" } }) =>
    put("config.json", JSON.stringify({ name: "blue", services, volumes }));
  render({ postgres: {} });
  const run = (...args: string[]) => spawnSync(script, args, { env, encoding: "utf8", timeout: 5000 });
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

// A missing inspection must not give the stack a clean bill of health.
test("check stops when it cannot inspect a live port binding", (t) => {
  const { render, run } = stack(t);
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

// No dependent starts or waits for this job. It must not reach orchestration.
test("up runs standalone migrate only on data", (t) => {
  const { run, render, has, put } = stack(t);
  render({ postgres: {}, migrate: { networks: { data: null, orchestration: null } } });
  assert.notEqual(run("up").status, 0);
  assert.ok(!has("migrated"));
  render({ postgres: {}, migrate: { networks: { data: null } } });
  const result = run("up");
  assert.equal(result.status, 0, result.stderr);
  assert.ok(has("migrated"));
  put("failed-job");
  assert.match(run("up").stderr, /pnpm stack:logs migrate/);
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

// A typo must never wipe the default checkout.
test("reset refuses an explicitly empty project", (t) => {
  const { env, run, has } = stack(t);
  env.COMPOSE_PROJECT_NAME = "";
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
  const child = spawn(script, ["up"], { env, timeout: 5000 });
  const closed = once(child, "close");
  while (!has("running") && child.exitCode === null && !child.signalCode) await delay(20);
  child.kill("SIGINT");
  assert.equal((await closed)[0], 130);
  assert.ok(!has("running") && has("blue_db"));
});
