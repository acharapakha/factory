// The start after an outage: the real launcher in a disposable checkout, with small programs in place of the real ones.
import assert from "node:assert/strict";
import { execFileSync, spawn, spawnSync } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { once } from "node:events";
import { chmodSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { type TestContext, test } from "node:test";
import { setTimeout as pause } from "node:timers/promises";
import { detection } from "../../../apps/api/src/bindings/incident-case.ts";
import { parseHostSettings, parseRunnerConfig } from "../../../apps/runner/src/bindings/runner.ts";
import { installBoard } from "../board.ts";
import { writePrivate } from "../factory.ts";
import { onlyMaintenance, readAdditionHold } from "../maintenance.ts";
import { IMAGE, id, PORT, PROJECT, recoveryHome, repository } from "./home.ts";

const openRegister = (identity = { installation: randomUUID(), generation: 0 }) =>
  JSON.stringify({ ...identity, incident: "open", cases: [detection([PROJECT, randomUUID(), "empty"], randomUUID())] });

/** The names of the logins that a start made, in order. */
const loginsMade = (calls: string) => Array.from(calls.matchAll(/^login create (.*)$/gm), ([, device]) => device);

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
  assert.deepEqual(loginsMade(calls), ["factory-board", "factory-terminal"]);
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

// Why: a start puts lost password files back, and nothing before that may need them. A database that can't be read still
// leaves the owner the API.
test("a resume restores the database passwords first and survives an unreadable database", async (t) => {
  const { at, start, put } = recoveryHome(t);
  await start("up");
  put("mounted", "");
  rmSync(join(at.secrets, "postgres/factory_migrator"));
  assert.match((await start("resume")).text, /Recovery check: consistent.*Starting runner/s);
  put("apps/migrate/src/main.ts", "process.exit(1)");
  const { text } = await start("resume");
  assert.match(text, /Recovery check: incomplete.*Cannot check which projects are archived.*Starting API/s);
  assert.doesNotMatch(text, /Starting (runner|worker)/);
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
  const { start, put, run, config } = recoveryHome(t);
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
  const { run, start, put, putJson, healthy, containers, config } = recoveryHome(t);
  assert.match(run("recovery").stderr, /No readable record/);
  put("partial", healthy);
  put("apps/runner/src/main.ts", 'console.log("Runner ready here"); setInterval(() => {}, 1000)');
  await start("up");
  const { text, calls } = await start("resume");
  assert.doesNotMatch(calls, /compose (up|stop)/);
  assert.equal(calls.match(/^inspect /gm)?.length, 1);
  assert.match(text, /Runner ready here.*Starting worker.*The factory runs for reads and recovery/s);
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
  putJson(
    "inventory",
    snapshot({ endedItemIds: ["a"], endedRunIds: ["b"], stepIds: ["open"], endedStepIds: ["done"] }),
  );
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
  const step = (id: string) => ({
    workflowId: `hs/${id}`,
    target: { kind: "human_step", id },
    type: "humanDesk.HumanStepWorkflow.v1",
    taskQueue: "control",
  });
  putJson("temporal", { "hs/open": "open", running: [item, ended, step("open"), step("done")] });
  assert.match(
    (await start("resume")).text,
    /hs\/open is open.*wi\/a.*run\/b.*hs\/done.*finishing.*consistent.*Starting worker/s,
  );
  putJson("temporal", {
    running: [
      { ...item, workflowId: "wi/b", target: { kind: "work_item", id: "b" } },
      { ...item, type: "other" },
      { ...ended, taskQueue: "other" },
      step("other"),
      { ...item, workflowId: "unexpected", target: null },
    ],
  });
  const { text } = await start("resume");
  assert.match(
    text,
    /Needs owner: .*wi\/b.*Needs owner: .*wi\/a.*Needs owner: .*run\/b.*hs\/other.*unknown.*Needs owner: .*unexpected.*divergent/s,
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
  assert.doesNotMatch(text, /left.*planned/);
  for (const reason of [
    "approval a.*approved",
    "held.*verified",
    "late.*uncertain",
    "op is needs_owner",
    "step.*needs_owner",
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

async function managedHome(t: TestContext, prepare?: (home: ReturnType<typeof recoveryHome>) => void) {
  const home = recoveryHome(t);
  prepare?.(home);
  const { at, start, local, put, putJson, compose, volumes, containers } = home;
  await start("up");
  put("mounted", "");
  const init = local("maintenance", "init");
  assert.equal(init.status, 0, init.stderr);
  const path = (name: string) => join(at.home, "maintenance", name);
  const selection = path("selection.json");
  const record = JSON.parse(readFileSync(selection, "utf8"));
  const volume = volumes.find((v) => v.Name === compose.volumes["postgres-data"].name);
  assert.ok(volume);
  assert.equal(record.volumes["postgres-data"].name, volume.Name);
  // A later selection keeps both original stores. The launcher must use neither of them.
  const data = join(at.home, "data-copy");
  mkdirSync(data, { mode: 0o700 });
  record["x-factory"].data = "data-copy";
  record.volumes["postgres-data"].name = "selected-db";
  writeFileSync(selection, JSON.stringify(record));
  putJson("managed", { ...compose, ...record, volumes: { ...compose.volumes, ...record.volumes } });
  putJson("volumes", [{ ...volume, Name: "selected-db" }, ...volumes]);
  for (const container of containers) for (const mount of container.Mounts) mount.Name = "selected-db";
  putJson("containers", containers);
  putJson(
    "inspection",
    containers.filter((c) => ["db", "temporal"].includes(c.Id)),
  );
  put(
    "deploy/local/stack.sh",
    '#!/bin/sh\ncd "$HOME/checkout" || exit 1\nif test "$1" = up; then echo db > mounted; else : > mounted; : > partial; fi\n',
  );
  put("volume", "selected-db");
  const requestResume = () =>
    writeFileSync(path("resume"), JSON.stringify({ ...record["x-factory"], volume: "selected-db" }), { mode: 0o600 });
  return { ...home, path, data, requestResume };
}

// Both startup modes and updates must fail closed even if an earlier setup is still readable.
test("an interrupted switch or a missing or open incident register blocks managed starts and updates", async (t) => {
  const { path, run, local } = await managedHome(t);
  const register = path("register.json");
  const saved = JSON.parse(readFileSync(register, "utf8"));
  const blocked = (why: RegExp) => {
    for (const result of [
      run("up"),
      run("resume"),
      local("update", "stopped"),
      local("maintenance", "backup", "false"),
    ]) {
      assert.equal(result.status, 1);
      assert.match(result.stderr, why);
    }
  };
  writeFileSync(path("switch.json"), "");
  blocked(/switch is unfinished/);
  rmSync(path("switch.json"));
  writeFileSync(register, JSON.stringify({ ...saved, incident: "open" }));
  blocked(/incident register/);
  rmSync(register);
  blocked(/register.json/);
});

// Why: an installation may have no project.yaml at all. Its update and incident tools must still know its projects.
test("the update and incident tools work with only named project files", async (t) => {
  const { at, root, env, start, local, put, putJson, containers, projectFile } = await managedHome(t, (home) => {
    rmSync(join(home.at.home, "project.yaml"));
    home.projectFile(2);
    home.putJson("inventory", home.snapshot({ projectId: id(2) }));
  });
  await start("up");
  const stopped = local("update", "stopped", "echo", "copied");
  assert.equal(stopped.status, 0, stopped.stderr);
  assert.match(stopped.stdout, /copied/);

  // The running factory leaves out an archived project whose file is still there.
  projectFile(3);
  const server = createServer((_, response) => {
    response.setHeader("content-type", "application/json");
    response.end(
      JSON.stringify({ versions: { bootstrap: 1, families: [] }, authorizedChoices: [id(2)], operations: [] }),
    );
  });
  t.after(() => server.close());
  await once(server.listen(0, "127.0.0.1"), "listening");
  const address = server.address();
  assert.ok(address && typeof address === "object");
  const abort = spawn(process.execPath, ["deploy/local/update.ts", "abort"], {
    cwd: root,
    env: { ...env, FACTORY_PORT: String(address.port), FACTORY_TOKEN: "owner" },
    timeout: 10_000,
  });
  let said = "";
  abort.stderr.on("data", (chunk) => {
    said += chunk;
  });
  assert.deepEqual(await once(abort, "close"), [1, null]);
  assert.ok(
    said.includes(`archived or suspended project is missing, run this again with FACTORY_PROJECTS=${id(2)}.`),
    said,
  );
  rmSync(join(at.home, "projects/repo3.yaml"));

  const detected = randomUUID();
  const stop = local("incident", "stop", id(2), detected, "empty");
  assert.equal(stop.status, 0, stop.stderr);
  Object.assign(env, { FACTORY_TOKEN: "synthetic" });
  putJson(
    "containers",
    containers.filter((c) => c.Id === "db"),
  );
  put("apps/api/src/main.ts", 'if (process.env.FACTORY_APPROVAL_CODE !== "false") process.exit(1);');
  const cleared = local("incident", "false-positive", detected);
  assert.equal(cleared.status, 0, cleared.stderr);
});

// A command that starts a competing launcher must still own the same lock as the final inspection.
test("backup and stopped update hold the start lock and pass the selected pair through the command", async (t) => {
  const { start, local, data, put, at, run, putJson, containers } = await managedHome(t);
  putJson(
    "containers",
    containers.map((c) => ({ ...c, Mounts: [] })),
  );
  put("calls", "");
  assert.match(run("up").stderr, /another volume/);
  assert.doesNotMatch(readFileSync(join(at.home, "../checkout/calls"), "utf8"), /migrate/);
  putJson("containers", containers);
  assert.ok((await start("up")).calls.includes(`data ${data}\n`));
  put(
    "copy",
    `
    const { spawnSync } = require("node:child_process");
    const result = spawnSync(process.execPath, ["deploy/local/factory.ts", "up"], {
      encoding:"utf8", env:{...process.env, FACTORY_TEST_STAND_INS:"refuse"}
    });
    console.log(process.env.FACTORY_DATA_ROOT, process.env.FACTORY_POSTGRES_VOLUME, result.stderr);
  `,
  );
  for (const [program, action] of [
    ["maintenance", "backup"],
    ["update", "stopped"],
  ] as const) {
    put("calls", "");
    const result = local(program, action, process.execPath, "copy");
    assert.equal(result.status, 0, result.stderr);
    assert.ok(result.stdout.includes(`${data} selected-db Another start`), result.stdout);
    const calls = readFileSync(join(at.home, "../checkout/calls"), "utf8");
    assert.match(calls, /compose up .*--no-deps .* postgres\ncompose up .* temporal\n.*inventory\ncompose down/s);
    assert.doesNotMatch(calls, /bootstrap|namespace|schema|project setup/);
  }
});

// An admission after the first check must prevent copying. Failed recovery leaves a retry for the same pair.
test("a racing admission defers backup and an explicit stop cancels the pending resume", async (t) => {
  const { start, local, putJson, put, snapshot, healthy, path, run } = await managedHome(t);
  let result: ReturnType<typeof local> | undefined;
  await start("up", () => {
    put("partial", healthy);
    putJson("next", snapshot({ intakes: [{ itemId: "racing" }] }));
    result = local("maintenance", "backup", "echo", "copied");
  });
  assert.ok(result);
  assert.match(result.stderr, /Backup deferred.*intakes: 1/);
  assert.doesNotMatch(result.stdout, /copied/);
  put("head", "b".repeat(40));
  assert.match(run("resume", "--maintenance").stderr, /differ from the last successful setup/);
  assert.ok(existsSync(path("resume")));
  assert.equal(local("maintenance", "stop").status, 0);
  assert.equal(run("resume", "--maintenance").status, 0);
  assert.ok(!existsSync(path("resume")));
});

// A copy failure must still allow recovery. Readiness consumes the request before the next owner stop.
test("maintenance resumes the original pair once after a failed copy", async (t) => {
  const { at, start, local, put, healthy, path, run, data } = await managedHome(t);
  let result: ReturnType<typeof local> | undefined;
  await start("up", () => {
    put("partial", healthy);
    result = local("maintenance", "backup", "false");
  });
  assert.ok(result);
  assert.match(result.stderr, /Maintenance command failed/);
  assert.ok(existsSync(path("resume")));
  // The backup can also have been killed. Its command has ended since.
  writePrivate(at.running, JSON.stringify([{ name: "backup", pid: process.pid, since: "yesterday", group: true }]));
  let pending = true;
  const { calls } = await start(
    "resume",
    () => {
      pending = existsSync(path("resume"));
    },
    "--maintenance",
  );
  assert.ok(calls.includes(`data ${data}\n`));
  assert.doesNotMatch(calls, /project setup|migrate/);
  assert.equal(pending, false);
  assert.equal(run("resume", "--maintenance").stdout, "");
});

// Why: a copy that outlives its killed command still reads the database and the data. A start would write to both.
for (const [program, action, kind] of [
  ["maintenance", "backup", "backup"],
  ["update", "stopped", "update"],
] as const)
  test(`a start waits for the command that a killed ${kind} left running`, async (t) => {
    const { at, root, env, start, local, run, put } = await managedHome(t);
    await start("up");
    const lasts = "setTimeout(() => {}, 60_000);";
    put("helper", lasts);
    put(
      "copy",
      `const { pid } = require("node:child_process").spawn(process.execPath, ["helper"], { stdio: "ignore" });
      require("node:fs").writeFileSync("pids.next", JSON.stringify([process.pid, pid]));
      require("node:fs").renameSync("pids.next", "pids"); ${lasts}`,
    );
    const pids = join(root, "pids");
    /** Kills the command's owner as soon as this file is there. */
    const killAt = async (name: string) => {
      const child = spawn(process.execPath, [`deploy/local/${program}.ts`, action, process.execPath, "copy"], {
        cwd: root,
        env,
        stdio: "ignore",
      });
      const ended = once(child, "exit");
      for (let i = 0; i < 800 && !existsSync(join(root, name)); i++) await pause(25);
      child.kill("SIGKILL");
      assert.deepEqual(await ended, [null, "SIGKILL"]);
      assert.ok(existsSync(join(root, name)));
    };
    // Before the command is on record nothing may run, because nobody could name it.
    put("bin/ps", `#!/bin/sh\n: > "${join(root, "asked")}"\nsleep 1\necho today\n`);
    await killAt("asked");
    await pause(1500);
    assert.ok(!existsSync(pids));
    put("bin/ps", '#!/bin/sh\nexec /bin/ps "$@"\n');
    await killAt("pids");
    const [copy, helper]: number[] = JSON.parse(readFileSync(pids, "utf8"));
    assert.ok(copy && helper);
    const left = new Set([copy, helper]);
    t.after(() => {
      for (const pid of left)
        try {
          process.kill(pid, "SIGKILL");
        } catch {}
    });
    const named = `The command of an earlier ${kind} still runs (process ${copy}). Wait until it has ended`;
    const refused = (hint: string) => {
      const next = run("up");
      assert.equal(next.status, 1);
      assert.ok(next.stderr.includes(named + hint), next.stderr);
      const again = local(program, action, "true");
      assert.ok(again.stderr.includes(named + hint), again.stderr);
      const add = ["project", "settings", "add", PROJECT, "policy.protected_paths", "docs/**"];
      const settings = spawnSync(process.execPath, ["deploy/local/factory.ts", ...add], {
        cwd: root,
        env: { ...env, FACTORY_TOKEN: "owner" },
        encoding: "utf8",
      });
      assert.match(settings.stderr, /being started, updated or backed up/);
    };
    // Also beside a launcher that crashed before.
    const record = readFileSync(at.running, "utf8");
    const crashed = { name: "factory:up", pid: copy, since: "yesterday" };
    writePrivate(at.running, JSON.stringify([crashed, ...JSON.parse(record)]));
    refused(`, or stop it with: kill -- -${copy}`);
    writePrivate(at.running, record);
    // The helper can still write after the program that leads the group has ended. Its start time isn't on record.
    process.kill(copy, "SIGKILL");
    left.delete(copy);
    await pause(100);
    refused(`. See what is left of it with: pgrep -lg ${copy}`);
    process.kill(helper, "SIGKILL");
    left.delete(helper);
    await pause(100);
    const again = local(program, action, "true");
    assert.equal(again.status, 0, again.stderr);
    assert.equal(readFileSync(at.running, "utf8"), "[]");
    if (kind === "update") {
      // Such a launcher must not be forgotten, or a pending resume would take its stop for a clean one.
      const before = JSON.stringify([crashed]);
      writePrivate(at.running, before);
      assert.equal(local(program, action, "true").status, 0);
      assert.equal(readFileSync(at.running, "utf8"), before);
    }
    await start("up");
  });

// An unmanaged installation can still check for late work, but cannot take the database offline.
test("stopped without init inspects work but refuses a command on the live stack", (t) => {
  const { local } = recoveryHome(t);
  const check = local("update", "stopped");
  assert.equal(check.status, 0, check.stderr);
  const copy = local("update", "stopped", "echo", "copied");
  assert.doesNotMatch(copy.stdout, /copied/);
  assert.match(copy.stderr, /No managed installation/);
});

const holdPath = (home: string) => join(home, "project-requests", "hold.json");

async function newHold(home: string, previous?: string) {
  const file = holdPath(home);
  const until = Date.now() + 5000;
  while (Date.now() < until) {
    const since = readAdditionHold(file)?.since;
    if (since && since !== previous) return since;
    await pause(25);
  }
  assert.fail("Maintenance did not publish its hold.");
}

test("drain waits for its hold, freezes a just-added project, and abort releases the hold", async (t) => {
  const { at, root, env, start, local, put, putJson, snapshot, projectFile } = await managedHome(t);
  await start("up");
  put("mounted", "db");
  const readiness = join(at.home, "readiness.json");
  const hold = holdPath(at.home);
  const earlier = "2020-01-01T00:00:00.000Z";
  mkdirSync(dirname(hold), { mode: 0o700, recursive: true });
  writePrivate(hold, JSON.stringify({ kind: "update", since: earlier, projects: [PROJECT] }));
  const closed = new Set<string>();
  const projects = [PROJECT, id(2)];
  // Its history is served without a file or an admission gate, so no update set may name it.
  const archived = id(4);
  let served = projects;
  let discovered = false;
  let crash = false;
  const server = createServer(async (request, response) => {
    response.setHeader("content-type", "application/json");
    if (request.url === "/v1/capabilities") {
      discovered = true;
      if (crash) put("bin/ps", "#!/bin/sh\nexit 1\n");
      return response.end(
        JSON.stringify({
          versions: { bootstrap: 1, families: [] },
          authorizedChoices: [...served, archived],
          operations: [],
        }),
      );
    }
    const projectId = request.url?.split("/")[3] ?? "";
    if (request.url?.endsWith("/capabilities"))
      return response.end(
        JSON.stringify({
          projectId,
          name: "test",
          versions: { bootstrap: 1, families: [] },
          operations: projectId === archived ? ["GetAdmission"] : ["DrainAdmission", "GetAdmission"],
          channels: [],
        }),
      );
    if (request.method === "POST") {
      let body = "";
      for await (const chunk of request) body += chunk;
      if (JSON.parse(body).payload.draining) closed.add(projectId);
      else closed.delete(projectId);
      return response.destroy();
    }
    response.end(
      JSON.stringify({
        projectId,
        mode: "manual",
        maxOpen: 1,
        revision: 1,
        draining: closed.has(projectId),
        activeItemIds: [],
      }),
    );
  });
  t.after(() => server.close());
  await once(server.listen(0, "127.0.0.1"), "listening");
  const address = server.address();
  assert.ok(address && typeof address === "object");
  const update = (action: string, more = {}) => {
    const child = spawn(process.execPath, ["deploy/local/update.ts", action], {
      cwd: root,
      env: { ...env, FACTORY_PORT: String(address.port), FACTORY_TOKEN: "owner", ...more },
      timeout: 10_000,
    });
    let stderr = "";
    child.stderr.on("data", (chunk) => {
      stderr += chunk;
    });
    return once(child, "close").then(([code]) => ({ code, stderr }));
  };

  writePrivate(at.running, JSON.stringify([{ name: "factory:up", pid: process.pid, since: "today" }]));
  const publish = (holdSince: string, busy: boolean) =>
    writePrivate(readiness, JSON.stringify({ additions: { open: false, because: "maintenance", holdSince, busy } }));
  assert.equal(readAdditionHold(hold)?.since, earlier);
  publish(earlier, false);
  const draining = update("drain");
  const since = await newHold(at.home, earlier);
  assert.match((await update("abort")).stderr, /maintenance command/);
  assert.match((await update("drain")).stderr, /maintenance command/);
  assert.equal(discovered, false, "a stale acknowledgement must not allow enumeration");
  publish(since, true);
  await pause(350);
  assert.equal(discovered, false, "a busy acknowledgement must not allow enumeration");
  projectFile(2);
  const settled = [
    ...snapshot({}).projects,
    ...snapshot({ projectId: id(2) }).projects,
    ...snapshot({ projectId: archived, lifecycle: "archived" }).projects,
  ];
  putJson("inventory", { state: "complete", projects: settled });
  publish(since, false);
  assert.deepEqual(await draining, { code: 0, stderr: "" });
  assert.deepEqual(closed, new Set(projects));
  const frozen = JSON.parse(readFileSync(hold, "utf8"));
  assert.deepEqual(frozen.projects, projects);

  writePrivate(at.running, "[]");
  projectFile(3);
  putJson("inventory", { state: "complete", projects: [...settled, ...snapshot({ projectId: id(3) }).projects] });
  for (const result of [local("update", "stopped"), local("update", "stopped", "echo", "copied")]) {
    assert.equal(result.status, 1);
    assert.match(result.stderr, /frozen update set/);
    assert.doesNotMatch(result.stdout, /copied/);
  }
  rmSync(join(at.home, "projects/repo3.yaml"));
  putJson("inventory", { state: "complete", projects: settled });
  writePrivate(hold, JSON.stringify({ ...frozen, since: earlier }));
  assert.equal(local("update", "stopped").status, 0);
  writePrivate(hold, JSON.stringify({ ...frozen, projects: [PROJECT] }));
  assert.deepEqual(await update("drain"), { code: 0, stderr: "" });
  assert.deepEqual(readAdditionHold(hold)?.projects, projects);
  const unfinished = join(dirname(hold), `${"a".repeat(64)}.state.json`);
  const draftDigest = `sha256:${"f".repeat(64)}`;
  writePrivate(unfinished, JSON.stringify({ state: "setting_up", projectId: id(3), since: earlier, draftDigest }));
  assert.deepEqual(await update("abort"), { code: 0, stderr: "" }, "an unfinished addition must not block an abort");
  rmSync(unfinished);
  assert.equal(existsSync(hold), false);
  assert.equal(closed.size, 0);

  // One of the two can't start after the update. It must not keep the other one closed.
  writePrivate(hold, JSON.stringify(frozen));
  closed.add(PROJECT);
  served = [PROJECT];
  assert.equal((await update("abort")).code, 1);
  assert.ok(existsSync(hold));
  assert.deepEqual(await update("abort", { FACTORY_PROJECTS: PROJECT }), { code: 0, stderr: "" });
  assert.deepEqual([existsSync(hold), closed.size], [false, 0]);
  served = projects;

  // An idle queue that waits for a restart still takes requests, until it has seen the hold.
  writePrivate(at.running, JSON.stringify([{ name: "factory:up", pid: process.pid, since: "today" }]));
  writePrivate(readiness, JSON.stringify({ additions: { open: false, because: "restart_needed", busy: false } }));
  discovered = false;
  const waiting = update("drain");
  // The command takes its lock before it writes its hold, and the one of the earlier drain is still there.
  const next = await newHold(at.home, since);
  await pause(350);
  assert.equal(discovered, false, "a record from before the hold must not allow enumeration");
  publish(next, false);
  assert.deepEqual(await waiting, { code: 0, stderr: "" });

  // A pre-additions launcher has no acknowledgement to send.
  writePrivate(readiness, JSON.stringify({ ready: projects }));
  assert.deepEqual(await update("drain"), { code: 0, stderr: "" });
  crash = true;
  assert.match((await update("drain")).stderr, /Cannot identify the running launcher/);
});

test("a killed backup releases additions without leaving a frozen set", async (t) => {
  const { at, root, env } = await managedHome(t);
  const hold = holdPath(at.home);
  writePrivate(at.running, JSON.stringify([{ name: "factory:up", pid: process.pid, since: "today" }]));
  writePrivate(join(at.home, "readiness.json"), JSON.stringify({ additions: { open: true } }));
  const child = spawn(process.execPath, ["deploy/local/maintenance.ts", "backup", "true"], {
    cwd: root,
    env,
    timeout: 8000,
  });
  const done = once(child, "close");
  try {
    await newHold(at.home);
  } finally {
    child.kill("SIGKILL");
    await done;
  }
  assert.equal(readAdditionHold(hold), undefined);
  assert.ok(!existsSync(hold));
});

test("drain rejects a non-UUID in the single project file before publishing a hold", (t) => {
  const { at, local, projectFile } = recoveryHome(t);
  projectFile(1, (text) => text.replace(PROJECT, PROJECT.toUpperCase()));
  assert.match(local("update", "drain").stderr, /Invalid project IDs/);
  assert.ok(!existsSync(holdPath(at.home)));
});

test("backup defers a busy addition before requesting a stop", async (t) => {
  const { at, root, env, start, path, put, healthy } = await managedHome(t);
  await start("up");
  put("partial", healthy);
  put("mounted", "db");
  put("calls", "");
  const maintenance = randomUUID();
  const running = JSON.stringify([{ name: "factory:up", pid: process.pid, since: "today", maintenance }]);
  writePrivate(at.running, running);
  const readiness = join(at.home, "readiness.json");
  writePrivate(readiness, JSON.stringify({ additions: { open: true } }));
  const child = spawn(process.execPath, ["deploy/local/maintenance.ts", "backup", "echo", "copied"], {
    cwd: root,
    env,
    timeout: 8000,
  });
  let stderr = "";
  child.stderr.on("data", (chunk) => {
    stderr += chunk;
  });
  const done = once(child, "close");
  const holdSince = await newHold(at.home);
  writePrivate(
    readiness,
    JSON.stringify({ additions: { open: false, because: "maintenance", holdSince, busy: true } }),
  );
  assert.deepEqual(await done, [1, null]);
  assert.match(stderr, /Backup deferred: a project addition is running/);
  assert.equal(readFileSync(at.running, "utf8"), running);
  assert.equal(existsSync(path(maintenance)), false);
  assert.equal(existsSync(path("resume")), false);
  assert.equal(existsSync(holdPath(at.home)), false);
  assert.doesNotMatch(readFileSync(join(root, "calls"), "utf8"), /compose down|inventory/);
});

// Why: until admission is open again, the update may go on with exactly the projects that it froze.
test("no start clears a frozen update", async (t) => {
  const { at, root, start, run, put } = recoveryHome(t);
  const hold = holdPath(at.home);
  mkdirSync(dirname(hold), { mode: 0o700 });
  const update = JSON.stringify({ kind: "update", since: new Date().toISOString(), projects: [PROJECT] });
  writePrivate(hold, update);
  put(`fail-${PROJECT}`, "");
  assert.equal(run("up").status, 1);
  assert.equal(readFileSync(hold, "utf8"), update);
  rmSync(join(root, `fail-${PROJECT}`));
  assert.match(
    (await start("up")).text,
    /The update is not finished, so no project can be added\. Not running: factory/,
  );
  assert.equal(readFileSync(hold, "utf8"), update);
});

test("a start that ends during a maintenance command keeps its hold and runs", async (t) => {
  const { at, start } = recoveryHome(t);
  const hold = holdPath(at.home);
  mkdirSync(dirname(hold), { mode: 0o700 });
  writePrivate(hold, JSON.stringify({ kind: "update", since: new Date().toISOString(), projects: [PROJECT] }));
  using _command = onlyMaintenance(at);
  const { text } = await start("up");
  assert.match(text, /The update is not finished/);
  assert.ok(existsSync(hold));
});

// Why: the launcher looks at the lock several times a second, and each look shares it for a moment.
test("a maintenance command waits while the launcher looks at its lock", async (t) => {
  const { at } = recoveryHome(t);
  const look = `const { DatabaseSync } = require("node:sqlite");
    const lock = new DatabaseSync(${JSON.stringify(join(at.home, "additions.lock"))});
    lock.exec("BEGIN; SELECT * FROM sqlite_master");
    console.log("looking"); setTimeout(() => process.exit(), 300);`;
  const child = spawn(process.execPath, ["-e", look]);
  const ended = once(child, "close");
  await once(child.stdout, "data");
  onlyMaintenance(at).close();
  await ended;
});

test("drain requires a live recorded launcher and readable readiness even before additions", (t) => {
  const { at, local, put } = recoveryHome(t);
  const ready = join(at.home, "readiness.json");
  writePrivate(at.running, JSON.stringify([{ name: "factory:up", pid: process.pid, since: "today" }]));
  const drain = () => local("update", "drain").stderr;
  const exited = local("update", "drain");
  assert.match(exited.stderr, /readiness.json/);
  writePrivate(ready, JSON.stringify({ additions: { open: false, because: "restart_needed", busy: "no" } }));
  assert.match(drain(), /Invalid project additions/);
  writePrivate(ready, JSON.stringify({ ready: [] }));
  put("bin/ps", "#!/bin/sh\nexit 1\n");
  assert.match(drain(), /Cannot identify the running launcher/);
  writePrivate(at.running, JSON.stringify([{ name: "factory:up", pid: exited.pid, since: "today" }]));
  writePrivate(ready, JSON.stringify({ additions: { open: true } }));
  assert.match(drain(), /Cannot identify the running launcher/);
  put("bin/ps", "#!/bin/sh\nif test ! -f seen; then touch seen; echo today; fi\n");
  assert.match(drain(), /Cannot identify the running launcher/);
});

test("stopped checks the private home before creating locks", (t) => {
  const { at, local } = recoveryHome(t);
  chmodSync(at.home, 0o755);
  assert.match(local("update", "stopped").stderr, /chmod 700/);
  assert.ok(!existsSync(join(at.home, "start.lock")));
});

test("unfinished additions block update, backup and recovery even outside the served set", async (t) => {
  const { at, start, put, putJson, snapshot, check, local } = await managedHome(t);
  await start("up");
  const file = join(dirname(holdPath(at.home)), `${"a".repeat(64)}.state.json`);
  mkdirSync(dirname(file), { mode: 0o700, recursive: true });
  const request = { projectId: id(2), since: new Date().toISOString(), draftDigest: `sha256:${"f".repeat(64)}` };
  for (const state of ["provisioning", "setting_up", "starting", "invalid"]) {
    const lifecycle = state === "provisioning" ? state : "active";
    putJson("inventory", {
      state: "complete",
      projects: [...snapshot({}).projects, ...snapshot({ projectId: id(2), lifecycle }).projects],
    });
    if (state !== "provisioning") writePrivate(file, JSON.stringify({ ...request, state }));
    const advice = /Start the factory once/;
    const recovery = check();
    assert.equal(recovery.status, 75, recovery.stdout);
    assert.match(recovery.stdout, advice);
    if (state !== "provisioning") assert.match(local("update", "drain").stderr, advice);
    put("mounted", "db");
    assert.match(local("update", "stopped").stderr, advice);
    put("mounted", "");
    for (const [program, action] of [
      ["maintenance", "backup"],
      ["update", "stopped"],
    ] as const) {
      const result = local(program, action, "echo", "copied");
      assert.equal(result.status, 1);
      assert.match(result.stderr, advice);
      assert.doesNotMatch(result.stdout, /copied/);
    }
  }
  writePrivate(file, JSON.stringify({ ...request, state: "ready" }));
  assert.equal(check().status, 0);
});

// Why: a project can fail to go back for hours. The owner must be able to save the others' work before anything else.
test("a project that is going back to its earlier settings doesn't block the backup of a stopped factory", async (t) => {
  const { at, start, put, putJson, snapshot, local } = await managedHome(t);
  await start("up");
  const file = join(dirname(holdPath(at.home)), `${"a".repeat(64)}.state.json`);
  mkdirSync(dirname(file), { mode: 0o700, recursive: true });
  const digest = `sha256:${"f".repeat(64)}`;
  const state = { projectId: id(2), since: new Date().toISOString(), draftDigest: digest, earlierDigest: digest };
  const problem = { code: "setup_failed", step: "repository_copy" };
  writePrivate(file, JSON.stringify({ ...state, state: "setting_up", restoring: true, problem }));
  putJson("inventory", {
    state: "complete",
    projects: [...snapshot({}).projects, ...snapshot({ projectId: id(2), lifecycle: "provisioning_failed" }).projects],
  });
  put("mounted", "");
  const { status, stdout, stderr } = local("maintenance", "backup", "echo", "copied");
  assert.equal(status, 0, stderr);
  assert.match(stdout, /copied/);
});

test("only a failed project without work may lack its Temporal namespace", async (t) => {
  const { start, local, check, put, putJson, snapshot } = await managedHome(t);
  await start("up");
  const failed = id(2);
  putJson("temporal", { [`proj-${failed}`]: "missing_namespace" });
  for (const [changes, allowed] of [
    [{ lifecycle: "provisioning_failed" }, true],
    [{ lifecycle: "provisioning_failed", endedItemIds: ["ended-ticket"] }, false],
    [{ lifecycle: "active" }, false],
  ] as const) {
    putJson("inventory", {
      state: "complete",
      projects: [...snapshot({}).projects, ...snapshot({ projectId: failed, ...changes }).projects],
    });
    put("mounted", "db");
    const updated = local("update", "stopped");
    put("mounted", "");
    const backup = local("maintenance", "backup", "echo", "copied");
    const recovery = check();
    assert.equal(updated.status, allowed ? 0 : 1, updated.stderr);
    assert.equal(backup.status, allowed ? 0 : 1, backup.stderr);
    assert.match(recovery.stdout, allowed ? /Recovery check: consistent/ : /namespace .* is missing.*divergent/s);
    if (!allowed) for (const result of [updated, backup]) assert.match(result.stderr, /Cannot inspect workflows/);
  }
});

// A read-only project has no file or admission gate. Only the installed directory proves it is archived.
test("an incident during the last drain read or abort discovery prevents success", async (t) => {
  const { root, env, put, path, start, putJson, snapshot } = await managedHome(t);
  await start("up");
  const installed = snapshot({});
  const [active] = installed.projects;
  assert.ok(active);
  installed.projects.push({ ...active, projectId: id(2), lifecycle: "archived" });
  putJson("inventory", installed);
  put("mounted", "db");
  const register = path("register.json");
  const clear = readFileSync(register, "utf8");
  const open = openRegister(JSON.parse(clear));
  let closed = true;
  let incident: "discovery" | "drain" | undefined = "drain";
  let reads = 0;
  const server = createServer((request, response) => {
    response.setHeader("content-type", "application/json");
    if (request.url === "/v1/capabilities") {
      if (incident === "discovery") writeFileSync(register, open);
      return response.end(
        JSON.stringify({
          versions: { bootstrap: 1, families: [] },
          authorizedChoices: [PROJECT, id(2)],
          operations: [],
        }),
      );
    }
    const archived = request.url?.includes(id(2));
    if (request.url?.endsWith("/capabilities")) {
      return response.end(
        JSON.stringify({
          projectId: archived ? id(2) : PROJECT,
          name: "test",
          versions: { bootstrap: 1, families: [] },
          operations: archived ? ["GetAdmission"] : ["DrainAdmission", "GetAdmission"],
          channels: [],
        }),
      );
    }
    assert.ok(!archived, "The archived project has no writable admission gate");
    if (request.method === "POST") {
      closed = incident === "drain";
      return response.destroy();
    }
    if (incident === "drain" && ++reads === 2) writeFileSync(register, open);
    response.end(
      JSON.stringify({
        projectId: PROJECT,
        mode: "manual",
        maxOpen: 1,
        revision: 2,
        draining: closed,
        activeItemIds: [],
      }),
    );
  });
  t.after(() => server.close());
  await once(server.listen(0, "127.0.0.1"), "listening");
  const address = server.address();
  assert.ok(address && typeof address === "object");
  const update = async (action: string) => {
    const child = spawn(process.execPath, ["deploy/local/update.ts", action], {
      cwd: root,
      env: { ...env, FACTORY_PORT: String(address.port), FACTORY_TOKEN: "owner" },
      timeout: 10_000,
    });
    const [code] = await once(child, "close");
    return code;
  };
  assert.equal(await update("drain"), 1);
  assert.equal(reads, 2);
  writeFileSync(register, clear);
  incident = undefined;
  putJson("inventory", snapshot({}));
  assert.equal(await update("abort"), 1);
  assert.equal(closed, true);
  putJson("inventory", installed);
  assert.equal(await update("abort"), 0);
  assert.equal(closed, false);
  closed = true;
  incident = "discovery";
  assert.equal(await update("abort"), 1);
  assert.equal(closed, true);
});

// Without project files, an owner that sees nothing can't tell an archive from a login of somebody else.
test("an abort without a writable project says so, and refuses while one is unaccounted for", async (t) => {
  const { at, root, env, start, putJson, snapshot } = recoveryHome(t);
  await start("up");
  rmSync(join(at.home, "project.yaml"));
  const server = createServer((_request, response) => {
    response.setHeader("content-type", "application/json");
    response.end(JSON.stringify({ versions: { bootstrap: 1, families: [] }, authorizedChoices: [], operations: [] }));
  });
  t.after(() => server.close());
  await once(server.listen(0, "127.0.0.1"), "listening");
  const address = server.address();
  assert.ok(address && typeof address === "object");
  const hold = holdPath(at.home);
  mkdirSync(dirname(hold), { recursive: true, mode: 0o700 });
  const abort = async () => {
    writePrivate(hold, JSON.stringify({ kind: "update", since: new Date().toISOString(), projects: [PROJECT] }));
    const child = spawn(process.execPath, ["deploy/local/update.ts", "abort"], {
      cwd: root,
      env: { ...env, FACTORY_PORT: String(address.port), FACTORY_TOKEN: "owner" },
      timeout: 10_000,
    });
    let text = "";
    for (const stream of [child.stdout, child.stderr])
      stream.on("data", (chunk) => {
        text += chunk;
      });
    const [code] = await once(child, "close");
    assert.doesNotMatch(text, /Admission is open/);
    return { code, text, held: existsSync(hold) };
  };
  const active = await abort();
  assert.equal(active.code, 1);
  assert.match(active.text, new RegExp(`Not archived: ${PROJECT} active`));
  assert.ok(active.held);
  putJson("inventory", snapshot({ lifecycle: "archived" }));
  const archived = await abort();
  assert.equal(archived.code, 0, archived.text);
  assert.match(archived.text, /Every project is archived/);
  assert.ok(!archived.held);
});

// A direct stack start can put an idle database on the right port while the selected one has work.
test("managed updates verify the live mount before inventory", async (t) => {
  const { at, start, local, put, putJson, containers, root, env } = await managedHome(t);
  await start("up");
  put("mounted", "db");
  assert.equal(local("update", "stopped").status, 0);
  Object.assign(env, { FACTORY_TOKEN: "synthetic" });
  put("deploy/local/recheck.ts", 'console.log("checked")');
  const recheck = () => local("factory", "project", "recheck", PROJECT, "operation");
  assert.match(recheck().stdout, /checked/);
  putJson(
    "containers",
    containers.filter((c) => c.Id === "db"),
  );
  renameSync(join(at.home, "project.yaml"), join(at.home, "saved.yaml"));
  assert.match(recheck().stdout, /checked/);
  renameSync(join(at.home, "saved.yaml"), join(at.home, "project.yaml"));
  putJson(
    "containers",
    containers.map((c) => ({ ...c, Mounts: [] })),
  );
  put("calls", "");
  assert.equal(recheck().status, 1);
  for (const action of ["stopped", "legacy"]) assert.equal(local("update", action).status, 1);
  assert.doesNotMatch(readFileSync(join(root, "calls"), "utf8"), /inventory/);
});

// A timeout can target only the wrapper. Even a command that exits successfully on TERM needs time to finish.
test("a signal during offline work keeps the lock until the command stops", async (t) => {
  const { start, local, put } = await managedHome(t);
  await start("up");
  put(
    "copy",
    `
    const { DatabaseSync } = require("node:sqlite");
    let stopping = false;
    process.on("SIGTERM", () => { stopping = true; });
    process.kill(Number(process.argv[2]) || process.ppid, "SIGTERM");
    setTimeout(() => {
      const lock = new DatabaseSync(process.env.HOME + "/.factory/start.lock");
      try { lock.exec("BEGIN EXCLUSIVE"); }
      catch { console.log(stopping ? "stopping under lock" : "missed signal"); }
    }, 500);
  `,
  );
  // This group leader exits on TERM while its helper is still writing.
  put(
    "wrapper",
    'require("node:child_process").spawn(process.execPath, ["copy", String(process.ppid)], { stdio: "inherit" });',
  );
  for (const [program, action, file] of [
    ["maintenance", "backup", "copy"],
    ["update", "stopped", "wrapper"],
  ] as const) {
    const result = local(program, action, process.execPath, file);
    assert.match(result.stdout, /stopping under lock/);
    assert.equal(result.status, 1);
  }
});

// The launcher clears its list just before it releases the start lock. Let a backup poll between the two.
async function pausedBackup(t: TestContext, change?: (home: Awaited<ReturnType<typeof managedHome>>) => void) {
  const home = await managedHome(t);
  const { start, path, put, healthy, at, root, env } = home;
  await start("up");
  put("partial", healthy);
  put("mounted", "db");
  const id = randomUUID();
  const launcher = { name: "factory:up", pid: process.pid, since: "today", maintenance: id };
  writeFileSync(at.running, JSON.stringify([launcher]));
  // What a launcher after a resume says while it runs. The file has the last word of the one that stopped.
  const additions = (state: object) =>
    writePrivate(
      join(at.home, "readiness.json"),
      JSON.stringify({ served: [], ready: [], additions: { open: false, ...state } }),
    );
  additions({ because: "restart_needed" });
  using lock = new DatabaseSync(join(at.home, "start.lock"));
  lock.exec("BEGIN EXCLUSIVE");
  const child = spawn(process.execPath, ["deploy/local/maintenance.ts", "backup", "true"], {
    cwd: root,
    env,
    timeout: 15_000,
  });
  let stderr = "";
  child.stderr.on("data", (chunk) => {
    stderr += chunk;
  });
  const result = once(child, "close");
  additions({ because: "maintenance", busy: false, holdSince: await newHold(at.home) });
  const until = Date.now() + 10_000;
  while (!existsSync(path(id)) && Date.now() < until && child.exitCode === null) await pause(25);
  change?.(home);
  renameSync(path(id), path("resume"));
  // Replaced whole, as the launcher does. A half-written file ends the backup.
  writePrivate(at.running, "[]");
  if (!change) await pause(750);
  lock.close();
  const [code] = await result;
  return { code, stderr };
}

test("backup waits for the paused launcher to release the lock", async (t) => {
  assert.deepEqual(await pausedBackup(t), { code: 0, stderr: "" });
});

test("backup detects a new file while the launcher stops", async (t) => {
  const result = await pausedBackup(t, ({ projectFile }) => projectFile(2));
  assert.equal(result.code, 1);
  assert.match(result.stderr, /project files changed/);
});

test("backup detects a changed installation with the same project files", async (t) => {
  const result = await pausedBackup(t, ({ at }) => {
    const file = join(at.home, "installation.json");
    writePrivate(file, JSON.stringify({ ...JSON.parse(readFileSync(file, "utf8")), projectId: id(2) }));
  });
  assert.equal(result.code, 1);
  assert.match(result.stderr, /project selection changed/);
});

// A PID reused since a crash and a recovery that sat out cannot answer a pause request.
test("backup refuses a stale launcher and degraded recovery never advertises pause", async (t) => {
  const { start, at, local, put, healthy } = await managedHome(t);
  await start("up");
  put("partial", healthy);
  put("mounted", "db");
  const launcher = { name: "factory:up", pid: process.pid, since: "yesterday", maintenance: randomUUID() };
  writeFileSync(at.running, JSON.stringify([launcher]));
  assert.match(local("maintenance", "backup", "true").stderr, /Cannot identify the running launcher/);
  writeFileSync(at.running, "[]");
  put("fail", "inventory unavailable");
  let advertised: unknown;
  const { text } = await start("resume", () => {
    advertised = JSON.parse(readFileSync(at.running, "utf8"))[0].maintenance;
  });
  assert.match(text, /without its proxy/);
  assert.equal(advertised, undefined);
});

// A worker crash starts teardown. A pause arriving while the board shuts down cannot authorize a restart.
test("a crashing launcher stops accepting pauses before teardown", async (t) => {
  const { put, path, run } = await managedHome(t);
  put("apps/worker/src/main.ts", 'console.log("Worker ready here"); setTimeout(() => process.exit(1), 1000)');
  put(
    "board/main.js",
    `
    import { readFileSync, writeFileSync } from "node:fs";
    process.on("SIGTERM", () => {
      const [launcher] = JSON.parse(readFileSync("../.factory/running.json", "utf8"));
      writeFileSync("../.factory/maintenance/" + launcher.maintenance, "pause");
      console.log("pause requested");
      setTimeout(() => process.exit(), 750);
    });
    console.log("Board ready: loopback");
    setInterval(() => {}, 1000);
  `,
  );
  const result = run("up");
  assert.match(result.stdout, /The factory runs.*Stopping board.*pause requested/s);
  assert.match(result.stderr, /worker ended/);
  assert.equal(existsSync(path("resume")), false);
});

// Stop in the last recovery step, leaving no time for a polling watcher before the API starts.
test("an owner stop during recovery prevents maintenance from starting services", async (t) => {
  const { start, path, put, root, env, run, at, requestResume } = await managedHome(t);
  await start("up");
  requestResume();
  // A killed launcher may have left the same request without ever finishing a clean pause.
  writeFileSync(at.running, JSON.stringify([{ name: "factory:up", pid: process.pid, since: "yesterday" }]));
  assert.match(run("resume", "--maintenance").stderr, /did not stop cleanly/);
  writeFileSync(at.running, "[]");
  const inventory = "apps/migrate/src/main.ts";
  put(
    inventory,
    readFileSync(join(root, inventory), "utf8") +
      `
    import { execFileSync } from "node:child_process";
    execFileSync(process.execPath, ["deploy/local/maintenance.ts", "stop"], { env: { HOME: ${JSON.stringify(env.HOME)} } });
  `,
  );
  const result = run("resume", "--maintenance");
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /Recovery check: consistent/);
  assert.equal(existsSync(path("resume")), false);
  assert.doesNotMatch(result.stdout, /Starting (API|board|proxy|runner|worker)/);
});

// A damaged maintenance directory must not turn Ctrl-C into an abrupt launcher exit.
test("owner stop still tears down the factory if cancellation fails", async (t) => {
  const { path, put, run, requestResume } = await managedHome(t);
  requestResume();
  put(
    "apps/migrate/src/main.ts",
    `
    import { chmodSync } from "node:fs";
    chmodSync(${JSON.stringify(path(""))}, 0o755);
    process.kill(process.ppid, "SIGINT");
    setTimeout(() => {}, 1000);
  `,
  );
  const result = run("up");
  assert.match(result.stderr, /maintenance/);
  assert.match(result.stdout, /Undoing local stack.*The factory is stopped/s);
  chmodSync(path(""), 0o700);
  assert.match(run("resume", "--maintenance").stderr, /did not stop cleanly/);
});

// Publish while the real launcher or update is waiting for one of its subprocesses.
const reportIncident = (home: string) => `
  import { writeFileSync } from "node:fs";
  writeFileSync(${JSON.stringify(join(home, "incident.json"))}, ${JSON.stringify(openRegister())}, { mode: 0o600 });
`;

test("an incident during prerequisites fails startup and warns about admission", (t) => {
  const { at, run, put } = recoveryHome(t);
  put("packages/platform/scan/scripts/fetch-gitleaks.ts", `${reportIncident(at.home)}console.log("/scanner")`);
  const result = run("up", "--after-update");
  assert.equal(result.status, 1);
  assert.match(result.stderr, /incident register.*Admission may be open/s);
  assert.doesNotMatch(result.stdout, /Starting/);
});

for (const action of ["resume", "legacy"]) {
  test(`an incident during inventory prevents ${action} from reporting success`, async (t) => {
    const { at, run, start, local, put, root } = recoveryHome(t);
    if (action === "resume") {
      await start("up");
      put("mounted", "");
    }
    const inventory = "apps/migrate/src/main.ts";
    put(inventory, readFileSync(join(root, inventory), "utf8") + reportIncident(at.home));
    const result = action === "resume" ? run(action) : local("update", action);
    assert.equal(result.status, 1, result.stdout);
    assert.match(result.stderr, /incident register/);
    assert.doesNotMatch(result.stdout, /Starting API|The factory runs/);
  });
}

// A broken database must not stand between detection and shutdown. Send no signal to the launcher.
test("an offline incident stops the running group and blocks every restart and copy", async (t) => {
  const { local, run, start, path, put, root, requestResume } = await managedHome(t);
  const detected = randomUUID();
  let stopped: ReturnType<typeof local> | undefined;
  const { text } = await start("up", () => {
    requestResume();
    put("calls", "");
    put("apps/migrate/src/main.ts", "process.exit(1)");
    put("apps/api/src/main.ts", "process.exit(1)");
    stopped = local("incident", "stop", PROJECT, detected, "empty");
    return "incident";
  });
  assert.equal(stopped?.status, 0, stopped?.stderr);
  assert.match(text, /Stopping worker.*Stopping API.*incident register/s);
  assert.equal(existsSync(path("resume")), false);
  assert.doesNotMatch(readFileSync(join(root, "calls"), "utf8"), /compose up|inventory|migrate|login/);
  const record = JSON.parse(readFileSync(path("register.json"), "utf8"));
  assert.equal(record.cases[0].detectionId, detected);
  for (const result of [
    run("up"),
    run("up", "--after-update"),
    run("resume"),
    run("resume", "--maintenance"),
    local("maintenance", "backup", "true"),
    local("update", "stopped", "true"),
  ]) {
    assert.equal(result.status, 1);
    assert.match(result.stderr, /incident register/);
  }
});

test("stop rejects a misplaced value before writing the register or printing it", (t) => {
  const { local, at } = recoveryHome(t);
  for (const project of ["misplaced-value", PROJECT.toUpperCase()]) {
    const result = local("incident", "stop", project, randomUUID(), "empty");
    assert.equal(result.status, 1);
    assert.equal(result.stdout, "");
    assert.ok(!result.stderr.includes(project));
    assert.ok(!existsSync(join(at.home, "incident.json")));
  }
});

test("a missing selected volume permits shutdown but prevents confirmation", async (t) => {
  const { local, put, putJson, root, env } = await managedHome(t);
  const id = randomUUID();
  putJson("volumes", []);
  put("calls", "");
  const stop = local("incident", "stop", PROJECT, id, "empty");
  assert.equal(stop.status, 0, stop.stderr);
  assert.match(readFileSync(join(root, "calls"), "utf8"), /compose down/);
  Object.assign(env, { FACTORY_TOKEN: "synthetic" });
  assert.equal(local("incident", "false-positive", id).status, 1);
  assert.doesNotMatch(readFileSync(join(root, "calls"), "utf8"), /compose up/);
});

test("even without maintenance or Docker the incident persists and rejects free text", (t) => {
  const { local, put, at, run } = recoveryHome(t);
  put("bin/docker", "#!/bin/sh\nexit 1\n");
  const path = join(at.home, "incident.json");
  const bad = local("incident", "stop", PROJECT, randomUUID(), "unstructured");
  assert.equal(bad.status, 1);
  assert.doesNotMatch(bad.stdout + bad.stderr, /unstructured/);
  assert.equal(existsSync(path), false);
  const stopped = local("incident", "stop", PROJECT, randomUUID(), randomUUID());
  assert.equal(stopped.status, 1, "cannot attest shutdown");
  assert.match(stopped.stdout, /Starts are blocked/);
  assert.equal(statSync(path).mode & 0o777, 0o600);
  assert.match(run("up").stderr, /incident register/);
});

async function confirmation(t: TestContext) {
  const home = await managedHome(t);
  const { local, start, put, putJson, containers, env } = home;
  await start("up");
  const one = randomUUID();
  const incident = (...args: string[]) => local("incident", ...args);
  assert.equal(incident("stop", PROJECT, one, "empty").status, 0);
  Object.assign(env, { FACTORY_TOKEN: "synthetic" });
  putJson(
    "containers",
    containers.filter((c) => c.Id === "db"),
  );
  put("calls", "");
  return { ...home, incident, one };
}

test("interrupting Postgres startup cancels confirmation and takes the stack down", async (t) => {
  const { incident, one, put, root } = await confirmation(t);
  put("interrupt", "");
  const result = incident("false-positive", one);
  assert.equal(result.status, 1);
  assert.match(readFileSync(join(root, "calls"), "utf8"), /compose up .* postgres\ncompose down/);
});

test("a signal during shutdown leaves the incident open even after a successful answer", async (t) => {
  const { incident, one, path, put, root } = await confirmation(t);
  put("apps/api/src/main.ts", 'import { writeFileSync } from "node:fs"; writeFileSync("closing", "");');
  const result = incident("false-positive", one);
  assert.equal(result.status, 1);
  assert.equal(readFileSync(join(root, "mounted"), "utf8"), "");
  assert.equal(JSON.parse(readFileSync(path("register.json"), "utf8")).incident, "open");
});

test("interrupting the confirmation prompt stops its child and takes Postgres down", async (t) => {
  const { incident, one, path, put, root } = await confirmation(t);
  put(
    "apps/api/src/main.ts",
    `
    import { appendFileSync } from "node:fs";
    process.on("SIGTERM", () => { appendFileSync("calls", "cancelled\\n"); process.exit(0); });
    process.kill(process.ppid, "SIGHUP");
    setTimeout(() => {}, 1500);
  `,
  );
  const result = incident("false-positive", one);
  assert.equal(result.status, 1);
  assert.match(readFileSync(join(root, "calls"), "utf8"), /compose up .* postgres.*cancelled\ncompose down/s);
  assert.equal(JSON.parse(readFileSync(path("register.json"), "utf8")).incident, "open");
});

// Stand in for the terminal, leaving the real start lock, register, selection and storage checks in place.
test("only a successful owner answer clears its detection and removal leaves the stop in place", async (t) => {
  const { incident, one, path, put, root } = await confirmation(t);
  const two = randomUUID();
  const entry = randomUUID();
  const record = () => JSON.parse(readFileSync(path("register.json"), "utf8"));
  assert.equal(incident("false-positive", randomUUID()).status, 1);
  assert.equal(readFileSync(join(root, "calls"), "utf8"), "");
  put("apps/api/src/main.ts", "process.exit(1)");
  assert.equal(incident("false-positive", one).status, 1);
  assert.equal(record().cases[0].clearedAt, undefined);
  put(
    "apps/api/src/main.ts",
    `
    if (process.argv[2] !== "incident" || process.env.FACTORY_APPROVAL_CODE !== "false" ||
        !process.env.FACTORY_INCIDENT_SCOPE || !process.env.FACTORY_INCIDENT_REGISTER ||
        !process.env.FACTORY_TOKEN) process.exit(1);
  `,
  );
  assert.equal(incident("false-positive", one).status, 0);
  assert.equal(record().incident, "clear");
  assert.equal(incident("stop", PROJECT, one, "empty").status, 0);
  assert.equal(incident("stop", PROJECT, two, entry).status, 0);
  assert.equal(incident("false-positive", one).status, 0);
  assert.equal(record().incident, "open");
  const reference = randomUUID();
  assert.equal(incident("rotation", two, new Date().toISOString(), reference).status, 0);
  assert.ok(!JSON.stringify(record()).includes(reference));
  assert.equal(incident("confirm", two, "empty").status, 1);
  assert.equal(incident("confirm", two, entry).status, 0);
  assert.equal(incident("stop", PROJECT, two, entry).status, 0);
  assert.equal(incident("false-positive", two).status, 1);
  assert.equal(record().incident, "open");
  const calls = readFileSync(join(root, "calls"), "utf8");
  assert.match(calls, /compose up .*--no-deps .*--pull never .* postgres\n/);
  assert.ok(calls.lastIndexOf("compose down") > calls.lastIndexOf("compose up"));
  assert.doesNotMatch(calls, /compose up .*temporal|migrate|login/);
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
    ${capture('"runner"', `Runner ready for ${id(4)} on host local-${PORT}`)}`,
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
  const served = [PROJECT, id(3), id(4), id(6)];
  const names = { [PROJECT]: "factory", [id(3)]: "repo3", [id(4)]: "repo4", [id(6)]: "repo6" };
  const additions = { open: false, because: "maintenance" };
  assert.deepEqual(initial, { bootId, served, ready: [], names, additions });
  // Whether the queue is open by then depends on when the stand-in looks. Other tests wait for that.
  const { additions: _, ...admission } = read("admission");
  assert.deepEqual(admission, { bootId, served, ready: [id(4)], names });
  assert.deepEqual(read("stop"), initial);
  projectFile(4);
  put("mounted", "");
  assert.match(run("resume").stderr, /differ from the last successful setup/);
});

test("archive verifies the selected storage, maintenance pause, host and workflows", async (t) => {
  const { start, run, put, putJson, data, env, requestResume, healthy } = await managedHome(t);
  await start("up");
  Object.assign(env, { FACTORY_TOKEN: "synthetic" });
  put("apps/api/src/bindings/project-archive.ts", 'export const archiveCommand = () => "archived";');
  put("apps/api/src/bindings/projects.ts", "export const setupMessage = String;");
  const archive = () => run("project", "archive", PROJECT);
  put("partial", healthy);
  put("mounted", "other");
  assert.match(archive().stderr, /Another container/);
  put("mounted", "db");
  const host = join(data, PROJECT, "host");
  mkdirSync(host, { recursive: true });
  for (const name of ["active.json", "active-run.json"]) {
    const active = join(host, name);
    writeFileSync(active, "{}");
    assert.match(archive().stderr, /host cleanup/);
    rmSync(active);
  }
  putJson("temporal", { running: [{}] });
  assert.match(archive().stderr, /running workflows/);
  putJson("temporal", { [`proj-${PROJECT}`]: "missing_namespace" });
  assert.match(archive().stderr, /Cannot inspect workflows/);
  putJson("temporal", {});
  assert.equal(archive().stdout.trim(), "archived");
  requestResume();
  assert.match(archive().stderr, /maintenance/);
});

test("an offline archive leaves other projects recoverable and history readable without a file", async (t) => {
  const { start, put, putJson, read, projectFile, snapshot, at, local } = recoveryHome(t);
  projectFile(2);
  await start("up");
  const installed = snapshot({ lifecycle: "archived" });
  installed.projects.push(...snapshot({ projectId: id(2) }).projects);
  putJson("inventory", installed);
  putJson("temporal", { [`proj-${PROJECT}`]: "missing_namespace" });
  put("mounted", "");
  const resumed = await start("resume");
  assert.match(resumed.text, /Recovery check: consistent/);
  assert.equal(read("api").env.FACTORY_PROJECTS, id(2));
  assert.equal(read("api").env.FACTORY_ARCHIVED_PROJECTS, PROJECT);
  put("mounted", "db");
  assert.equal(local("update", "stopped").status, 0);
  rmSync(join(at.home, "project.yaml"));
  await start("up");
  assert.equal(read("api").env.FACTORY_ARCHIVED_PROJECTS, PROJECT);
});

test("a replacement can reuse an archived repository, team and profile without its approval code", async (t) => {
  const { start, run, put, putJson, read, projectFile, snapshot, local, healthy, env, containers } = recoveryHome(t);
  await start("up");
  projectFile(1, (text) => text.replace("approvalCode: false", "approvalCode: true"));
  putJson("inventory", snapshot({ lifecycle: "archived" }));
  // Only the database knows of an archive.
  assert.match(run("up").stderr, /stepup enroll.*If one of these projects is archived, run pnpm stack:up/s);
  put("partial", healthy);
  await start("up");
  projectFile(2, (text) => text.replace("repo2", "repo1").replace("team2", "team1").replace("claude-test", "other"));
  await start("up");
  assert.equal(read("api").env.FACTORY_PROJECTS, id(2));
  put("mounted", "");
  put("partial", "");
  await start("resume");
  assert.equal(read("api").env.FACTORY_PROJECTS, id(2));
  put("mounted", "db");
  put("partial", healthy);
  const check = local("check");
  assert.equal(check.status, 0, check.stderr);
  const detected = randomUUID();
  assert.equal(local("incident", "stop", id(2), detected, "empty").status, 0);
  Object.assign(env, { FACTORY_TOKEN: "synthetic" });
  putJson(
    "containers",
    containers.filter((c) => c.Id === "db"),
  );
  put("apps/api/src/main.ts", 'if (process.env.FACTORY_APPROVAL_CODE !== "false") process.exit(1);');
  // Archived files alone cannot decide approval for an active project with no file.
  const missing = snapshot({ lifecycle: "archived" });
  missing.projects.push(...snapshot({ projectId: id(2), lifecycle: "archived" }).projects);
  missing.projects.push(...snapshot({ projectId: id(3) }).projects);
  putJson("inventory", missing);
  assert.equal(local("incident", "false-positive", detected).status, 1);
  putJson("inventory", snapshot({ lifecycle: "archived" }));
  const cleared = local("incident", "false-positive", detected);
  assert.equal(cleared.status, 0, cleared.stderr);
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
  assert.equal(env.FACTORY_ARCHIVED_PROJECTS, [PROJECT, id(2)].join(","));
  for (const key of ["FACTORY_PROJECTS", "FACTORY_RUNNER_PORT", "FACTORY_MCP_PORT", "FACTORY_APPROVAL_CODE"])
    assert.equal(env[key], undefined);
  assert.deepEqual(read("admission").ready, []);
});

test("incompatible approval switches stop the start before setup", (t) => {
  const { projectFile, run, put } = recoveryHome(t);
  projectFile(1, (text) => text.replace("passthrough: false", "passthrough: true"));
  put("apps/worker/src/main.ts", "process.exit(1)");
  for (const field of ["approvalCode", "passthrough"]) {
    projectFile(2, (text) => text.replace(`${field}: false`, `${field}: true`));
    const { status, stdout, stderr } = run("up");
    assert.equal(status, 1);
    assert.match(stderr, field === "approvalCode" ? /same approvalCode/ : /passthrough: true in one project at most/);
    assert.doesNotMatch(stdout, /Starting project setup/);
  }
});

// The board is optional, so without one the rest has to run, and the owner has to read how to get one.
test("a missing board leaves the API and workers running without a board login or address", async (t) => {
  const { env, start, run } = recoveryHome(t);
  env.FACTORY_BOARD_APP = "";
  const { text, calls } = await start("up");
  assert.match(text, /Starting API.*Starting worker.*Starting runner/s);
  assert.match(text, /No board is installed.*pnpm factory:board install/);
  assert.doesNotMatch(text, /Starting board|Board: http/);
  assert.deepEqual(loginsMade(calls), ["factory-up", "factory-terminal"]);
  assert.match(run("board").stderr, /No board is installed/);
});

// The board's address is missing then, so the owner has to read why.
test("a start that gets no board login runs the rest and says that the board is off", async (t) => {
  const { put, root, start } = recoveryHome(t);
  const api = "apps/api/src/main.ts";
  const usual = readFileSync(join(root, api), "utf8");
  put(api, `if (process.argv.slice(3, 5).join(" ") === "create factory-board") process.exit(1);\n${usual}`);
  const { text } = await start("up");
  assert.match(text, /Starting API.*Starting worker.*Starting runner/s);
  assert.match(text, /The factory could not make a board login, so the board is off\./);
  assert.doesNotMatch(text, /Starting board|Board: http/);
});

test("an incompatible board is skipped", async (t) => {
  const { root, env, start, put, putJson, run } = recoveryHome(t);
  Object.assign(env, { FACTORY_BOARD_APP: join(root, "built") });
  put("built/main.js", 'console.log("unexpected board")');
  const manifest = { client: "web", version: "2.0.0", program: "main.js", start: 1, contract: "1.99.0" };
  putJson("built/factory-client.json", manifest);
  const { text, calls } = await start("up");
  assert.match(text, /Board 2\.0\.0 .*contract 1\.99\.0.*contract 1\.\d+\.\d+.*pnpm factory:board install/);
  assert.doesNotMatch(text, /Starting board|Board: http/);
  assert.deepEqual(loginsMade(calls), ["factory-up", "factory-terminal"]);
  putJson("built/factory-client.json", { ...manifest, contract: "1.0.0", start: 2 });
  assert.match(run("board").stderr, /start 2.*start 1/);
  put("built/factory-client.json", "{");
  assert.match(run("board").stderr, /cannot check the board/);
});

test("the installed board gets the settings and prints codes", async (t) => {
  const { at, run, start, env } = recoveryHome(t);
  env.FACTORY_BOARD_APP = "";
  const app = join(repository, "scripts/stand-in-board");
  const release = execFileSync("tar", ["--format=ustar", "-czf", "-", "-C", app, "main.js", "factory-client.json"]);
  const digest = `sha256:${createHash("sha256").update(release).digest("hex")}`;
  const asset = { name: "factory-web-1.0.0.tgz", digest };
  t.mock.method(globalThis, "fetch", async (url: string) =>
    url.endsWith("/latest") ? Response.json({ tag_name: "v1.0.0", assets: [asset] }) : new Response(release),
  );
  await installBoard(at.home);
  const { text } = await start("up");
  assert.match(text, new RegExp(`Board ready: http://factory.localhost:${PORT + 3}`));
  assert.match(run("board").stdout, new RegExp(`Stand-in code for port ${PORT + 3}`));
  writeFileSync(join(at.home, "clients/web/1.0.0/main.js"), 'console.log("unexpected board")');
  assert.match(run("board").stderr, /cannot check the installed board/);
  Object.assign(env, { FACTORY_BOARD_APP: app });
  assert.match(run("board").stdout, new RegExp(`Stand-in code for port ${PORT + 3}`));
});

test("a single project keeps its runner settings and messages with a fresh boot on resume", async (t) => {
  const { start, put, read } = recoveryHome(t);
  put("apps/runner/src/main.ts", capture('"runner"', `Runner ready for ${PROJECT} on host local-${PORT}`));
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
  const message = `The factory runs. API: http://127.0.0.1:${PORT}. Stop it with Ctrl-C.\nBoard: http://factory.localhost:${PORT + 3}. A new browser needs a code. Get one with: pnpm factory:board\n`;
  const waiting = `New tickets for ${PROJECT} are closed until the API confirms program checks. `;
  assert.ok(text.includes(message.replace("API:", `${waiting}API:`)), text);
  assert.equal(read("runner").FACTORY_ALLOWED_HOSTS, "legacy.example.org");
  assert.equal(read("runner").FACTORY_PROJECT_HOSTS, undefined);
  const first = read("admission");
  assert.deepEqual(first.ready, [PROJECT]);
  put(
    "apps/runner/src/main.ts",
    `
    console.log("Runner ready for ${PROJECT} on host local-${PORT}");
    console.log("API confirmed program checks for ${PROJECT}: 1 passed.");
    setInterval(() => {}, 1000);`,
  );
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
test("two named projects serve open work together and resume without inheriting legacy hosts", async (t) => {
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
    import { readFileSync, writeFileSync } from "node:fs";
    const id = process.env.FACTORY_PROJECTS;
    writeFileSync("runner-" + id, JSON.stringify(process.env));
    console.log("Runner ready for " + id + " on host local-${PORT}");
    if (id === "${id(2)}") {
      const check = setInterval(() => {
        const { ready } = JSON.parse(readFileSync(${JSON.stringify(join(at.home, "readiness.json"))}, "utf8"));
        if (!ready.includes(id)) return;
        clearInterval(check);
        console.error("API confirmed program checks for " + id + ": 1 passed.");
      }, 10);
    }
    setInterval(() => {}, 1000);`,
  );
  // The old first project is gone and the former second now uses settings.json.
  mkdirSync(at.proxy, { recursive: true });
  for (const name of ["settings", id(2), id(4)]) writeFileSync(join(at.proxy, `${name}.json`), "stale");
  for (const verb of ["up", "resume"]) {
    if (verb === "resume") put("mounted", "");
    const { calls, text } = await start(verb);
    assert.equal(calls.includes("project setup"), verb === "up");
    assert.equal(read("api").env.FACTORY_PROJECTS, projects.join(","));
    assert.ok(calls.includes("FACTORY_PROXY_SETTINGS=/settings"));
    assert.deepEqual(
      calls.split("\n").filter((line) => line.startsWith(at.proxy)),
      [],
    );
    for (const [i, project] of projects.entries()) {
      const runner = read(`runner-${project}`);
      const file = i ? `${project}.json` : "settings.json";
      assert.deepEqual(parseHostSettings(runner).proxy?.hosts, []);
      assert.equal(runner.FACTORY_PROXY_SETTINGS, join(at.proxy, file));
      assert.ok(!calls.includes(`/settings/${file}`));
    }
    assert.deepEqual(read("admission").ready, projects, text);
    assert.ok(text.includes(`New tickets for ${id(3)} are closed until the API confirms program checks.`), text);
  }
});

// Why: one gate covers the installation. A project left out must keep it closed, or the owner would never learn of it.
test("an update closes the served projects before the API and reopens them only when all can serve", async (t) => {
  const { at, start, put, putJson, projectFile, env } = recoveryHome(t);
  projectFile(2);
  const projects = `${PROJECT},${id(2)}`;
  // Reopening beside an archived project reads the stack's settings again. They can come from the caller's variables.
  Object.assign(env, { POSTGRES_PORT: "25432", FACTORY_TOKEN: "caller" });
  const hold = holdPath(at.home);
  const gate = (name: string) =>
    `import { appendFileSync } from "node:fs"; appendFileSync("calls", "${name} " + process.env.FACTORY_PROJECTS + "\\n");`;
  put("deploy/local/close.ts", gate("close"));
  put(
    "deploy/local/update.ts",
    `${gate("reopen")} if (process.env.POSTGRES_PORT !== "25432" || process.env.FACTORY_TOKEN === "caller") process.exit(1);
    import { rmSync } from "node:fs"; rmSync(${JSON.stringify(hold)});`,
  );
  put(
    "apps/runner/src/main.ts",
    `console.log("Runner ready for " + process.env.FACTORY_PROJECTS + " on host local-${PORT}"); setInterval(() => {}, 1000);`,
  );
  const complete = await start("up", undefined, "--after-update");
  assert.match(complete.calls, new RegExp(`close ${projects}\ndata [^]*reopen ${projects}\n`));
  assert.doesNotMatch(complete.text, /New starts remain closed/);
  put(`fail-${id(2)}`, "");
  assert.ok(!existsSync(hold));
  const partial = await start("up", undefined, "--after-update");
  assert.match(partial.calls, new RegExp(`close ${PROJECT}\ndata `));
  assert.doesNotMatch(partial.calls, /reopen/);
  assert.match(partial.text, /The factory runs.*New starts remain closed/s);
  // The owner reads which project it is and how to go on without it. The test of the drain runs that command.
  assert.ok(partial.text.includes(`Not running: repo2 (${id(2)}).`), partial.text);
  assert.ok(partial.text.includes(`run: FACTORY_PROJECTS=${PROJECT} node deploy/local/update.ts abort`), partial.text);
  // No drain came before this start. It closed admission, so additions stay closed with it.
  const update = readFileSync(hold, "utf8");
  assert.deepEqual(JSON.parse(update).projects, projects.split(","));

  // The project's file is gone. Those that are left must not end the update without the owner.
  rmSync(join(at.home, "projects/repo2.yaml"));
  const stored = (lifecycle: string) =>
    putJson("inventory", {
      projects: [
        { projectId: PROJECT, lifecycle: "active" },
        { projectId: id(2), lifecycle },
      ],
    });
  stored("active");
  const lost = await start("up", undefined, "--after-update");
  assert.doesNotMatch(lost.calls, /reopen/);
  assert.ok(lost.text.includes(`Projects of the update without a project file: ${id(2)}.`), lost.text);
  assert.match(lost.text, /New starts remain closed/);
  assert.equal(readFileSync(hold, "utf8"), update);
  stored("archived");
  assert.match((await start("up", undefined, "--after-update")).calls, /reopen/);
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
  assert.doesNotMatch(result.stdout, /Starting (API|worker|runner)/);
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

test("a used installation refuses unsuitable projects before it changes anything", async (t) => {
  const { at, projectFile, run, start, put, healthy, root } = recoveryHome(t);
  await start("up");
  const key = readFileSync(join(at.runner, "key"), "utf8");
  const refused = (why: RegExp) => {
    for (const stack of [healthy, ""]) {
      put("partial", stack);
      put("calls", "");
      const { status, stderr } = run("up");
      assert.equal(status, 1);
      assert.match(stderr, why);
      assert.equal(readFileSync(join(at.runner, "key"), "utf8"), key);
      assert.doesNotMatch(readFileSync(join(root, "calls"), "utf8"), /login|migrate|stack-up/);
    }
  };
  projectFile(1, (text) => text.replace("approvalCode: false", "approvalCode: true"));
  refused(/stepup enroll/);
  projectFile(1);
  projectFile(2, (text) => text.replace("repo2", "repo1"));
  refused(/repo2\.yaml.*repository/);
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
    console.log("${role === "worker" ? "Worker" : "Runner"} ready for " + id + " on host local-${PORT}");`;
  for (const role of ["worker", "runner"]) put(`apps/${role}/src/main.ts`, program(role));
  const { text } = await start("up", () => "crash");
  assert.deepEqual(read("admission").ready, [PROJECT, id(2)]);
  assert.deepEqual(read("survivors").ready, [id(2)]);
  assert.deepEqual(read("survivors").served, [PROJECT, id(2)]);
  assert.deepEqual(read("stop").ready, []);
  assert.ok(text.includes(`runner ${id(2)} ended with exit code 2`), text);
});
