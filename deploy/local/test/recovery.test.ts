// The start after an outage: the real launcher in a disposable checkout, with small programs in place of the real ones.
import assert from "node:assert/strict";
import { execFileSync, spawn, spawnSync } from "node:child_process";
import { once } from "node:events";
import {
  chmodSync,
  copyFileSync,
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
import { dirname, join } from "node:path";
import { type TestContext, test } from "node:test";
import { parseHostSettings, parseRunnerConfig } from "../../../apps/runner/src/bindings/runner.ts";
import { places } from "../factory.ts";

const repository = realpathSync(join(import.meta.dirname, "../../.."));
const PROJECT = "11111111-aaaa-4111-8111-111111111111";
const id = (n: number) => PROJECT.slice(0, -1) + n;
const IMAGE = `sandbox-base@sha256:${"a".repeat(64)}`;
const config = execFileSync("docker", ["compose", "-f", "deploy/local/compose.yaml", "config", "--format", "json"], {
  cwd: repository,
  encoding: "utf8",
});

// A disposable checkout runs the real launcher and supervisor. Only the programs they call are stand-ins.
function recoveryHome(t: TestContext) {
  const user = realpathSync(mkdtempSync(join(tmpdir(), "factory-recovery-")));
  t.after(() => rmSync(user, { recursive: true, force: true }));
  const at = places(join(user, ".factory"));
  const root = join(user, "checkout");
  const file = (name: string) => {
    const path = join(root, name);
    mkdirSync(dirname(path), { recursive: true });
    return path;
  };
  const put = (name: string, text: string) => writeFileSync(file(name), text, { mode: 0o700 });
  const putJson = (name: string, value: unknown) => put(name, JSON.stringify(value));
  for (const name of ["factory.ts", "recovery.ts", "supervisor.ts", "launch.ts", "projects.ts"])
    copyFileSync(join(import.meta.dirname, "..", name), file(`deploy/local/${name}`));
  for (const path of [
    "packages/features",
    "packages/contracts",
    "packages/domain",
    "packages/platform/temporal/src/routes.ts",
    "packages/platform/packs",
  ])
    symlinkSync(join(repository, path), file(path));
  put("packages/platform/scan/scripts/fetch-gitleaks.ts", 'console.log("/scanner")');
  put(
    "packages/platform/temporal/src/inspection.ts",
    `
    import { readFileSync } from "node:fs";
    export async function inspectTemporal(address, requests) {
      const states = JSON.parse(readFileSync("temporal", "utf8"));
      return requests.map(({projectId, routes}) => {
        const namespace = "proj-" + projectId;
        if (states[namespace]) return {projectId, namespace, state: states[namespace]};
        return {projectId, namespace, state: "registered", running: states.running ?? [], workflows: routes.map(route => {
          const [kind, id] = route.workflowId.split("/");
          const state = states[route.workflowId] ?? "missing";
          const type = kind === "wi" ? "WorkItemWorkflow" : "session.RunWorkflow.v1";
          return {route, target: {kind: kind === "wi" ? "work_item" : "run", id},
            presence: {state, status: states.status ?? "RUNNING", type, taskQueue: "control"}};
        })};
      });
    }`,
  );
  put(
    "apps/migrate/src/main.ts",
    `
    import { readFileSync, existsSync, renameSync, appendFileSync } from "node:fs";
    appendFileSync("calls", (process.argv[2] ?? "migrate") + "\\n");
    if (process.argv[2] === "inventory") {
      console.log(readFileSync("inventory", "utf8"));
      if (existsSync("next")) renameSync("next", "inventory");
      if (existsSync("fail")) { console.error(readFileSync("fail", "utf8")); renameSync("fail", "failed"); process.exitCode = 1; }
    }`,
  );
  const ready = (line: string) => `console.log('${line}'); setInterval(() => {}, 1000);`;
  put(
    "apps/api/src/main.ts",
    `
    import { appendFileSync, readFileSync, writeFileSync, existsSync } from "node:fs";
    const [, , command, verb] = process.argv;
    const env = process.env;
    if (command) {
      appendFileSync(process.env.HOME + "/checkout/calls", command + " " + verb + "\\n");
      if (verb === "inventory") {
        if (!env.FACTORY_TOKEN || !env.PGHOST || !env.FACTORY_LOGIN_ROOT) process.exit(1);
        console.log(readFileSync("inventory", "utf8"));
      } else {
        if (verb === "setup" && existsSync("fail-" + env.FACTORY_PROJECTS)) process.exit(1);
        console.log(verb === "list" ? "[]" : "ok");
      }
    } else {
      const current = () => JSON.parse(readFileSync(env.FACTORY_READINESS_FILE));
      writeFileSync("api", JSON.stringify({env, initial: current()}));
      process.on("SIGTERM", () => { writeFileSync("stop", JSON.stringify(current())); process.exit(); });
      ${ready("Listening on loopback")}
    }`,
  );
  put("apps/web/src/main.ts", ready("Board ready: loopback"));
  put("apps/worker/src/main.ts", ready("Worker ready here"));
  put("apps/runner/src/main.ts", 'console.log("No agent"); process.exitCode = 75');
  put("deploy/local/stack.sh", '#!/bin/sh\necho stack-"$1" >> calls\n');
  put("bin/claude", "");
  put("bin/gh", "");
  put(
    "bin/git",
    `#!/bin/sh
cd "$HOME/checkout" || exit 1
case "$*" in
  *rev-parse*) cat head ;;
  *diff*) if test -f dirty; then cat dirty; fi ;;
  *ls-files*) if test -f new; then printf 'new\\0'; fi ;;
esac`,
  );
  put("head", "a".repeat(40));
  put("bin/ps", "#!/bin/sh\necho today\n");
  put("config", config);
  const compose = JSON.parse(config);
  const volumes = Object.values<{ name: string }>(compose.volumes).map(({ name }) => ({
    Name: name,
    CreatedAt: "yesterday",
    Labels: { "com.docker.compose.project": compose.name },
  }));
  const containers = Object.keys(compose.services)
    .filter((name) => compose.services[name].healthcheck)
    .map((name) => {
      const { image, networks, ports = [] } = compose.services[name];
      const mode = networks ? compose.networks[Object.keys(networks)[0] ?? ""].name : "container:jaeger";
      return {
        Id: name === "postgres" ? "db" : name,
        Config: {
          Image: image,
          Labels: { "com.docker.compose.service": name, "com.docker.compose.project": compose.name },
        },
        State: { Running: true, Health: { Status: "healthy" } },
        HostConfig: { NetworkMode: mode },
        NetworkSettings: {
          Ports: Object.fromEntries(
            ports.map(({ target, published }: { target: number; published: string }) => [
              `${target}/tcp`,
              [{ HostIp: "127.0.0.1", HostPort: published }],
            ]),
          ),
        },
        Mounts: [{ Destination: "/var/lib/postgresql", Name: compose.volumes["postgres-data"].name }],
      };
    });
  const healthy = containers
    .map(({ Config }) => JSON.stringify({ Service: Config.Labels["com.docker.compose.service"], Health: "healthy" }))
    .join("\n");
  putJson("containers", containers);
  putJson("volumes", volumes);
  put(
    "bin/docker",
    `#!/bin/sh
cd "$HOME/checkout" || exit 1
echo "$*" >> calls
case "$*" in
  "compose config "*) cat config ;;
  "compose ps -q postgres") echo db ;;
  "compose ps -q") echo '${containers.map(({ Id }) => Id).join("\n")}' ;;
  "ps -aq "*) if test -f noProxyInfo; then exit 1; fi ;;
  "ps -q --no-trunc --filter volume="*) if test -f mounted; then cat mounted; else echo db; fi ;;
  "compose up "*) echo db > mounted
    if test -f changed; then mv changed config; fi
    if test -f edit; then mv edit dirty; fi ;;
  "compose stop "*) : > mounted ;;
  "compose ps "*) if test -f partial; then cat partial; fi ;;
  "context inspect "*) echo unix:///socket ;;
  "volume inspect "*) cat volumes ;;
  "inspect --format "*) echo '${compose.volumes["postgres-data"].name}' ;;
  "inspect "*) cat containers ;;
  "run "*) echo '"runs":'; exec sleep 60 ;;
esac
`,
  );
  const env = {
    PATH: `${root}/bin:/bin:/usr/bin`,
    HOME: user,
    FACTORY_SANDBOX_IMAGE: IMAGE,
    FACTORY_LINEAR_PLUGIN: "/plugin",
    FACTORY_PORT: "29560",
    FACTORY_ALLOWED_HOSTS: "legacy.example.org",
  };
  const command = (verb: string) => [file("deploy/local/factory.ts"), verb];
  const run = (verb: string) =>
    spawnSync(process.execPath, command(verb), { cwd: root, env, encoding: "utf8", timeout: 15_000 });
  assert.equal(run("secrets").status, 0);
  writeFileSync(join(at.runner, "account"), "owner@example.com", { mode: 0o600 });
  const projectFile = (n: number, change = (text: string) => text) => {
    const folder = join(at.home, "projects");
    if (n !== 1 && !existsSync(folder)) mkdirSync(folder, { mode: 0o700 });
    const text = readFileSync(join(repository, "deploy/local/project.example.yaml"), "utf8")
      .replace("<uuid>", id(n))
      .replace(/<a model[^>]*>/, "claude-test")
      .replaceAll(/<account[^>]*>/g, "octo")
      .replace("<owner>:<repository>", `octo:repo${n}`)
      .replace("<organization ID>:<organization name>", "org:address")
      .replace("<team ID>", `team${n}`);
    writeFileSync(n === 1 ? join(at.home, "project.yaml") : join(folder, `repo${n}.yaml`), change(text), {
      mode: 0o600,
    });
  };
  projectFile(1);
  const project = {
    projectId: PROJECT,
    lifecycle: "active",
    endedItemIds: [],
    endedRunIds: [],
    intakes: [],
    items: [],
    runs: [],
    deliveries: [],
    approvals: [],
    turns: [],
    effects: [],
  };
  const snapshot = (changes: object) => ({ state: "complete", projects: [{ ...project, ...changes }] });
  putJson("inventory", snapshot({}));
  putJson("temporal", {});
  async function start(verb: string, crash = false) {
    put("calls", "");
    const child = spawn(process.execPath, command(verb), { cwd: root, env, timeout: 15_000 });
    let text = "";
    child.stderr.on("data", (chunk) => {
      text += chunk;
    });
    child.stdout.on("data", (chunk) => {
      text += chunk;
      if (String(chunk).includes("The factory runs")) {
        put("admission", readFileSync(join(at.home, "readiness.json"), "utf8"));
        if (crash) put("crash", "");
        else child.kill("SIGINT");
      }
      if (crash && !existsSync(file("last")) && String(chunk).includes("partner stopped")) {
        put("survivors", readFileSync(join(at.home, "readiness.json"), "utf8"));
        put("last", "");
      }
    });
    const [code] = await once(child, "close");
    assert.equal(code, crash ? 1 : 0, text);
    assert.match(text, /The factory runs/);
    return { text, calls: readFileSync(file("calls"), "utf8") };
  }
  const check = () =>
    spawnSync(process.execPath, [file("deploy/local/recovery.ts")], {
      cwd: root,
      env: { ...env, FACTORY_PROJECTS: PROJECT },
      encoding: "utf8",
      timeout: 15_000,
    });
  const read = (name: string) => JSON.parse(readFileSync(file(name), "utf8"));
  return { at, run, start, check, put, putJson, snapshot, volumes, containers, healthy, compose, projectFile, read };
}

// Why: an ordinary start can change open work. A recovery must wait for Postgres, skip setup and let the
// relay deliver owner commands even if the runner has no agent.
test("resume checks the saved installation and starts only the existing services in order", async (t) => {
  const { at, start, put, putJson, run, volumes } = recoveryHome(t);
  assert.match(run("resume").stderr, /No readable record/);
  const setup = await start("up");
  assert.match(setup.calls, /migrate\nproject inventory\nproject setup/);
  const key = () => readFileSync(join(at.runner, "key"), "utf8");
  const first = key();
  const record = join(at.home, "installation.json");
  assert.equal(statSync(record).mode & 0o777, 0o600);
  assert.equal(JSON.parse(readFileSync(record, "utf8")).commit, "a".repeat(40));
  const previous = (since: string) =>
    writeFileSync(at.running, JSON.stringify([{ name: "API", pid: process.pid, since }]));
  previous("");
  assert.match(run("resume").stderr, /Cannot identify a process/);
  previous("today");
  assert.match(run("resume").stderr, /earlier start still runs/);
  previous("yesterday");
  put("mounted", "");
  put("head", "b".repeat(40));
  assert.match(run("resume").stderr, /differ from the last successful setup/);
  put("head", "a".repeat(40));
  put("mounted", "other");
  assert.match(run("resume").stderr, /Another container/);
  put("mounted", "");
  putJson("volumes", []);
  assert.match(run("resume").stderr, /Missing or foreign volume/);
  putJson(
    "volumes",
    volumes.map((v) => ({ ...v, CreatedAt: "today" })),
  );
  assert.match(run("resume").stderr, /differ from the last successful setup/);
  putJson("volumes", volumes);
  putJson("partial", { Service: "postgres", Health: "healthy" });
  const advice = run("resume").stderr;
  assert.match(advice, /runs only in part.*pnpm stack:down.*resume/s);
  assert.doesNotMatch(advice, /stack:up/);
  put("partial", "");
  assert.equal(key(), first);
  const { calls, text } = await start("resume");
  assert.notEqual(key(), first);
  assert.doesNotMatch(calls, /stack-up|bootstrap|schema|namespace|migrate|project setup/);
  assert.equal(calls.match(/login create/g)?.length, 1, "only the board needs a login");
  assert.match(calls, /run --pull=never /);
  const phases = calls.split("\n").filter((line) => line.startsWith("compose up"));
  assert.equal(phases.length, 4);
  for (const phase of phases) assert.match(phase, /--no-deps --no-build --pull never --wait /);
  assert.match(phases.join("\n"), / postgres\n.* temporal\n.* temporal-ui nats jaeger\n.* trace-gate$/);
  assert.match(
    text,
    /Recovery check: consistent.*Starting runner.*No agent.*Starting worker.*The factory runs without its runner/s,
  );
  put("apps/worker/src/main.ts", "process.exitCode = 75");
  assert.match((await start("resume")).text, /The factory runs without its runner and worker/);
});

// Why: even a plausible answer is incomplete if the inspection failed. The owner can still see the board.
test("a failed check leaves owner access and withholds the runner and worker", async (t) => {
  const { start, put, putJson, read } = recoveryHome(t);
  await start("up");
  put("mounted", "");
  put("fail", "Database inventory stopped. The database schema is newer than this build.");
  const { text } = await start("resume");
  assert.match(text, /Waiting: .*schema is newer.*Recovery check: incomplete.*Starting API.*Starting board/s);
  assert.match(text, /The factory runs without its proxy, runner and worker/);
  for (const key of ["FACTORY_RUNNER_PORT", "FACTORY_MCP_PORT"]) assert.equal(read("api").env[key], undefined);
  assert.doesNotMatch(text, /Starting (runner|worker)/);
  putJson("temporal", { [`proj-${PROJECT}`]: "missing_namespace" });
  const missing = await start("resume");
  assert.match(missing.text, /namespace .* is missing.*divergent/s);
  assert.doesNotMatch(missing.text, /Starting (runner|worker)/);
});

// Why: a missing history is expected only for a matching start still in the relay. Losing a later
// namespace must not hide an earlier contradiction, even with no API running.
test("the local report distinguishes pending starts, lost histories and unread projects", async (t) => {
  const { start, put, putJson, snapshot, run } = recoveryHome(t);
  await start("up");
  const delivery = {
    id: "d",
    kind: "dispatch",
    state: "pending",
    target: "x",
    contract: "urn:factory:pipeline:BoundIntakeSignal:1",
  };
  const intake = { intakes: [{ intakeId: "new", itemId: "x" }], deliveries: [delivery] };
  putJson("inventory", snapshot(intake));
  const pending = run("recovery");
  assert.equal(pending.status, 0, pending.stderr);
  assert.match(pending.stdout, /wi\/x awaits its start from the relay/);
  const other = "22222222-bbbb-4222-8222-222222222222";
  const lost = snapshot({
    ...intake,
    runs: [{ runId: "x", phase: "requested", revision: 1 }],
    items: [{ itemId: "ended", revision: 2 }],
    deliveries: [delivery, { ...delivery, id: "lost", state: "dead" }],
  });
  putJson("inventory", lost);
  putJson("temporal", { "wi/ended": "closed" });
  put("mounted", "");
  const resumed = await start("resume");
  assert.match(resumed.text, /run\/x is missing.*Starting worker/s);
  put("mounted", "db");
  const divergent = run("recovery");
  assert.equal(divergent.status, 1);
  assert.match(divergent.stdout, /dispatch lost .* is dead.*wi\/ended is closed.*run\/x is missing.*divergent/s);
  putJson("inventory", { ...lost, state: "incomplete", unread: [{ projectId: other, reason: "read_failed" }] });
  const incomplete = run("recovery");
  assert.equal(incomplete.status, 1);
  assert.match(incomplete.stdout, new RegExp(`${other} database read_failed.*run/x is missing.*incomplete`, "s"));
});

// Why: the item can end between the database and Temporal answers. Don't send the owner after a settled item.
test("the report checks a moving revision again", async (t) => {
  const { start, putJson, snapshot, run } = recoveryHome(t);
  await start("up");
  putJson("inventory", snapshot({ items: [{ itemId: "moving", revision: 1 }] }));
  putJson("next", snapshot({}));
  const checked = run("recovery");
  assert.equal(checked.status, 0, checked.stdout);
  assert.doesNotMatch(checked.stdout, /moving/);
});

// A backup container or a reused PID must not take ordinary startup away from an existing installation.
test("up tolerates extra services and uncertain processes and forgets a stale setup", async (t) => {
  const { at, start, run, healthy, put } = recoveryHome(t);
  await start("up");
  const record = join(at.home, "installation.json");
  assert.ok(existsSync(record));
  put("partial", `${healthy}\n{"Service":"backup"}`);
  assert.match(run("resume").stderr, /stack:down/);
  put("noProxyInfo", "");
  writeFileSync(at.running, JSON.stringify([{ name: "API", pid: process.pid }]));
  const refusal = run("resume").stderr;
  assert.ok(refusal.includes(at.running) && refusal.includes(String(process.pid)));
  assert.match(refusal, /Docker cannot check/);
  put("mounted", "db\nbackup");
  const { text, calls } = await start("up");
  assert.doesNotMatch(calls, /stack-up/);
  assert.match(text, /Warning: .*resume/);
  assert.equal(existsSync(record), false);
});

// A different checkout or compose file can arrive while setup or stack startup is running.
test("setup and resume recheck the checkout and stack after the slow steps", async (t) => {
  const { start, put, run } = recoveryHome(t);
  // Keep the short build name unchanged.
  put("deploy/local/stack.sh", `#!/bin/sh\necho ${"a".repeat(12)}${"b".repeat(28)} > head\n`);
  assert.match((await start("up")).text, /Warning: .*resume/);
  await start("up");
  put("mounted", "");
  put("edit", "tracked change");
  assert.match(run("resume").stderr, /changed during startup/);
  put("dirty", "");
  put("changed", JSON.stringify({ ...JSON.parse(config), name: "different" }));
  assert.match(run("resume").stderr, /changed during startup/);
  put("config", config);
  put("new", "untracked change");
  assert.match(run("resume").stderr, /differ from the last successful setup/);
});

// A saved configuration is insufficient if a different container can answer on the expected port.
test("resume and the local report verify the running services before trusting their answers", async (t) => {
  const { run, start, put, putJson, healthy, containers } = recoveryHome(t);
  assert.match(run("recovery").stderr, /No readable record/);
  put("partial", healthy);
  put("apps/runner/src/main.ts", 'console.log("Runner ready here"); setInterval(() => {}, 1000)');
  await start("up");
  const { text, calls } = await start("resume");
  assert.doesNotMatch(calls, /compose (up|stop)/);
  assert.equal(calls.match(/^inspect /gm)?.length, 1);
  assert.match(text, /Runner ready here.*Starting worker.*The factory runs\./s);
  const temporal = containers.find((c) => c.Id === "temporal");
  assert.ok(temporal);
  const drift = (change: object) =>
    putJson(
      "containers",
      containers.map((c) => (c === temporal ? { ...c, ...change } : c)),
    );
  for (const [HostIp, HostPort] of [
    ["0.0.0.0", "7233"],
    ["127.0.0.1", "7234"],
  ]) {
    drift({ NetworkSettings: { Ports: { "7233/tcp": [{ HostIp, HostPort }] } } });
    assert.match(run("recovery").stderr, /temporal.*port/);
  }
  drift({ Config: { ...temporal.Config, Image: IMAGE } });
  assert.match(run("resume").stderr, /temporal.*image/);
  drift({ HostConfig: { NetworkMode: "host" } });
  assert.match(run("recovery").stderr, /temporal.*network/);
  putJson(
    "containers",
    containers.filter((c) => c !== temporal),
  );
  assert.match(run("recovery").stderr, /temporal/);
  putJson("config", { ...JSON.parse(config), name: "different" });
  assert.match(run("recovery").stderr, /stack differs/);
});

// Ordinary setup may use overrides that are unsafe to resume even when they match the saved record.
test("resume requires loopback bindings and digest pins before starting a stopped stack", async (t) => {
  const { start, run, putJson, compose, put } = recoveryHome(t);
  const port = compose.services.temporal.ports[0];
  port.host_ip = "0.0.0.0";
  putJson("config", compose);
  await start("up");
  put("mounted", "");
  assert.match(run("resume").stderr, /loopback/);
  port.host_ip = "127.0.0.1";
  compose.services.nats.image = "nats:latest";
  putJson("config", compose);
  put("mounted", "db");
  await start("up");
  put("mounted", "");
  assert.match(run("resume").stderr, /pinned by digest/);
});

// Recording an end precedes workflow cleanup. A restored database may instead never have seen the work.
test("only known workflows on their own queue can finish cleanup", async (t) => {
  const { start, run, putJson, put, snapshot } = recoveryHome(t);
  await start("up");
  put("mounted", "");
  putJson("inventory", snapshot({ endedItemIds: ["a"], endedRunIds: ["b"] }));
  const item = {
    workflowId: "wi/a",
    target: { kind: "work_item", id: "a" },
    type: "WorkItemWorkflow",
    taskQueue: "control",
  };
  const ended = {
    workflowId: "run/b",
    target: { kind: "run", id: "b" },
    type: "session.RunWorkflow.v1",
    taskQueue: "control",
  };
  putJson("temporal", { running: [item, ended] });
  assert.match((await start("resume")).text, /wi\/a.*run\/b.*consistent.*Starting worker/s);
  putJson("temporal", {
    running: [
      { ...item, workflowId: "wi/b", target: { kind: "work_item", id: "b" } },
      { ...item, type: "other" },
      { ...ended, taskQueue: "other" },
      { ...item, workflowId: "unexpected", target: null },
    ],
  });
  const { text } = await start("resume");
  assert.match(
    text,
    /Needs owner: .*wi\/b.*Needs owner: .*wi\/a.*Needs owner: .*run\/b.*Needs owner: .*unexpected.*divergent/s,
  );
  assert.doesNotMatch(text, /Starting (proxy|runner|worker)/);
  put("mounted", "db");
  assert.equal(run("recovery").status, 1);
});

// The owner needs to know why a reserved turn cannot progress, even after its run disappears from open work.
test("recovery flags stranded turns and blocks an inactive configured project", async (t) => {
  const { start, run, putJson, put, snapshot } = recoveryHome(t);
  await start("up");
  putJson("inventory", snapshot({ endedRunIds: ["r"], turns: [{ runId: "r", phase: "failed", logicalTurnSeq: 3 }] }));
  assert.match(run("recovery").stdout, /Needs owner: .*run\/r.*failed.*turn 3.*divergent/s);
  put("mounted", "");
  putJson("inventory", snapshot({ lifecycle: "suspended" }));
  const { text } = await start("resume");
  assert.match(text, /Needs owner: .*suspended.*divergent/s);
  assert.doesNotMatch(text, /Starting (runner|worker)/);
});

// Each unknown value alone must keep the worker off, even when the item already needs its owner.
test("recovery names and blocks unknown approvals, receipts and run phases", (t) => {
  const { check, putJson, snapshot } = recoveryHome(t);
  const effect = (tag: string | null) => ({
    effects: [{ operationId: "op", itemId: null, state: "complete", stepTags: ["verified", tag] }],
  });
  putJson("temporal", { "run/r": "open" });
  for (const [rows, reason] of [
    [{ approvals: [{ approvalId: "a", itemId: "ended", state: "new_state" }] }, /approval a.*new_state/],
    [effect("new_tag"), /operation op.*new_tag/],
    [effect(null), /operation op.*missing tag/],
    [{ runs: [{ runId: "r", phase: "new_phase" }] }, /run\/r.*new_phase/],
    [{ turns: [{ runId: "r", phase: "unknown", logicalTurnSeq: 4 }] }, /run\/r.*unknown.*turn 4/],
  ] as const) {
    putJson("inventory", snapshot({ endedItemIds: ["ended"], ...rows }));
    const result = check();
    assert.equal(result.status, 75, result.stdout);
    assert.match(result.stdout, reason);
    assert.match(result.stdout, /Recovery check: divergent/);
  }
});

// Inventory includes even a verified step if its invocation still holds a reservation.
test("resume leaves the relay available for known work that needs its owner", async (t) => {
  const { start, put, putJson, snapshot } = recoveryHome(t);
  await start("up");
  put("mounted", "");
  putJson(
    "inventory",
    snapshot({
      endedItemIds: ["ended"],
      approvals: [{ approvalId: "a", itemId: "ended", state: "approved" }],
      effects: [
        { operationId: "held", itemId: null, state: "complete", stepTags: ["verified"] },
        { operationId: "late", itemId: null, state: "abandoned", stepTags: ["uncertain"] },
        { operationId: "op", itemId: null, state: "needs_owner", stepTags: [] },
        { operationId: "step", itemId: null, state: "in_progress", stepTags: ["needs_owner"] },
        { operationId: "left", itemId: "ended", state: "planned", stepTags: [] },
      ],
      items: [{ itemId: "paused" }],
    }),
  );
  putJson("temporal", { "wi/paused": "open", status: "PAUSED" });
  const { text } = await start("resume");
  for (const reason of [
    "approval a.*approved",
    "held.*verified",
    "late.*uncertain",
    "op is needs_owner",
    "step.*needs_owner",
    "left.*planned",
    "wi/paused.*PAUSED",
  ])
    assert.match(text, new RegExp(`Needs owner: .*${reason}`));
  assert.match(text, /Recovery check: divergent.*Starting worker/s);
});

// An open workflow is safe to resume only once its execution status is known.
test("recovery distinguishes an unresolved continuation from an unknown workflow status", (t) => {
  const { check, putJson, snapshot } = recoveryHome(t);
  putJson(
    "inventory",
    snapshot({
      runs: [{ runId: "r", phase: "in_turn" }],
      turns: [{ runId: "r", phase: "in_turn", logicalTurnSeq: 1 }],
      approvals: [{ approvalId: "a", itemId: "active", state: "pending" }],
      effects: [{ operationId: "op", itemId: "active", state: "in_progress", stepTags: ["dispatching"] }],
    }),
  );
  putJson("temporal", { "run/r": "open" });
  assert.match(check().stdout, /Recovery check: consistent/);
  for (const status of ["UNKNOWN", "UNSPECIFIED", "CONTINUED_AS_NEW"]) {
    putJson("temporal", { "run/r": "open", status });
    const result = check();
    assert.equal(result.status, 75, result.stdout);
    const prefix = status === "CONTINUED_AS_NEW" ? "Waiting" : "Needs owner";
    assert.match(result.stdout, new RegExp(`${prefix}: .*run/r.*${status}`));
  }
});

const capture = (name: string, line: string) => `
  import {writeFileSync} from "node:fs";
  writeFileSync(${name}, JSON.stringify(process.env));
  console.log('${line}');
  setInterval(() => {}, 1000);`;

// A failed setup, a worker of another build and a skipped host affect different sets of projects.
test("only a project with setup, worker and registered host is admitted", async (t) => {
  const { at, start, put, putJson, projectFile, read, run } = recoveryHome(t);
  projectFile(2);
  projectFile(3);
  projectFile(6);
  projectFile(
    4,
    (text) =>
      `${text
        .replace("profileId: main", "profileId: other")
        .replace("model: claude-test", "model: other-model")
        .replace("criticalPaths: []", "criticalPaths: [docs/**]")}\nallowedHosts: [docs.example.org]\n`,
  );
  putJson("inventory", { projects: [{ projectId: id(5), lifecycle: "active" }] });
  put(`fail-${id(2)}`, "");
  put(
    "apps/worker/src/main.ts",
    `if(process.env.FACTORY_PROJECTS === "${id(6)}") process.exit(1);
    if(process.env.FACTORY_PROJECTS === "${id(3)}") process.exit(75);
    ${capture('"worker-" + process.env.FACTORY_PROJECTS', "Worker ready here")}`,
  );
  put(
    "apps/runner/src/main.ts",
    `
    if (process.env.FACTORY_PROJECTS === "${PROJECT}") {
      writeFileSync(process.env.FACTORY_PROXY_SETTINGS, '{"version":1,"runs":[{}]}');
      process.exit(1);
    }
    ${capture('"runner"', `Runner ready for ${id(4)} on host local-29560`)}`,
  );
  const { calls, text } = await start("up");
  assert.match(calls, /migrate\nproject inventory\n(project setup\n){5}/);
  assert.ok(text.includes(`repo4: ${id(4)}`) && text.includes(`${id(5)} has no project file`));
  assert.match(text, /inherits .*FACTORY_ALLOWED_HOSTS/);
  assert.ok(text.includes(`Projects not serving: ${[PROJECT, id(2), id(3), id(6)].join(", ")}`), text);
  for (const name of ["API", "board", "proxy"]) assert.equal(text.split(`Starting ${name}\n`).length, 2);
  assert.ok(!text.includes(`Starting runner ${id(6)}`));
  assert.deepEqual(JSON.parse(readFileSync(join(at.proxy, "settings.json"), "utf8")).runs, []);
  const { env, initial } = read("api");
  assert.equal(env.FACTORY_PROJECTS, [PROJECT, id(3), id(4), id(6)].join(","));
  assert.equal(env.FACTORY_TOKEN, undefined);
  const runner = read("runner");
  assert.deepEqual(parseRunnerConfig(runner).projectIds, [id(4)]);
  assert.equal(runner.FACTORY_TOKEN, undefined);
  assert.equal(runner.PGHOST, undefined);
  const other = parseHostSettings(runner);
  assert.deepEqual(other.proxy?.hosts, ["docs.example.org"]);
  assert.equal(other.profileId, "other");
  assert.equal(other.claude.model, "other-model");
  for (const n of [1, 4]) {
    const worker = read(`worker-${id(n)}`);
    assert.equal(worker.FACTORY_HOST_ID, runner.FACTORY_HOST_ID);
    assert.deepEqual(JSON.parse(worker.FACTORY_CRITICAL_PATHS), n === 1 ? [] : ["docs/**"]);
  }
  const bootId = env.FACTORY_BOOT_ID;
  assert.match(bootId, /^[a-f0-9-]{36}$/);
  assert.equal(statSync(join(at.home, "readiness.json")).mode & 0o777, 0o600);
  assert.deepEqual(initial, { bootId, ready: [] });
  assert.deepEqual(read("admission"), { bootId, ready: [id(4)] });
  assert.deepEqual(read("stop"), initial);
  projectFile(4);
  put("mounted", "");
  assert.match(run("resume").stderr, /differ from the last successful setup/);
});

// A stored project without a worker remains readable, even without an enrolled approval code.
test("archived projects leave only the read API", async (t) => {
  const { start, putJson, projectFile, read } = recoveryHome(t);
  projectFile(2, (text) => text.replace("approvalCode: false", "approvalCode: true"));
  putJson("inventory", { projects: [1, 2].map((n) => ({ projectId: id(n), lifecycle: "archived" })) });
  const { text } = await start("up");
  assert.match(text, /Starting API/);
  assert.doesNotMatch(text, /Starting (board|worker|runner|proxy|project setup)/);
  const { env } = read("api");
  for (const key of ["FACTORY_PROJECTS", "FACTORY_RUNNER_PORT", "FACTORY_MCP_PORT", "FACTORY_APPROVAL_CODE"])
    assert.equal(env[key], undefined);
  assert.deepEqual(read("admission").ready, []);
});

test("incompatible approval switches stop the start before setup", (t) => {
  const { projectFile, run, put } = recoveryHome(t);
  put("apps/worker/src/main.ts", "process.exit(1)");
  for (const field of ["approvalCode", "passthrough"]) {
    projectFile(2, (text) => text.replace(`${field}: false`, `${field}: true`));
    const { status, stdout, stderr } = run("up");
    assert.equal(status, 1);
    assert.match(stderr, field === "approvalCode" ? /same approvalCode/ : /passthrough: false/);
    assert.doesNotMatch(stdout, /Starting project setup/);
  }
});

test("a single project keeps its runner settings and messages with a fresh boot on resume", async (t) => {
  const { start, put, read } = recoveryHome(t);
  put("apps/runner/src/main.ts", capture('"runner"', `Runner ready for ${PROJECT} on host local-29560`));
  const { text } = await start("up");
  assert.doesNotMatch(text, /inherits|factory: 1111|Starting project inventory/);
  const order = (out: string) =>
    out
      .split("\n")
      .filter((line) => /^(Starting|Stopping) /.test(line))
      .join("\n");
  const services = "Starting API\nStarting board\nStarting proxy";
  const shutdown = "Stopping proxy\nStopping board\nStopping API";
  assert.equal(
    order(text),
    `Starting local stack\nStarting database migration\nStarting project setup\n${services}\nStarting worker\nStarting runner\nStopping runner\nStopping worker\n${shutdown}`,
  );
  const message =
    "The factory runs. API: http://127.0.0.1:29560. Stop it with Ctrl-C.\nBoard: http://factory.localhost:29563. A new browser needs a code. Get one with: pnpm factory:board\n";
  assert.ok(text.includes(message), text);
  assert.equal(read("runner").FACTORY_ALLOWED_HOSTS, "legacy.example.org");
  assert.equal(read("runner").FACTORY_PROJECT_HOSTS, undefined);
  const first = read("admission");
  assert.deepEqual(first.ready, [PROJECT]);
  put("mounted", "");
  const resumed = await start("resume");
  assert.ok(
    order(resumed.text).endsWith(
      `Starting recovery check\n${services}\nStarting runner\nStarting worker\nStopping worker\nStopping runner\n${shutdown}`,
    ),
    resumed.text,
  );
  assert.ok(resumed.text.includes(message), resumed.text);
  const second = read("admission");
  assert.deepEqual(second.ready, [PROJECT]);
  assert.notEqual(first.bootId, second.bootId);
});

// Each runner has its own proxy settings file, including after a restart without setup.
test("two named projects admit tickets together and resume without inheriting legacy hosts", async (t) => {
  const { at, start, put, projectFile, putJson, read, snapshot } = recoveryHome(t);
  rmSync(join(at.home, "project.yaml"));
  projectFile(2);
  projectFile(3);
  const projects = [id(2), id(3)];
  putJson("inventory", {
    state: "complete",
    projects: projects.flatMap((projectId) => snapshot({ projectId }).projects),
  });
  put(
    "apps/runner/src/main.ts",
    `
    import { writeFileSync } from "node:fs";
    const id = process.env.FACTORY_PROJECTS;
    writeFileSync("runner-" + id, JSON.stringify(process.env));
    console.log("Runner ready for " + id + " on host local-29560");
    setInterval(() => {}, 1000);`,
  );
  for (const verb of ["up", "resume"]) {
    if (verb === "resume") put("mounted", "");
    const { calls, text } = await start(verb);
    assert.equal(calls.includes("project setup"), verb === "up");
    assert.equal(read("api").env.FACTORY_PROJECTS, projects.join(","));
    for (const [i, project] of projects.entries()) {
      const runner = read(`runner-${project}`);
      const file = i ? `${project}.json` : "settings.json";
      assert.deepEqual(parseHostSettings(runner).proxy?.hosts, []);
      assert.equal(runner.FACTORY_PROXY_SETTINGS, join(at.proxy, file));
      assert.ok(calls.includes(`/settings/${file}`));
    }
    assert.deepEqual(read("admission").ready, projects, text);
  }
});

test("a failed setup of every project preserves the previous installation", async (t) => {
  const { at, start, put, projectFile, run } = recoveryHome(t);
  projectFile(2);
  await start("up");
  const saved = () => readFileSync(join(at.home, "installation.json"), "utf8");
  const before = saved();
  for (const n of [1, 2]) put(`fail-${id(n)}`, "");
  const result = run("up");
  assert.equal(result.status, 1);
  assert.match(result.stderr, /No project completed setup/);
  assert.doesNotMatch(result.stdout, /Starting API/);
  assert.equal(saved(), before);
});

test("project checks refuse before a login, key change or stack start, even with Docker available", (t) => {
  const { at, projectFile, run } = recoveryHome(t);
  projectFile(1, (text) => text.replace("approvalCode: false", "approvalCode: true"));
  const file = join(at.home, "project.yaml");
  for (const verb of ["up", "resume"]) {
    const result = run(verb);
    assert.equal(result.status, 1);
    assert.ok(
      result.stderr.endsWith(`Or approve with a plain yes: write the line approvalCode: false into ${file}.\n`),
      result.stderr,
    );
    assert.equal(result.stdout, "");
    assert.ok(!existsSync(join(at.runner, "key")));
  }
});

test("resume checks the saved projects before changing the runner key", async (t) => {
  const { at, projectFile, start, run, put } = recoveryHome(t);
  projectFile(
    2,
    (text) => `${text}\nprofiles:\n  second: { provider: codex, model: test, effort: low, modelClass: review }\n`,
  );
  const account = join(at.runner, "account");
  writeFileSync(account, "claude: owner@example.com\ncodex: worker@example.com");
  await start("up");
  put("mounted", "");
  const key = () => readFileSync(join(at.runner, "key"), "utf8");
  const before = key();
  writeFileSync(account, "owner@example.com");
  const result = run("resume");
  assert.match(result.stderr, /one e-mail address per provider/);
  assert.doesNotMatch(result.stdout, /Starting /);
  assert.equal(key(), before);
});

test("a broken single project still lists the account problem first", (t) => {
  const { at, projectFile, run } = recoveryHome(t);
  projectFile(1, () => "[");
  chmodSync(join(at.runner, "account"), 0o644);
  const { status, stderr } = run("up");
  assert.equal(status, 1);
  assert.match(stderr, /Only you may read .*runner\/account.*\n {2}- .*project\.yaml can't be read: see line 1\./);
});

test("a legacy file needing enrollment does not hide a broken named project", (t) => {
  const { projectFile, run } = recoveryHome(t);
  projectFile(1, (text) => text.replace("approvalCode: false", "approvalCode: true"));
  projectFile(2, () => "[");
  assert.match(run("up").stderr, /repo2\.yaml, line/);
});

test("a readable legacy project starts with a warning and keeps the single worker opt-out", async (t) => {
  const { at, start, put } = recoveryHome(t);
  const path = join(at.home, "project.yaml");
  chmodSync(path, 0o644);
  put("apps/worker/src/main.ts", "process.exit(75)");
  const { text } = await start("up");
  assert.ok(text.includes(`chmod 600 '${path}'`), text);
  assert.match(text, /The factory runs without its worker, for the reason above\. API:/);
  assert.doesNotMatch(text, /Starting runner/);
});

test("another build keeps the board available when the last runner fails", async (t) => {
  const { start, projectFile, put, read } = recoveryHome(t);
  projectFile(2);
  put("apps/runner/src/main.ts", "process.exit(1)");
  for (const all of [false, true]) {
    put(
      "apps/worker/src/main.ts",
      `if (${all} || process.env.FACTORY_PROJECTS === "${PROJECT}") process.exit(75);
      console.log("Worker ready here"); setInterval(() => {}, 1000)`,
    );
    const { text } = await start("up");
    assert.match(text, /The factory runs for reads and recovery/);
    assert.match(text, /Board: http/);
    assert.deepEqual(read("admission").ready, []);
    assert.equal(text.includes("Starting runner"), !all);
  }
});

test("a worker or runner crash stops its partner and withdraws only their project until the last one fails", async (t) => {
  const { start, projectFile, put, read } = recoveryHome(t);
  projectFile(2);
  const program = (role: string) => `
    import { existsSync } from "node:fs";
    const id = process.env.FACTORY_PROJECTS;
    process.on("SIGTERM", () => { console.log("partner stopped"); process.exit(); });
    setInterval(() => {
      if (id === "${PROJECT}" && "${role}" === "worker" && existsSync("crash")) process.exit(1);
      if (id !== "${PROJECT}" && "${role}" === "runner" && existsSync("last")) process.exit(2);
    }, 20);
    console.log("${role === "worker" ? "Worker" : "Runner"} ready for " + id + " on host local-29560");`;
  for (const role of ["worker", "runner"]) put(`apps/${role}/src/main.ts`, program(role));
  const { text } = await start("up", true);
  assert.deepEqual(read("admission").ready, [PROJECT, id(2)]);
  assert.deepEqual(read("survivors").ready, [id(2)]);
  assert.deepEqual(read("stop").ready, []);
  assert.ok(text.includes(`runner ${id(2)} ended with exit code 2`), text);
});
