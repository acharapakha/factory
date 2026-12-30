// The start after an outage: the real launcher in a disposable checkout, with small programs in place of the real ones.

import { afterEach, describe, expect, it, mock, spyOn } from "bun:test";
import { createHash, randomUUID } from "node:crypto";
import { chmodSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { standInFor } from "@acharapakha/factory-testkit-processes";
import { detection } from "../../../apps/api/src/bindings/incident-case.ts";
import { sandboxHosts } from "../../../apps/runner/src/bindings/network.ts";
import { parseHostSettings, parseRunnerConfig } from "../../../apps/runner/src/bindings/runner.ts";
import { verifyRoute, WORKFLOW_TYPE } from "../../../packages/platform/temporal/src/routes.ts";
import { installBoard } from "../board.ts";
import { writePrivate } from "../factory.ts";
import { quarantine } from "../incident.ts";
import { onlyMaintenance, readAdditionHold } from "../maintenance.ts";
import { inspectWork } from "../recovery.ts";
import { cleanHomes, IMAGE, id, recoveryHome as makeRecoveryHome, PORT, PROJECT, repository } from "./home.ts";
import { webRequests } from "./releases.ts";

const recoveryHome = () => makeRecoveryHome(undefined, standInFor);

const openRegister = (identity = { installation: randomUUID(), generation: 0 }) =>
  JSON.stringify({ ...identity, incident: "open", cases: [detection([PROJECT, randomUUID(), "empty"], randomUUID())] });

/** The names of the logins that a start made, in order. */
const loginsMade = (calls: string) => Array.from(calls.matchAll(/^login create (.*)$/gm), ([, device]) => device);

type Inventory = Exclude<Awaited<ReturnType<Parameters<typeof inspectWork>[2]>>, string>;
type ProjectInventory = Inventory["projects"][number];
type Lookup = NonNullable<Parameters<typeof inspectWork>[3]>;
type Inspection = Awaited<ReturnType<Lookup>>[number];
type Presence = Extract<Inspection, { state: "registered" }>["workflows"][number]["presence"];
type OpenStatus = Extract<Presence, { state: "open" }>["status"];

function inventory(rows: Partial<ProjectInventory> = {}): Inventory {
  return {
    state: "complete",
    projects: [
      {
        projectId: PROJECT,
        lifecycle: "active",
        intakes: [],
        items: [],
        runs: [],
        stepIds: [],
        deliveries: [],
        approvals: [],
        turns: [],
        effects: [],
        endedItemIds: [],
        endedRunIds: [],
        endedStepIds: [],
        ...rows,
      },
    ],
  };
}

function temporal(open: Readonly<Record<string, OpenStatus>> = {}): Lookup {
  return async (_, requests) =>
    requests.map(({ projectId, routes }) => ({
      projectId,
      namespace: `proj-${projectId}`,
      state: "registered",
      running: [],
      workflows: routes.map((route) => {
        const target = verifyRoute(route);
        const status = open[route.workflowId];
        const presence: Presence =
          status === undefined
            ? { state: "missing" }
            : {
                state: "open",
                status,
                started: [],
                runId: randomUUID(),
                type: WORKFLOW_TYPE[target.kind] ?? expect.unreachable(),
                taskQueue: route.taskQueue,
              };
        return { route, target, presence };
      }),
    }));
}

async function managedHome(prepare?: (home: ReturnType<typeof recoveryHome>) => void) {
  const home = recoveryHome();
  prepare?.(home);
  const { at, start, local, put, putJson, compose, volumes, containers, onProgram } = home;
  await start("up");
  put("mounted", "");
  const init = await local("maintenance", "init");
  expect(init.status, init.stderr).toBe(0);
  const path = (name: string) => join(at.home, "maintenance", name);
  const selection = path("selection.json");
  const record = JSON.parse(readFileSync(selection, "utf8"));
  const volume = volumes.find((v) => v.Name === compose.volumes["postgres-data"].name);
  if (!volume) expect.unreachable();
  expect(record.volumes["postgres-data"].name).toBe(volume.Name);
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
  onProgram("stack up", () => {
    put("mounted", "db");
  });
  onProgram("stack down", () => {
    put("mounted", "");
    put("partial", "");
  });
  put("volume", "selected-db");
  const requestResume = () =>
    writeFileSync(path("resume"), JSON.stringify({ ...record["x-factory"], volume: "selected-db" }), { mode: 0o600 });
  return { ...home, path, data, requestResume };
}

const nextTurn = () => new Promise<void>((resolve) => setImmediate(resolve));

const holdPath = (home: string) => join(home, "project-requests", "hold.json");

async function newHold(home: string, previous?: string) {
  const file = holdPath(home);
  const deadline = performance.now() + 30_000;
  while (performance.now() < deadline) {
    const since = readAdditionHold(file)?.since;
    if (since && since !== previous) return since;
    // A hold can be gone again within a millisecond, so look on every turn.
    await nextTurn();
  }
  expect.unreachable("Maintenance did not publish its hold.");
}

// The launcher clears its list just before it releases the start lock. Let a backup poll between the two.
async function pausedBackup(change?: (home: Awaited<ReturnType<typeof managedHome>>) => void) {
  const home = await managedHome();
  const { start, path, put, healthy, at, local, onSleep } = home;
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
  const lock = new DatabaseSync(join(at.home, "start.lock"));
  lock.exec("BEGIN EXCLUSIVE");
  let acknowledged = false;
  let changed = false;
  let polls = 0;
  onSleep(() => {
    const holdSince = readAdditionHold(holdPath(at.home))?.since;
    if (!acknowledged && holdSince) {
      additions({ because: "maintenance", busy: false, holdSince });
      acknowledged = true;
    } else if (!changed && existsSync(path(id))) {
      change?.(home);
      renameSync(path(id), path("resume"));
      writePrivate(at.running, "[]");
      changed = true;
    } else if (changed && ++polls === 2) lock.close();
  });
  const result = await local("maintenance", "backup", "true");
  expect(polls).toBe(2);
  return { code: result.status, stderr: result.stderr };
}

// Publish while the real launcher or update is waiting for one of its subprocesses.
const reportIncident = (home: string) => writeFileSync(join(home, "incident.json"), openRegister(), { mode: 0o600 });

async function confirmation() {
  const home = await managedHome();
  const { local, start, put, putJson, containers, env } = home;
  await start("up");
  const one = randomUUID();
  const incident = async (...args: string[]) => await local("incident", ...args);
  if ((await incident("stop", PROJECT, one, "empty")).status !== 0) expect.unreachable();
  Object.assign(env, { FACTORY_TOKEN: "synthetic" });
  putJson(
    "containers",
    containers.filter((c) => c.Id === "db"),
  );
  put("calls", "");
  return { ...home, incident, one };
}

describe("recovery", () => {
  afterEach(async () => {
    try {
      await cleanHomes();
    } finally {
      mock.restore();
    }
  });

  // Why: an ordinary start can change open work. A recovery must wait for Postgres, skip setup and let the
  // relay deliver owner commands even if the runner has no agent.
  it("resume checks the saved installation and starts only the existing services in order", async () => {
    const { at, start, put, putJson, run, volumes, onProgram } = recoveryHome();
    expect((await run("resume")).stderr).toMatch(/No readable record/);
    const setup = await start("up");
    expect(setup.calls).toMatch(/migrate\nproject inventory\nproject setup/);
    const key = () => readFileSync(join(at.runner, "key"), "utf8");
    const first = key();
    const record = join(at.home, "installation.json");
    if ((statSync(record).mode & 0o777) !== 0o600) expect.unreachable();
    expect(JSON.parse(readFileSync(record, "utf8")).commit).toBe("a".repeat(40));
    const previous = (since: string) =>
      writeFileSync(at.running, JSON.stringify([{ name: "API", pid: process.pid, since }]));
    previous("");
    expect((await run("resume")).stderr).toMatch(/Cannot identify a process/);
    previous("today");
    expect((await run("resume")).stderr).toMatch(/earlier start still runs/);
    previous("yesterday");
    put("mounted", "");
    put("head", "b".repeat(40));
    expect((await run("resume")).stderr).toMatch(/differ from the last successful setup/);
    put("head", "a".repeat(40));
    put("mounted", "other");
    expect((await run("resume")).stderr).toMatch(/Another container/);
    put("mounted", "");
    putJson("volumes", []);
    expect((await run("resume")).stderr).toMatch(/Missing or foreign volume/);
    putJson(
      "volumes",
      volumes.map((v) => ({ ...v, CreatedAt: "today" })),
    );
    expect((await run("resume")).stderr).toMatch(/differ from the last successful setup/);
    putJson("volumes", volumes);
    putJson("partial", { Service: "postgres", Health: "healthy" });
    const advice = (await run("resume")).stderr;
    expect(advice).toMatch(/runs only in part.*pnpm stack:down.*resume/s);
    expect(advice).not.toMatch(/stack:up/);
    put("partial", "");
    expect(key()).toBe(first);
    const { calls, text } = await start("resume");
    expect(key()).not.toBe(first);
    expect(calls).not.toMatch(/stack-up|bootstrap|schema|namespace|migrate|project setup/);
    expect(loginsMade(calls)).toStrictEqual(["factory-board", "factory-terminal"]);
    expect(calls).toMatch(/run --pull=never /);
    const phases = calls.split("\n").filter((line) => line.startsWith("compose up"));
    if (phases.length !== 4) expect.unreachable();
    for (const phase of phases) expect(phase).toMatch(/--no-deps --no-build --pull never --wait /);
    expect(phases.join("\n")).toMatch(/ postgres\n.* temporal\n.* temporal-ui nats jaeger\n.* trace-gate$/);
    expect(text).toMatch(
      /Recovery check: consistent.*Starting runner.*No agent.*Starting worker.*The factory runs without its runner/s,
    );
    onProgram("worker", () => ({ code: 1 }));
    expect((await run("resume")).stderr).toMatch(/worker ended with exit code 1/);
  });

  // Why: even a plausible answer is incomplete if the inspection failed. The owner can still see the board.
  it("a failed check leaves owner access and withholds the runner and worker", async () => {
    const { start, put, putJson, read } = recoveryHome();
    await start("up");
    put("mounted", "");
    put("fail", "Database inventory stopped. The database schema is newer than this build.");
    const { text } = await start("resume");
    expect(text).toMatch(/Waiting: .*schema is newer.*Recovery check: incomplete.*Starting API.*Starting board/s);
    expect(text).toMatch(/The factory runs without its proxy, runner and worker/);
    for (const key of ["FACTORY_RUNNER_PORT", "FACTORY_MCP_PORT"])
      if (read("api").env[key] !== undefined) expect.unreachable();
    expect(text).not.toMatch(/Starting (runner|worker)/);
    putJson("temporal", { [`proj-${PROJECT}`]: "missing_namespace" });
    const missing = await start("resume");
    expect(missing.text).toMatch(/namespace .* is missing.*divergent/s);
    expect(missing.text).not.toMatch(/Starting (runner|worker)/);
  });

  // Why: a start puts lost password files back, and nothing before that may need them. A database that can't be read still
  // leaves the owner the API.
  it("a resume restores the database passwords first and survives an unreadable database", async () => {
    const { at, start, put, onProgram } = recoveryHome();
    await start("up");
    put("mounted", "");
    rmSync(join(at.secrets, "postgres/factory_migrator"));
    expect((await start("resume")).text).toMatch(/Recovery check: consistent.*Starting runner/s);
    onProgram("migrate", () => ({ code: 1 }));
    onProgram("inventory", () => ({ code: 1 }));
    onProgram("directory", () => ({ code: 1 }));
    const { text } = await start("resume");
    expect(text).toMatch(/Recovery check: incomplete.*Cannot check which projects are archived.*Starting API/s);
    expect(text).not.toMatch(/Starting (runner|worker)/);
  });

  // Why: a missing history is expected only for a matching start still in the relay. Losing a later
  // namespace must not hide an earlier contradiction, even with no API running.
  it("the local report distinguishes pending starts, lost histories and unread projects", async () => {
    const { start, put, putJson, snapshot, run } = recoveryHome();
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
    put("mounted", "db");
    const pending = await run("recovery");
    expect(pending.status, pending.stderr).toBe(0);
    expect(pending.stdout).toMatch(/wi\/x awaits its start from the relay/);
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
    expect(resumed.text).toMatch(/run\/x is missing.*Starting worker/s);
    put("mounted", "db");
    const divergent = await run("recovery");
    if (divergent.status !== 1) expect.unreachable();
    expect(divergent.stdout).toMatch(/dispatch lost .* is dead.*wi\/ended is closed.*run\/x is missing.*divergent/s);
    putJson("inventory", { ...lost, state: "incomplete", unread: [{ projectId: other, reason: "read_failed" }] });
    const incomplete = await run("recovery");
    if (incomplete.status !== 1) expect.unreachable();
    expect(incomplete.stdout).toMatch(new RegExp(`${other} database read_failed.*run/x is missing.*incomplete`, "s"));
  });

  // Why: the item can end between the database and Temporal answers. Don't send the owner after a settled item.
  it("the report checks a moving revision again", async () => {
    const before = inventory({ items: [{ itemId: "moving", revision: 1, status: "running" }] });
    const after = inventory();
    let reads = 0;
    const report = await inspectWork(PROJECT, "", async () => (++reads === 1 ? before : after), temporal());
    expect(reads).toBe(3);
    expect(report.state).toBe("consistent");
    expect(report.lines.join("\n")).not.toMatch(/moving/);
  });

  // A backup container or a reused PID must not take ordinary startup away from an existing installation.
  it("up tolerates extra services and uncertain processes and forgets a stale setup", async () => {
    const { at, start, run, healthy, put } = recoveryHome();
    await start("up");
    const record = join(at.home, "installation.json");
    if (!existsSync(record)) expect.unreachable();
    put("partial", `${healthy}\n{"Service":"backup"}`);
    expect((await run("resume")).stderr).toMatch(/stack:down/);
    put("noProxyInfo", "");
    writeFileSync(at.running, JSON.stringify([{ name: "API", pid: process.pid }]));
    const refusal = (await run("resume")).stderr;
    if (!(refusal.includes(at.running) && refusal.includes(String(process.pid)))) expect.unreachable();
    expect(refusal).toMatch(/Docker cannot check/);
    put("mounted", "db\nbackup");
    const { text, calls } = await start("up");
    expect(calls).not.toMatch(/stack-up/);
    expect(text).toMatch(/Warning: .*resume/);
    expect(existsSync(record)).toBe(false);
  });

  // A different checkout or compose file can arrive while setup or stack startup is running.
  it("setup and resume recheck the checkout and stack after the slow steps", async () => {
    const { start, put, run, config, onProgram, writeFixture } = recoveryHome();
    // Keep the short build name unchanged.
    let changeHead = true;
    onProgram("stack up", () => {
      if (changeHead) put("head", `${"a".repeat(12)}${"b".repeat(28)}`);
      changeHead = false;
    });
    expect((await start("up")).text).toMatch(/Warning: .*resume/);
    await start("up");
    put("mounted", "");
    put("edit", "tracked change");
    expect((await run("resume")).stderr).toMatch(/changed during startup/);
    put("dirty", "");
    put("changed", JSON.stringify({ ...JSON.parse(config), name: "different" }));
    expect((await run("resume")).stderr).toMatch(/changed during startup/);
    put("config", config);
    writeFixture("new", "untracked change");
    expect((await run("resume")).stderr).toMatch(/differ from the last successful setup/);
  });

  // A saved configuration is insufficient if a different container can answer on the expected port.
  it("resume and the local report verify the running services before trusting their answers", async () => {
    const { run, start, put, putJson, healthy, containers, config, onProgram } = recoveryHome();
    expect((await run("recovery")).stderr).toMatch(/No readable record/);
    put("partial", healthy);
    onProgram("runner", () => ({ line: "Runner ready here" }));
    await start("up");
    const { text, calls } = await start("resume");
    expect(calls).not.toMatch(/compose (up|stop)/);
    if (calls.match(/^inspect /gm)?.length !== 1) expect.unreachable();
    expect(text).toMatch(/Runner ready here.*Starting worker.*The factory runs for reads and recovery/s);
    const temporal = containers.find((c) => c.Id === "temporal");
    if (!temporal) expect.unreachable();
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
      expect((await run("recovery")).stderr).toMatch(/temporal.*port/);
    }
    drift({ Config: { ...temporal.Config, Image: IMAGE } });
    expect((await run("resume")).stderr).toMatch(/temporal.*image/);
    drift({ HostConfig: { NetworkMode: "host" } });
    expect((await run("recovery")).stderr).toMatch(/temporal.*network/);
    putJson(
      "containers",
      containers.filter((c) => c !== temporal),
    );
    expect((await run("recovery")).stderr).toMatch(/temporal/);
    putJson("config", { ...JSON.parse(config), name: "different" });
    expect((await run("recovery")).stderr).toMatch(/stack differs/);
  });

  // Ordinary setup may use overrides that are unsafe to resume even when they match the saved record.
  it("resume requires loopback bindings and digest pins before starting a stopped stack", async () => {
    const { start, run, putJson, compose, put, healthy } = recoveryHome();
    const port = compose.services.temporal?.ports?.[0] ?? expect.unreachable();
    port.host_ip = "0.0.0.0";
    put("partial", healthy);
    putJson("config", compose);
    await start("up");
    put("mounted", "");
    put("partial", "");
    expect((await run("resume")).stderr).toMatch(/loopback/);
    port.host_ip = "127.0.0.1";
    const nats = compose.services.nats ?? expect.unreachable();
    nats.image = "nats:latest";
    putJson("config", compose);
    put("mounted", "db");
    await start("up");
    put("mounted", "");
    expect((await run("resume")).stderr).toMatch(/pinned by digest/);
  });

  // Recording an end precedes workflow cleanup. A restored database may instead never have seen the work.
  it("only known workflows on their own queue can finish cleanup", async () => {
    const { start, run, putJson, put, snapshot } = recoveryHome();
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
    expect((await start("resume")).text).toMatch(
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
    expect(text).toMatch(
      /Needs owner: .*wi\/b.*Needs owner: .*wi\/a.*Needs owner: .*run\/b.*hs\/other.*unknown.*Needs owner: .*unexpected.*divergent/s,
    );
    expect(text).not.toMatch(/Starting (proxy|runner|worker)/);
    put("mounted", "db");
    if ((await run("recovery")).status !== 1) expect.unreachable();
  });

  // The owner needs to know why a reserved turn cannot progress, even after its run disappears from open work.
  it("recovery flags stranded turns and blocks an inactive configured project", async () => {
    const { start, run, putJson, put, snapshot } = recoveryHome();
    await start("up");
    put("mounted", "db");
    putJson("inventory", snapshot({ endedRunIds: ["r"], turns: [{ runId: "r", phase: "failed", logicalTurnSeq: 3 }] }));
    expect((await run("recovery")).stdout).toMatch(/Needs owner: .*run\/r.*failed.*turn 3.*divergent/s);
    put("mounted", "");
    putJson("inventory", snapshot({ lifecycle: "suspended" }));
    const { text } = await start("resume");
    expect(text).toMatch(/Needs owner: .*suspended.*divergent/s);
    expect(text).not.toMatch(/Starting (runner|worker)/);
  });

  // Each unknown value alone must keep the worker off, even when the item already needs its owner.
  it("recovery names and blocks unknown approvals, receipts and run phases", async () => {
    const effect = (tag: string | null): Pick<ProjectInventory, "effects"> => ({
      effects: [{ operationId: "op", itemId: null, state: "complete", stepTags: ["verified", tag] }],
    });
    const cases: ReadonlyArray<readonly [Partial<ProjectInventory>, RegExp]> = [
      [{ approvals: [{ approvalId: "a", itemId: "ended", runId: null, state: "new_state" }] }, /approval a.*new_state/],
      [effect("new_tag"), /operation op.*new_tag/],
      [effect(null), /operation op.*missing tag/],
      [{ runs: [{ runId: "r", itemId: null, phase: "new_phase", revision: 1 }] }, /run\/r.*new_phase/],
      [
        {
          turns: [
            { runId: "r", phase: "unknown", logicalTurnSeq: 4, assignmentId: "a", generation: 1, attemptId: "try" },
          ],
        },
        /run\/r.*unknown.*turn 4/,
      ],
    ];
    for (const [rows, reason] of cases) {
      const report = await inspectWork(
        PROJECT,
        "",
        async () => inventory({ endedItemIds: ["ended"], ...rows }),
        temporal({ "run/r": "RUNNING" }),
      );
      expect(report.serve).toBe(false);
      expect(report.lines.join("\n")).toMatch(reason);
      expect(report.state).toBe("divergent");
    }
  });

  // Inventory includes even a verified step if its invocation still holds a reservation.
  it("resume leaves the relay available for known work that needs its owner", async () => {
    const { start, put, putJson, snapshot } = recoveryHome();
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
    expect(text).not.toMatch(/left.*planned/);
    for (const reason of [
      "approval a.*approved",
      "held.*verified",
      "late.*uncertain",
      "op is needs_owner",
      "step.*needs_owner",
      "wi/paused.*PAUSED",
    ])
      expect(text).toMatch(new RegExp(`Needs owner: .*${reason}`));
    expect(text).toMatch(/Recovery check: divergent.*Starting worker/s);
  });

  // An open workflow is safe to resume only once its execution status is known.
  it("recovery distinguishes an unresolved continuation from an unknown workflow status", async () => {
    const read = async () =>
      inventory({
        runs: [{ runId: "r", itemId: null, phase: "in_turn", revision: 1 }],
        turns: [
          { runId: "r", phase: "in_turn", logicalTurnSeq: 1, assignmentId: "a", generation: 1, attemptId: "try" },
        ],
        approvals: [{ approvalId: "a", itemId: "active", runId: null, state: "pending" }],
        effects: [{ operationId: "op", itemId: "active", state: "in_progress", stepTags: ["dispatching"] }],
      });
    const check = (status: OpenStatus) => inspectWork(PROJECT, "", read, temporal({ "run/r": status }));
    expect((await check("RUNNING")).state).toBe("consistent");
    for (const status of ["UNKNOWN", "UNSPECIFIED", "CONTINUED_AS_NEW"] as const) {
      const report = await check(status);
      expect(report.serve).toBe(false);
      const prefix = status === "CONTINUED_AS_NEW" ? "Waiting" : "Needs owner";
      expect(report.lines.join("\n")).toMatch(new RegExp(`${prefix}: .*run/r.*${status}`));
    }
  });

  // Both startup modes and updates must fail closed even if an earlier setup is still readable.
  it("an interrupted switch or a missing or open incident register blocks managed starts and updates", async () => {
    const { path, run, local } = await managedHome();
    const register = path("register.json");
    const saved = JSON.parse(readFileSync(register, "utf8"));
    const blocked = async (why: RegExp) => {
      for (const result of [
        await run("up"),
        await run("resume"),
        await local("update", "stopped"),
        await local("maintenance", "backup", "false"),
      ]) {
        if (result.status !== 1) expect.unreachable();
        expect(result.stderr).toMatch(why);
      }
    };
    writeFileSync(path("switch.json"), "");
    await blocked(/switch is unfinished/);
    rmSync(path("switch.json"));
    writeFileSync(register, JSON.stringify({ ...saved, incident: "open" }));
    await blocked(/incident register/);
    rmSync(register);
    await blocked(/register.json/);
  });

  // Why: an installation may have no project.yaml at all. Its update and incident tools must still know its projects.
  it("the update and incident tools work with only named project files", async () => {
    const { at, env, start, local, putJson, containers, projectFile, localWith, onProgram } = await managedHome(
      (home) => {
        rmSync(join(home.at.home, "project.yaml"));
        home.projectFile(2);
        home.putJson("inventory", home.snapshot({ projectId: id(2) }));
      },
    );
    await start("up");
    const stopped = await local("update", "stopped", "echo", "copied");
    expect(stopped.status, stopped.stderr).toBe(0);
    expect(stopped.stdout).toMatch(/copied/);

    // The running factory leaves out an archived project whose file is still there.
    projectFile(3);
    spyOn(webRequests, "fetch").mockImplementation(async () =>
      Response.json({ versions: { bootstrap: 1, families: [] }, authorizedChoices: [id(2)], operations: [] }),
    );
    const abort = await localWith({ ...env, FACTORY_TOKEN: "owner" }, "update", ["abort"]);
    expect(abort.status).toBe(1);
    expect(abort.stderr).toInclude(
      `archived or suspended project is missing, run this again with FACTORY_PROJECTS=${id(2)}.`,
    );
    rmSync(join(at.home, "projects/repo3.yaml"));

    const detected = randomUUID();
    const stop = await local("incident", "stop", id(2), detected, "empty");
    expect(stop.status, stop.stderr).toBe(0);
    Object.assign(env, { FACTORY_TOKEN: "synthetic" });
    putJson(
      "containers",
      containers.filter((c) => c.Id === "db"),
    );
    onProgram("confirm", (env) => ({ code: env.FACTORY_APPROVAL_CODE === "false" ? 0 : 1 }));
    const cleared = await local("incident", "false-positive", detected);
    expect(cleared.status, cleared.stderr).toBe(0);
  });

  // A command that starts a competing launcher must still own the same lock as the final inspection.
  it("backup and stopped update hold the start lock and pass the selected pair through the command", async () => {
    const { start, local, data, put, get, run, putJson, containers, onCopy, runCommand } = await managedHome();
    putJson(
      "containers",
      containers.map((c) => ({ ...c, Mounts: [] })),
    );
    put("calls", "");
    expect((await run("up")).stderr).toMatch(/another volume/);
    expect(get("calls")).not.toMatch(/migrate/);
    putJson("containers", containers);
    if (!(await start("up")).calls.includes(`data ${data}\n`)) expect.unreachable();
    onCopy(async (_file, _args, env) => {
      const result = await runCommand(["up"], undefined, { ...env, FACTORY_TEST_STAND_INS: "refuse" });
      return { line: `${env.FACTORY_DATA_ROOT} ${env.FACTORY_POSTGRES_VOLUME} ${result.stderr}` };
    });
    for (const [program, action] of [
      ["maintenance", "backup"],
      ["update", "stopped"],
    ] as const) {
      put("calls", "");
      const result = await local(program, action, process.execPath, "copy");
      expect(result.status, result.stderr).toBe(0);
      if (!result.stdout.includes(`${data} selected-db Another start`)) expect.unreachable(result.stdout);
      const calls = get("calls");
      expect(calls).toMatch(/compose up .*--no-deps .* postgres\ncompose up .* temporal\n.*inventory\ncompose down/s);
      expect(calls).not.toMatch(/bootstrap|namespace|schema|project setup/);
    }
  });

  // An admission after the first check must prevent copying. Failed recovery leaves a retry for the same pair.
  it("a racing admission defers backup and an explicit stop cancels the pending resume", async () => {
    const { start, local, putJson, put, snapshot, healthy, path, run } = await managedHome();
    let result: Awaited<ReturnType<typeof local>> | undefined;
    await start("up", async () => {
      put("partial", healthy);
      putJson("next", snapshot({ intakes: [{ itemId: "racing" }] }));
      result = await local("maintenance", "backup", "echo", "copied");
    });
    if (!result) expect.unreachable();
    expect(result.stderr).toMatch(/Backup deferred.*intakes: 1/);
    expect(result.stdout).not.toMatch(/copied/);
    put("head", "b".repeat(40));
    expect((await run("resume", "--maintenance")).stderr).toMatch(/differ from the last successful setup/);
    if (!existsSync(path("resume"))) expect.unreachable();
    if ((await local("maintenance", "stop")).status !== 0) expect.unreachable();
    if ((await run("resume", "--maintenance")).status !== 0) expect.unreachable();
    if (existsSync(path("resume"))) expect.unreachable();
  });

  // A copy failure must still allow recovery. Readiness consumes the request before the next owner stop.
  it("maintenance resumes the original pair once after a failed copy", async () => {
    const { at, start, local, put, healthy, path, run, data } = await managedHome();
    let result: Awaited<ReturnType<typeof local>> | undefined;
    await start("up", async () => {
      put("partial", healthy);
      result = await local("maintenance", "backup", "false");
    });
    if (!result) expect.unreachable();
    expect(result.stderr).toMatch(/Maintenance command failed/);
    if (!existsSync(path("resume"))) expect.unreachable();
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
    if (!calls.includes(`data ${data}\n`)) expect.unreachable();
    expect(calls).not.toMatch(/project setup|migrate/);
    expect<unknown>(pending).toBe(false);
    if ((await run("resume", "--maintenance")).stdout !== "") expect.unreachable();
  });

  // A killed maintenance command can leave its group writing after the launcher dies.
  for (const [program, action, kind] of [
    ["maintenance", "backup", "backup"],
    ["update", "stopped", "update"],
  ] as const)
    it(`a start waits for the command that a killed ${kind} left running`, async () => {
      const { at, start, local, run, env, runCommand, copyPid, onCopy, onCopyStart, onCommandTime, onProcessGroup } =
        await managedHome();
      await start("up");
      let ran = false;
      onCopy(async () => {
        ran = true;
        const [copy] = JSON.parse(readFileSync(at.running, "utf8"));
        expect(copy).toStrictEqual({ name: kind, pid: copyPid, since: "today", group: true });
      });
      onCopyStart(() => undefined);
      expect((await local(program, action, "true")).stderr).toMatch(/command, so it was not started/);
      expect(ran).toBe(false);
      onCopyStart();
      expect((await local(program, action, "true")).status).toBe(0);
      expect(ran).toBe(true);
      onCopy();

      const record = JSON.stringify([{ name: kind, pid: copyPid, since: "today", group: true }]);
      const crashed = { name: "factory:up", pid: copyPid, since: "yesterday" };
      writePrivate(at.running, JSON.stringify([crashed, ...JSON.parse(record)]));
      let helperRunning = true;
      onProcessGroup((pid) => pid === copyPid && helperRunning);
      const named = `The command of an earlier ${kind} still runs (process ${copyPid}). Wait until it has ended`;
      const refused = async (hint: string) => {
        const next = await run("up");
        expect(next.status).toBe(1);
        expect(next.stderr).toInclude(named + hint);
        expect((await local(program, action, "true")).stderr).toInclude(named + hint);
        const add = ["project", "settings", "add", PROJECT, "policy.protected_paths", "docs/**"];
        const settings = await runCommand(add, undefined, { ...env, FACTORY_TOKEN: "owner" });
        expect(settings.stderr).toMatch(/being started, updated or backed up/);
      };
      await refused(`, or stop it with: kill -- -${copyPid}`);
      writePrivate(at.running, record);
      onCommandTime(() => undefined);
      await refused(`. See what is left of it with: pgrep -lg ${copyPid}`);
      helperRunning = false;
      expect((await local(program, action, "true")).status).toBe(0);
      expect(readFileSync(at.running, "utf8")).toBe("[]");
      if (kind === "update") {
        const before = JSON.stringify([crashed]);
        writePrivate(at.running, before);
        expect((await local(program, action, "true")).status).toBe(0);
        expect(readFileSync(at.running, "utf8")).toBe(before);
      }
      await start("up");
    });

  // An unmanaged installation can still check for late work, but cannot take the database offline.
  it("stopped without init inspects work but refuses a command on the live stack", async () => {
    const { local } = recoveryHome();
    const check = await local("update", "stopped");
    expect(check.status, check.stderr).toBe(0);
    const copy = await local("update", "stopped", "echo", "copied");
    expect(copy.stdout).not.toMatch(/copied/);
    expect(copy.stderr).toMatch(/No managed installation/);
  });

  it("drain waits for its hold, freezes a just-added project, and abort releases the hold", async () => {
    const { at, env, start, local, put, putJson, snapshot, projectFile, localWith, setProcessTime } =
      await managedHome();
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
    spyOn(webRequests, "fetch").mockImplementation(async (input, init) => {
      const url = new URL(String(input)).pathname;
      if (url === "/v1/capabilities") {
        discovered = true;
        if (crash) setProcessTime();
        return Response.json({
          versions: { bootstrap: 1, families: [] },
          authorizedChoices: [...served, archived],
          operations: [],
        });
      }
      const projectId = url?.split("/")[3] ?? "";
      if (url?.endsWith("/capabilities"))
        return Response.json({
          projectId,
          name: "test",
          versions: { bootstrap: 1, families: [] },
          operations: projectId === archived ? ["GetAdmission"] : ["DrainAdmission", "GetAdmission"],
          channels: [],
        });
      if (init?.method === "POST") {
        if (JSON.parse(String(init?.body)).payload.draining) closed.add(projectId);
        else closed.delete(projectId);
        throw new Error("Connection closed after commit.");
      }
      return Response.json({
        projectId,
        mode: "manual",
        maxOpen: 1,
        revision: 1,
        draining: closed.has(projectId),
        activeItemIds: [],
      });
    });
    const update = async (action: string, more = {}) => {
      const { status, stderr } = await localWith({ ...env, FACTORY_TOKEN: "owner", ...more }, "update", [action]);
      return { code: status, stderr };
    };

    writePrivate(at.running, JSON.stringify([{ name: "factory:up", pid: process.pid, since: "today" }]));
    const publish = (holdSince: string, busy: boolean) =>
      writePrivate(readiness, JSON.stringify({ additions: { open: false, because: "maintenance", holdSince, busy } }));
    if (readAdditionHold(hold)?.since !== earlier) expect.unreachable();
    publish(earlier, false);
    const draining = update("drain");
    const since = await newHold(at.home, earlier);
    expect((await update("abort")).stderr).toMatch(/maintenance command/);
    expect((await update("drain")).stderr).toMatch(/maintenance command/);
    expect(discovered, "a stale acknowledgement must not allow enumeration").toBe(false);
    publish(since, true);
    await nextTurn();
    expect(discovered, "a busy acknowledgement must not allow enumeration").toBe(false);
    projectFile(2);
    const settled = [
      ...snapshot({}).projects,
      ...snapshot({ projectId: id(2) }).projects,
      ...snapshot({ projectId: archived, lifecycle: "archived" }).projects,
    ];
    putJson("inventory", { state: "complete", projects: settled });
    publish(since, false);
    expect(await draining).toStrictEqual({ code: 0, stderr: "" });
    expect(closed).toStrictEqual(new Set(projects));
    const frozen = JSON.parse(readFileSync(hold, "utf8"));
    expect(frozen.projects).toStrictEqual(projects);

    writePrivate(at.running, "[]");
    projectFile(3);
    putJson("inventory", { state: "complete", projects: [...settled, ...snapshot({ projectId: id(3) }).projects] });
    for (const result of [await local("update", "stopped"), await local("update", "stopped", "echo", "copied")]) {
      if (result.status !== 1) expect.unreachable();
      expect(result.stderr).toMatch(/frozen update set/);
      expect(result.stdout).not.toMatch(/copied/);
    }
    rmSync(join(at.home, "projects/repo3.yaml"));
    putJson("inventory", { state: "complete", projects: settled });
    writePrivate(hold, JSON.stringify({ ...frozen, since: earlier }));
    if ((await local("update", "stopped")).status !== 0) expect.unreachable();
    writePrivate(hold, JSON.stringify({ ...frozen, projects: [PROJECT] }));
    expect(await update("drain")).toStrictEqual({ code: 0, stderr: "" });
    expect<unknown>(readAdditionHold(hold)?.projects).toStrictEqual(projects);
    const unfinished = join(dirname(hold), `${"a".repeat(64)}.state.json`);
    const draftDigest = `sha256:${"f".repeat(64)}`;
    writePrivate(unfinished, JSON.stringify({ state: "setting_up", projectId: id(3), since: earlier, draftDigest }));
    expect(await update("abort"), "an unfinished addition must not block an abort").toStrictEqual({
      code: 0,
      stderr: "",
    });
    rmSync(unfinished);
    expect(existsSync(hold)).toBe(false);
    if (closed.size !== 0) expect.unreachable();

    // One of the two can't start after the update. It must not keep the other one closed.
    writePrivate(hold, JSON.stringify(frozen));
    closed.add(PROJECT);
    served = [PROJECT];
    if ((await update("abort")).code !== 1) expect.unreachable();
    if (!existsSync(hold)) expect.unreachable();
    expect(await update("abort", { FACTORY_PROJECTS: PROJECT })).toStrictEqual({ code: 0, stderr: "" });
    expect([existsSync(hold), closed.size]).toStrictEqual([false, 0]);
    served = projects;

    // An idle queue that waits for a restart still takes requests, until it has seen the hold.
    writePrivate(at.running, JSON.stringify([{ name: "factory:up", pid: process.pid, since: "today" }]));
    writePrivate(readiness, JSON.stringify({ additions: { open: false, because: "restart_needed", busy: false } }));
    discovered = false;
    const waiting = update("drain");
    // The command takes its lock before it writes its hold, and the one of the earlier drain is still there.
    const next = await newHold(at.home, since);
    await nextTurn();
    expect(discovered, "a record from before the hold must not allow enumeration").toBe(false);
    publish(next, false);
    expect(await waiting).toStrictEqual({ code: 0, stderr: "" });

    // A pre-additions launcher has no acknowledgement to send.
    writePrivate(readiness, JSON.stringify({ ready: projects }));
    expect(await update("drain")).toStrictEqual({ code: 0, stderr: "" });
    crash = true;
    expect((await update("drain")).stderr).toMatch(/Cannot identify the running launcher/);
  });

  it("a killed backup releases additions without leaving a frozen set", async () => {
    const { at, env, localWith } = await managedHome();
    const hold = holdPath(at.home);
    writePrivate(at.running, JSON.stringify([{ name: "factory:up", pid: process.pid, since: "today" }]));
    writePrivate(join(at.home, "readiness.json"), JSON.stringify({ additions: { open: true } }));
    const cancellation = new AbortController();
    const done = localWith(env, "maintenance", ["backup", "true"], cancellation);
    await newHold(at.home);
    cancellation.abort();
    expect((await done).status).toBe(1);
    expect(readAdditionHold(hold)).toBe(undefined);
    if (existsSync(hold)) expect.unreachable();
  });

  it("drain rejects a non-UUID in the single project file before publishing a hold", async () => {
    const { at, local, projectFile } = recoveryHome();
    projectFile(1, (text) => text.replace(PROJECT, PROJECT.toUpperCase()));
    expect((await local("update", "drain")).stderr).toMatch(/Invalid project IDs/);
    if (existsSync(holdPath(at.home))) expect.unreachable();
  });

  it("backup defers a busy addition before requesting a stop", async () => {
    const { get, at, start, path, put, healthy, local } = await managedHome();
    await start("up");
    put("partial", healthy);
    put("mounted", "db");
    put("calls", "");
    const maintenance = randomUUID();
    const running = JSON.stringify([{ name: "factory:up", pid: process.pid, since: "today", maintenance }]);
    writePrivate(at.running, running);
    const readiness = join(at.home, "readiness.json");
    writePrivate(readiness, JSON.stringify({ additions: { open: true } }));
    const done = local("maintenance", "backup", "echo", "copied");
    const holdSince = await newHold(at.home);
    writePrivate(
      readiness,
      JSON.stringify({ additions: { open: false, because: "maintenance", holdSince, busy: true } }),
    );
    const result = await done;
    expect(result.status).toBe(1);
    expect(result.stderr).toMatch(/Backup deferred: a project addition is running/);
    expect(readFileSync(at.running, "utf8")).toBe(running);
    expect(existsSync(path(maintenance))).toBe(false);
    expect(existsSync(path("resume"))).toBe(false);
    expect(existsSync(holdPath(at.home))).toBe(false);
    expect(get("calls")).not.toMatch(/compose down|inventory/);
  });

  // Why: until admission is open again, the update may go on with exactly the projects that it froze.
  it("no start clears a frozen update", async () => {
    const { remove, at, start, run, put } = recoveryHome();
    const hold = holdPath(at.home);
    mkdirSync(dirname(hold), { mode: 0o700 });
    const update = JSON.stringify({ kind: "update", since: new Date().toISOString(), projects: [PROJECT] });
    writePrivate(hold, update);
    put(`fail-${PROJECT}`, "");
    if ((await run("up")).status !== 1) expect.unreachable();
    expect(readFileSync(hold, "utf8")).toBe(update);
    remove(`fail-${PROJECT}`);
    expect((await start("up")).text).toMatch(
      /The update is not finished, so no project can be added\. Not running: factory/,
    );
    expect(readFileSync(hold, "utf8")).toBe(update);
  });

  it("a start that ends during a maintenance command keeps its hold and runs", async () => {
    const { at, start } = recoveryHome();
    const hold = holdPath(at.home);
    mkdirSync(dirname(hold), { mode: 0o700 });
    writePrivate(hold, JSON.stringify({ kind: "update", since: new Date().toISOString(), projects: [PROJECT] }));
    using _command = onlyMaintenance(at);
    const { text } = await start("up");
    expect(text).toMatch(/The update is not finished/);
    if (!existsSync(hold)) expect.unreachable();
  });

  // The driver's busy timeout gives the launcher's reader time to release the lock.
  it("a maintenance command waits while the launcher looks at its lock", () => {
    const { at } = recoveryHome();
    const path = join(at.home, "additions.lock");
    using reader = new DatabaseSync(path);
    reader.exec("BEGIN; SELECT * FROM sqlite_master");
    let waited = false;
    using _writer = onlyMaintenance(at, (file, timeout) => {
      expect(file).toBe(path);
      expect(timeout).toBe(1000);
      const probe = new DatabaseSync(file, { timeout: 0 });
      try {
        expect(() => probe.exec("BEGIN EXCLUSIVE")).toThrow(/locked/);
      } finally {
        probe.close();
      }
      reader.exec("ROLLBACK");
      waited = true;
      return new DatabaseSync(file, { timeout });
    });
    expect(waited).toBe(true);
    using probe = new DatabaseSync(path, { timeout: 0 });
    expect(() => probe.exec("BEGIN EXCLUSIVE")).toThrow(/locked/);
  });

  it("drain requires a live recorded launcher and readable readiness even before additions", async () => {
    const { at, local, setProcessTime, onProcessTime } = recoveryHome();
    const ready = join(at.home, "readiness.json");
    writePrivate(at.running, JSON.stringify([{ name: "factory:up", pid: process.pid, since: "today" }]));
    const drain = async () => (await local("update", "drain")).stderr;
    const exited = await local("update", "drain");
    expect(exited.stderr).toMatch(/readiness.json/);
    writePrivate(ready, JSON.stringify({ additions: { open: false, because: "restart_needed", busy: "no" } }));
    expect(await drain()).toMatch(/Invalid project additions/);
    writePrivate(ready, JSON.stringify({ ready: [] }));
    setProcessTime();
    expect(await drain()).toMatch(/Cannot identify the running launcher/);
    writePrivate(at.running, JSON.stringify([{ name: "factory:up", pid: process.pid + 1, since: "today" }]));
    writePrivate(ready, JSON.stringify({ additions: { open: true } }));
    expect(await drain()).toMatch(/Cannot identify the running launcher/);
    setProcessTime("today");
    let reads = 0;
    onProcessTime(() => (reads++ === 0 ? "today" : undefined));
    writePrivate(at.running, JSON.stringify([{ name: "factory:up", pid: process.pid, since: "today" }]));
    expect(await drain()).toMatch(/Cannot identify the running launcher/);
  });

  it("stopped checks the private home before creating locks", async () => {
    const { at, local } = recoveryHome();
    chmodSync(at.home, 0o755);
    expect((await local("update", "stopped")).stderr).toMatch(/chmod 700/);
    if (existsSync(join(at.home, "start.lock"))) expect.unreachable();
  });

  it("unfinished additions block update, backup and recovery even outside the served set", async () => {
    const { at, start, put, putJson, snapshot, check, local } = await managedHome();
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
      const recovery = await check();
      expect(recovery.status, recovery.stdout).toBe(75);
      expect(recovery.stdout).toMatch(advice);
      if (state !== "provisioning") expect((await local("update", "drain")).stderr).toMatch(advice);
      put("mounted", "db");
      expect((await local("update", "stopped")).stderr).toMatch(advice);
      put("mounted", "");
      for (const [program, action] of [
        ["maintenance", "backup"],
        ["update", "stopped"],
      ] as const) {
        const result = await local(program, action, "echo", "copied");
        if (result.status !== 1) expect.unreachable();
        expect(result.stderr).toMatch(advice);
        expect(result.stdout).not.toMatch(/copied/);
      }
    }
    writePrivate(file, JSON.stringify({ ...request, state: "ready" }));
    if ((await check()).status !== 0) expect.unreachable();
  });

  // Why: a project can fail to go back for hours. The owner must be able to save the others' work before anything else.
  it("a project that is going back to its earlier settings doesn't block the backup of a stopped factory", async () => {
    const { at, start, put, putJson, snapshot, local } = await managedHome();
    await start("up");
    const file = join(dirname(holdPath(at.home)), `${"a".repeat(64)}.state.json`);
    mkdirSync(dirname(file), { mode: 0o700, recursive: true });
    const digest = `sha256:${"f".repeat(64)}`;
    const state = { projectId: id(2), since: new Date().toISOString(), draftDigest: digest, earlierDigest: digest };
    const problem = { code: "setup_failed", step: "repository_copy" };
    writePrivate(file, JSON.stringify({ ...state, state: "setting_up", restoring: true, problem }));
    putJson("inventory", {
      state: "complete",
      projects: [
        ...snapshot({}).projects,
        ...snapshot({ projectId: id(2), lifecycle: "provisioning_failed" }).projects,
      ],
    });
    put("mounted", "");
    const { status, stdout, stderr } = await local("maintenance", "backup", "echo", "copied");
    expect(status, stderr).toBe(0);
    expect(stdout).toMatch(/copied/);
  });

  it("only a failed project without work may lack its Temporal namespace", async () => {
    const { start, local, check, put, putJson, snapshot } = await managedHome();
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
      const updated = await local("update", "stopped");
      put("mounted", "");
      const backup = await local("maintenance", "backup", "echo", "copied");
      const recovery = await check();
      expect(updated.status, updated.stderr).toBe(allowed ? 0 : 1);
      expect(backup.status, backup.stderr).toBe(allowed ? 0 : 1);
      expect(recovery.stdout).toMatch(allowed ? /Recovery check: consistent/ : /namespace .* is missing.*divergent/s);
      if (!allowed) for (const result of [updated, backup]) expect(result.stderr).toMatch(/Cannot inspect workflows/);
    }
  });

  // A read-only project has no file or admission gate. Only the installed directory proves it is archived.
  it("an incident during the last drain read or abort discovery prevents success", async () => {
    const { env, put, path, start, putJson, snapshot, localWith } = await managedHome();
    await start("up");
    const installed = snapshot({});
    const [active] = installed.projects;
    if (!active) expect.unreachable();
    installed.projects.push({ ...active, projectId: id(2), lifecycle: "archived" });
    putJson("inventory", installed);
    put("mounted", "db");
    const register = path("register.json");
    const clear = readFileSync(register, "utf8");
    const open = openRegister(JSON.parse(clear));
    let closed = true;
    let incident: "discovery" | "drain" | undefined = "drain";
    let reads = 0;
    spyOn(webRequests, "fetch").mockImplementation(async (input, init) => {
      const url = new URL(String(input)).pathname;
      if (url === "/v1/capabilities") {
        if (incident === "discovery") writeFileSync(register, open);
        return Response.json({
          versions: { bootstrap: 1, families: [] },
          authorizedChoices: [PROJECT, id(2)],
          operations: [],
        });
      }
      const archived = url?.includes(id(2));
      if (url?.endsWith("/capabilities")) {
        return Response.json({
          projectId: archived ? id(2) : PROJECT,
          name: "test",
          versions: { bootstrap: 1, families: [] },
          operations: archived ? ["GetAdmission"] : ["DrainAdmission", "GetAdmission"],
          channels: [],
        });
      }
      if (archived) expect.unreachable("The archived project has no writable admission gate");
      if (init?.method === "POST") {
        closed = incident === "drain";
        throw new Error("Connection closed after commit.");
      }
      if (incident === "drain" && ++reads === 2) writeFileSync(register, open);
      return Response.json({
        projectId: PROJECT,
        mode: "manual",
        maxOpen: 1,
        revision: 2,
        draining: closed,
        activeItemIds: [],
      });
    });
    const update = async (action: string) =>
      (await localWith({ ...env, FACTORY_TOKEN: "owner" }, "update", [action])).status;
    expect(await update("drain")).toBe(1);
    if (reads !== 2) expect.unreachable();
    writeFileSync(register, clear);
    incident = undefined;
    putJson("inventory", snapshot({}));
    expect(await update("abort")).toBe(1);
    if (closed !== true) expect.unreachable();
    putJson("inventory", installed);
    expect(await update("abort")).toBe(0);
    expect<unknown>(closed).toBe(false);
    closed = true;
    incident = "discovery";
    expect(await update("abort")).toBe(1);
    if (closed !== true) expect.unreachable();
  });

  // Without project files, an owner that sees nothing can't tell an archive from a login of somebody else.
  it("an abort without a writable project says so, and refuses while one is unaccounted for", async () => {
    const { at, env, start, putJson, snapshot, localWith } = recoveryHome();
    await start("up");
    rmSync(join(at.home, "project.yaml"));
    spyOn(webRequests, "fetch").mockImplementation(async () =>
      Response.json({ versions: { bootstrap: 1, families: [] }, authorizedChoices: [], operations: [] }),
    );
    const hold = holdPath(at.home);
    mkdirSync(dirname(hold), { recursive: true, mode: 0o700 });
    const abort = async () => {
      writePrivate(hold, JSON.stringify({ kind: "update", since: new Date().toISOString(), projects: [PROJECT] }));
      const { stdout, stderr, status: code } = await localWith({ ...env, FACTORY_TOKEN: "owner" }, "update", ["abort"]);
      const text = stdout + stderr;
      expect(text).not.toMatch(/Admission is open/);
      return { code, text, held: existsSync(hold) };
    };
    const active = await abort();
    if (active.code !== 1) expect.unreachable();
    expect(active.text).toMatch(new RegExp(`Not archived: ${PROJECT} active`));
    if (!active.held) expect.unreachable();
    putJson("inventory", snapshot({ lifecycle: "archived" }));
    const archived = await abort();
    expect(archived.code, archived.text).toBe(0);
    expect(archived.text).toMatch(/Every project is archived/);
    if (archived.held) expect.unreachable();
  });

  // A direct stack start can put an idle database on the right port while the selected one has work.
  it("managed updates verify the live mount before inventory", async () => {
    const { get, at, start, local, put, putJson, containers, env, onProgram } = await managedHome();
    await start("up");
    put("mounted", "db");
    if ((await local("update", "stopped")).status !== 0) expect.unreachable();
    Object.assign(env, { FACTORY_TOKEN: "synthetic" });
    onProgram("recheck", () => ({ line: "checked" }));
    const recheck = async () => await local("factory", "project", "recheck", PROJECT, "operation");
    expect((await recheck()).stdout).toMatch(/checked/);
    putJson(
      "containers",
      containers.filter((c) => c.Id === "db"),
    );
    renameSync(join(at.home, "project.yaml"), join(at.home, "saved.yaml"));
    expect((await recheck()).stdout).toMatch(/checked/);
    renameSync(join(at.home, "saved.yaml"), join(at.home, "project.yaml"));
    putJson(
      "containers",
      containers.map((c) => ({ ...c, Mounts: [] })),
    );
    put("calls", "");
    if ((await recheck()).status !== 1) expect.unreachable();
    for (const action of ["stopped", "legacy"]) if ((await local("update", action)).status !== 1) expect.unreachable();
    expect(get("calls")).not.toMatch(/inventory/);
  });

  // The foreground command can exit while a helper is still writing.
  it("a signal during offline work keeps the lock until the command stops", async () => {
    const { at, start, local, onCopy, onSleep, onSignalGroup } = await managedHome();
    await start("up");
    for (const [program, action] of [
      ["maintenance", "backup"],
      ["update", "stopped"],
    ] as const) {
      let memberRunning = true;
      let stopped = false;
      let checkedLock = false;
      onSignalGroup((signal) => {
        if (signal === "SIGTERM") stopped = true;
        return memberRunning;
      });
      onCopy(async (_file, _args, _env, signal) => {
        signal.abort();
        return { code: 0 };
      });
      onSleep(() => {
        using contender = new DatabaseSync(join(at.home, "start.lock"), { timeout: 0 });
        expect(() => contender.exec("BEGIN EXCLUSIVE")).toThrow(/locked/);
        expect(stopped).toBe(true);
        checkedLock = true;
        memberRunning = false;
      });
      const result = await local(program, action, "copy");
      expect(result.status).toBe(1);
      expect(result.stderr).toMatch(/Maintenance command failed/);
      expect(checkedLock).toBe(true);
      using contender = new DatabaseSync(join(at.home, "start.lock"), { timeout: 0 });
      contender.exec("BEGIN EXCLUSIVE");
    }
  });

  it("backup waits for the paused launcher to release the lock", async () => {
    expect(await pausedBackup()).toStrictEqual({ code: 0, stderr: "" });
  });

  it("backup detects a new file while the launcher stops", async () => {
    const result = await pausedBackup(({ projectFile }) => projectFile(2));
    if (result.code !== 1) expect.unreachable();
    expect(result.stderr).toMatch(/project files changed/);
  });

  it("backup detects a changed installation with the same project files", async () => {
    const result = await pausedBackup(({ at }) => {
      const file = join(at.home, "installation.json");
      writePrivate(file, JSON.stringify({ ...JSON.parse(readFileSync(file, "utf8")), projectId: id(2) }));
    });
    if (result.code !== 1) expect.unreachable();
    expect(result.stderr).toMatch(/project selection changed/);
  });

  // A PID reused since a crash and a recovery that sat out cannot answer a pause request.
  it("backup refuses a stale launcher and degraded recovery never advertises pause", async () => {
    const { start, at, local, put, healthy } = await managedHome();
    await start("up");
    put("partial", healthy);
    put("mounted", "db");
    const launcher = { name: "factory:up", pid: process.pid, since: "yesterday", maintenance: randomUUID() };
    writeFileSync(at.running, JSON.stringify([launcher]));
    expect((await local("maintenance", "backup", "true")).stderr).toMatch(/Cannot identify the running launcher/);
    writeFileSync(at.running, "[]");
    put("fail", "inventory unavailable");
    let advertised: unknown;
    const { text } = await start("resume", () => {
      advertised = JSON.parse(readFileSync(at.running, "utf8"))[0].maintenance;
    });
    expect(text).toMatch(/without its proxy/);
    if (advertised !== undefined) expect.unreachable();
  });

  // A worker crash starts teardown. A pause arriving while the board shuts down cannot authorize a restart.
  it("a crashing launcher stops accepting pauses before teardown", async () => {
    const { path, onProgram, at, runCommand } = await managedHome();
    onProgram("worker", () => ({ line: "Worker ready here", afterReady: 1 }));
    onProgram("stop board", () => {
      const [launcher] = JSON.parse(readFileSync(at.running, "utf8"));
      writeFileSync(path(launcher.maintenance), "pause");
      return { line: "pause requested" };
    });
    const result = await runCommand(["up"], () => "wait");
    expect(result.stdout).toMatch(/The factory runs.*Stopping board.*pause requested/s);
    expect(result.stderr).toMatch(/worker ended/);
    expect(existsSync(path("resume"))).toBe(false);
  });

  // Stop in the last recovery step, leaving no time for a polling watcher before the API starts.
  it("an owner stop during recovery prevents maintenance from starting services", async () => {
    const { start, path, run, at, requestResume, onProgram, local } = await managedHome();
    await start("up");
    requestResume();
    // A killed launcher may have left the same request without ever finishing a clean pause.
    writeFileSync(at.running, JSON.stringify([{ name: "factory:up", pid: process.pid, since: "yesterday" }]));
    expect((await run("resume", "--maintenance")).stderr).toMatch(/did not stop cleanly/);
    writeFileSync(at.running, "[]");
    onProgram("inventory", () => {
      void local("maintenance", "stop");
    });
    const result = await run("resume", "--maintenance");
    expect(result.status, result.stderr).toBe(0);
    expect(result.stdout).toMatch(/Recovery check: consistent/);
    expect(existsSync(path("resume"))).toBe(false);
    expect(result.stdout).not.toMatch(/Starting (API|board|proxy|runner|worker)/);
  });

  // A damaged maintenance directory must not turn Ctrl-C into an abrupt launcher exit.
  it("owner stop still tears down the factory if cancellation fails", async () => {
    const { path, run, requestResume, onProgram } = await managedHome();
    requestResume();
    onProgram("migrate", (_env, _args, signal) => {
      chmodSync(path(""), 0o755);
      signal.abort();
    });
    const result = await run("up");
    expect(result.stderr).toMatch(/maintenance/);
    expect(result.stdout).toMatch(/Undoing local stack.*The factory is stopped/s);
    chmodSync(path(""), 0o700);
    expect((await run("resume", "--maintenance")).stderr).toMatch(/did not stop cleanly/);
  });

  it("an incident during prerequisites fails startup and warns about admission", async () => {
    const { at, run, onProgram } = recoveryHome();
    onProgram("scanner", () => {
      reportIncident(at.home);
    });
    const result = await run("up", "--after-update");
    if (result.status !== 1) expect.unreachable();
    expect(result.stderr).toMatch(/incident register.*Admission may be open/s);
    expect(result.stdout).not.toMatch(/Starting/);
  });

  for (const action of ["resume", "legacy"]) {
    it(`an incident during inventory prevents ${action} from reporting success`, async () => {
      const { at, run, start, local, put, onProgram } = recoveryHome();
      if (action === "resume") {
        await start("up");
        put("mounted", "");
      }
      onProgram("inventory", () => {
        reportIncident(at.home);
      });
      const result = action === "resume" ? await run(action) : await local("update", action);
      expect(result.status, result.stdout).toBe(1);
      expect(result.stderr).toMatch(/incident register/);
      expect(result.stdout).not.toMatch(/Starting API|The factory runs/);
    });
  }

  // A broken database must not stand between detection and shutdown. Send no signal to the launcher.
  it("an offline incident stops the running group and blocks every restart and copy", async () => {
    const { get, local, run, start, path, put, requestResume, onProgram } = await managedHome();
    const detected = randomUUID();
    let stopped: Awaited<ReturnType<typeof local>> | undefined;
    const { text } = await start("up", async () => {
      requestResume();
      put("calls", "");
      onProgram("inventory", () => ({ code: 1 }));
      onProgram("confirm", () => ({ code: 1 }));
      stopped = await local("incident", "stop", PROJECT, detected, "empty");
      return "incident" as const;
    });
    expect(stopped?.status, stopped?.stderr).toBe(0);
    expect(text).toMatch(/Stopping worker.*Stopping API.*incident register/s);
    expect(existsSync(path("resume"))).toBe(false);
    expect(get("calls")).not.toMatch(/compose up|inventory|migrate|login/);
    const record = JSON.parse(readFileSync(path("register.json"), "utf8"));
    if (record.cases[0].detectionId !== detected) expect.unreachable();
    for (const result of [
      await run("up"),
      await run("up", "--after-update"),
      await run("resume"),
      await run("resume", "--maintenance"),
      await local("maintenance", "backup", "true"),
      await local("update", "stopped", "true"),
    ]) {
      if (result.status !== 1) expect.unreachable();
      expect(result.stderr).toMatch(/incident register/);
    }
  });

  it("stop rejects a misplaced value before writing the register or printing it", () => {
    const { at } = recoveryHome();
    const output = spyOn(console, "log").mockImplementation(() => {});
    for (const project of ["misplaced-value", PROJECT.toUpperCase()]) {
      expect(() => quarantine(at, [project, randomUUID(), "empty"])).toThrow(/^$/);
      expect(output).not.toHaveBeenCalled();
      expect(existsSync(join(at.home, "incident.json"))).toBe(false);
    }
  });

  it("a missing selected volume permits shutdown but prevents confirmation", async () => {
    const { get, local, put, putJson, env } = await managedHome();
    const id = randomUUID();
    putJson("volumes", []);
    put("calls", "");
    const stop = await local("incident", "stop", PROJECT, id, "empty");
    expect(stop.status, stop.stderr).toBe(0);
    expect(get("calls")).toMatch(/compose down/);
    Object.assign(env, { FACTORY_TOKEN: "synthetic" });
    if ((await local("incident", "false-positive", id)).status !== 1) expect.unreachable();
    expect(get("calls")).not.toMatch(/compose up/);
  });

  it("even without maintenance or Docker the incident persists and rejects free text", async () => {
    const { local, at, run, setDockerUnavailable } = recoveryHome();
    setDockerUnavailable();
    const path = join(at.home, "incident.json");
    const bad = await local("incident", "stop", PROJECT, randomUUID(), "unstructured");
    if (bad.status !== 1) expect.unreachable();
    expect(bad.stdout + bad.stderr).not.toMatch(/unstructured/);
    expect(existsSync(path)).toBe(false);
    const stopped = await local("incident", "stop", PROJECT, randomUUID(), randomUUID());
    expect(stopped.status, "cannot attest shutdown").toBe(1);
    expect(stopped.stdout).toMatch(/Starts are blocked/);
    if ((statSync(path).mode & 0o777) !== 0o600) expect.unreachable();
    expect((await run("up")).stderr).toMatch(/incident register/);
  });

  it("another project file cannot authorize a plain yes for a missing project", async () => {
    const { incident, one, putJson, snapshot, onProgram } = await confirmation();
    const inventory = snapshot({});
    inventory.projects.push(...snapshot({ projectId: id(2) }).projects);
    putJson("inventory", inventory);
    onProgram("confirm", (env) => ({ code: env.FACTORY_APPROVAL_CODE === "false" ? 0 : 1 }));
    if ((await incident("false-positive", one)).status !== 1) expect.unreachable();
  });

  it("interrupting Postgres startup cancels confirmation and takes the stack down", async () => {
    const { get, incident, one, put } = await confirmation();
    put("interrupt", "");
    const result = await incident("false-positive", one);
    if (result.status !== 1) expect.unreachable();
    expect(get("calls")).toMatch(/compose up .* postgres\ncompose down/);
  });

  it("a signal during shutdown leaves the incident open even after a successful answer", async () => {
    const { get, incident, one, path, put, onProgram } = await confirmation();
    onProgram("confirm", () => {
      put("closing", "");
    });
    const result = await incident("false-positive", one);
    if (result.status !== 1) expect.unreachable();
    expect(get("mounted")).toBe("");
    if (JSON.parse(readFileSync(path("register.json"), "utf8")).incident !== "open") expect.unreachable();
  });

  it("interrupting the confirmation prompt stops its child and takes Postgres down", async () => {
    const { get, incident, one, path, onProgram, log } = await confirmation();
    onProgram("confirm", (_env, _args, signal) => {
      signal.signal.addEventListener("abort", () => log("cancelled"), { once: true });
      signal.abort();
      return { hold: true };
    });
    const result = await incident("false-positive", one);
    if (result.status !== 1) expect.unreachable();
    expect(get("calls")).toMatch(/compose up .* postgres.*cancelled\ncompose down/s);
    if (JSON.parse(readFileSync(path("register.json"), "utf8")).incident !== "open") expect.unreachable();
  });

  // Stand in for the terminal, leaving the real start lock, register, selection and storage checks in place.
  it("only a successful owner answer clears its detection and removal leaves the stop in place", async () => {
    const { get, incident, one, path, onProgram } = await confirmation();
    const two = randomUUID();
    const entry = randomUUID();
    const record = () => JSON.parse(readFileSync(path("register.json"), "utf8"));
    if ((await incident("false-positive", randomUUID())).status !== 1) expect.unreachable();
    expect(get("calls")).toBe("");
    onProgram("confirm", () => ({ code: 1 }));
    if ((await incident("false-positive", one)).status !== 1) expect.unreachable();
    if (record().cases[0].clearedAt !== undefined) expect.unreachable();
    onProgram("confirm", (env, args) => ({
      code:
        args[1] === "incident" &&
        env.FACTORY_APPROVAL_CODE === "false" &&
        env.FACTORY_INCIDENT_SCOPE &&
        env.FACTORY_INCIDENT_REGISTER &&
        env.FACTORY_TOKEN
          ? 0
          : 1,
    }));
    if ((await incident("false-positive", one)).status !== 0) expect.unreachable();
    if (record().incident !== "clear") expect.unreachable();
    if ((await incident("stop", PROJECT, one, "empty")).status !== 0) expect.unreachable();
    if ((await incident("stop", PROJECT, two, entry)).status !== 0) expect.unreachable();
    if ((await incident("false-positive", one)).status !== 0) expect.unreachable();
    if (record().incident !== "open") expect.unreachable();
    const reference = randomUUID();
    if ((await incident("rotation", two, new Date().toISOString(), reference)).status !== 0) expect.unreachable();
    if (JSON.stringify(record()).includes(reference)) expect.unreachable();
    if ((await incident("confirm", two, "empty")).status !== 1) expect.unreachable();
    if ((await incident("confirm", two, entry)).status !== 0) expect.unreachable();
    if ((await incident("stop", PROJECT, two, entry)).status !== 0) expect.unreachable();
    if ((await incident("false-positive", two)).status !== 1) expect.unreachable();
    if (record().incident !== "open") expect.unreachable();
    const calls = get("calls");
    expect(calls).toMatch(/compose up .*--no-deps .*--pull never .* postgres\n/);
    if (!(calls.lastIndexOf("compose down") > calls.lastIndexOf("compose up"))) expect.unreachable();
    expect(calls).not.toMatch(/compose up .*temporal|migrate|login/);
  });

  // A failed setup, a failed worker and a skipped host affect different sets of projects.
  it("only a project with setup, worker and registered host is admitted", async () => {
    const { at, start, put, putJson, projectFile, read, run, onProgram } = recoveryHome();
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
    onProgram("worker", (env) => {
      if ([id(3), id(6)].includes(env.FACTORY_PROJECTS ?? "")) return { code: 1 };
      putJson(`worker-${env.FACTORY_PROJECTS}`, env);
      return { line: "Worker ready here" };
    });
    onProgram("runner", (env) => {
      if (env.FACTORY_PROJECTS === PROJECT) {
        writeFileSync(env.FACTORY_PROXY_SETTINGS ?? "", '{"version":1,"runs":[{}]}');
        return { code: 1 };
      }
      putJson("runner", env);
      return { line: `Runner ready for ${id(4)} on host local-${PORT}` };
    });
    const { calls, text } = await start("up");
    expect(calls).toMatch(/migrate\nproject inventory\n(project setup\n){5}/);
    if (!(text.includes(`repo4: ${id(4)}`) && text.includes(`${id(5)} has no project file`))) expect.unreachable();
    expect(text).toMatch(/inherits .*FACTORY_ALLOWED_HOSTS/);
    if (!text.includes(`Projects not serving: ${[PROJECT, id(2), id(3), id(6)].join(", ")}`)) expect.unreachable(text);
    for (const name of ["API", "board", "proxy"])
      if (text.split(`Starting ${name}\n`).length !== 2) expect.unreachable();
    if (text.includes(`Starting runner ${id(6)}`)) expect.unreachable();
    expect(JSON.parse(readFileSync(join(at.proxy, "settings.json"), "utf8")).runs).toStrictEqual([]);
    const { env, initial } = read("api");
    expect(env.FACTORY_PROJECTS).toBe([PROJECT, id(3), id(4), id(6)].join(","));
    if (env.FACTORY_TOKEN !== undefined) expect.unreachable();
    const runner = read("runner");
    const [runnerProject] = parseRunnerConfig(runner).projectIds;
    if (!runnerProject) expect.unreachable();
    expect<string>(runnerProject).toBe(id(4));
    if (runner.FACTORY_TOKEN !== undefined) expect.unreachable();
    if (runner.PGHOST !== undefined) expect.unreachable();
    const other = parseHostSettings(runner);
    expect(await sandboxHosts(other.proxy, runnerProject)).toStrictEqual(["docs.example.org"]);
    if (other.profiles.other?.model !== "other-model") expect.unreachable();
    for (const n of [1, 4]) {
      const worker = read(`worker-${id(n)}`);
      expect(worker.FACTORY_HOST_ID).toBe(runner.FACTORY_HOST_ID);
      expect(JSON.parse(worker.FACTORY_CRITICAL_PATHS)).toStrictEqual(n === 1 ? [] : ["docs/**"]);
    }
    const bootId = env.FACTORY_BOOT_ID;
    expect(bootId).toMatch(/^[a-f0-9-]{36}$/);
    if ((statSync(join(at.home, "readiness.json")).mode & 0o777) !== 0o600) expect.unreachable();
    const served = [PROJECT, id(3), id(4), id(6)];
    const names = { [PROJECT]: "factory", [id(3)]: "repo3", [id(4)]: "repo4", [id(6)]: "repo6" };
    const additions = { open: false, because: "maintenance" };
    expect(initial).toStrictEqual({ bootId, served, ready: [], names, additions });
    // Whether the queue is open by then depends on when the stand-in looks. Other tests wait for that.
    const { additions: _, ...admission } = read("admission");
    expect(admission).toStrictEqual({ bootId, served, ready: [id(4)], names });
    expect(read("stop")).toStrictEqual(initial);
    projectFile(4);
    put("mounted", "");
    expect((await run("resume")).stderr).toMatch(/differ from the last successful setup/);
  });

  it("archive verifies the selected storage, maintenance pause, host and workflows", async () => {
    const { start, run, put, putJson, data, env, requestResume, healthy } = await managedHome();
    await start("up");
    Object.assign(env, { FACTORY_TOKEN: "synthetic" });
    const archive = async () => await run("project", "archive", PROJECT);
    put("partial", healthy);
    put("mounted", "other");
    expect((await archive()).stderr).toMatch(/Another container/);
    put("mounted", "db");
    const host = join(data, PROJECT, "host");
    mkdirSync(host, { recursive: true });
    for (const name of ["active.json", "active-run.json"]) {
      const active = join(host, name);
      writeFileSync(active, "{}");
      expect((await archive()).stderr).toMatch(/host cleanup/);
      rmSync(active);
    }
    putJson("temporal", { running: [{}] });
    expect((await archive()).stderr).toMatch(/running workflows/);
    putJson("temporal", { [`proj-${PROJECT}`]: "missing_namespace" });
    expect((await archive()).stderr).toMatch(/Cannot inspect workflows/);
    putJson("temporal", {});
    expect((await archive()).stdout.trim()).toBe("archived");
    requestResume();
    expect((await archive()).stderr).toMatch(/maintenance/);
  });

  it("an offline archive leaves other projects recoverable and history readable without a file", async () => {
    const { start, put, putJson, read, projectFile, snapshot, at, local } = recoveryHome();
    projectFile(2);
    await start("up");
    const installed = snapshot({ lifecycle: "archived" });
    installed.projects.push(...snapshot({ projectId: id(2) }).projects);
    putJson("inventory", installed);
    putJson("temporal", { [`proj-${PROJECT}`]: "missing_namespace" });
    put("mounted", "");
    const resumed = await start("resume");
    expect(resumed.text).toMatch(/Recovery check: consistent/);
    expect(read("api").env.FACTORY_PROJECTS).toBe(id(2));
    if (read("api").env.FACTORY_ARCHIVED_PROJECTS !== PROJECT) expect.unreachable();
    put("mounted", "db");
    if ((await local("update", "stopped")).status !== 0) expect.unreachable();
    rmSync(join(at.home, "project.yaml"));
    await start("up");
    if (read("api").env.FACTORY_ARCHIVED_PROJECTS !== PROJECT) expect.unreachable();
  });

  it("a replacement can reuse an archived repository, team and profile without its approval code", async () => {
    const { start, run, put, putJson, read, projectFile, snapshot, local, healthy, env, containers, onProgram } =
      recoveryHome();
    await start("up");
    projectFile(1, (text) => text.replace("approvalCode: false", "approvalCode: true"));
    putJson("inventory", snapshot({ lifecycle: "archived" }));
    // Only the database knows of an archive.
    expect((await run("up")).stderr).toMatch(/stepup enroll.*If one of these projects is archived, run pnpm stack:up/s);
    put("partial", healthy);
    put("mounted", "db");
    await start("up");
    projectFile(2, (text) => text.replace("repo2", "repo1").replace("team2", "team1").replace("claude-test", "other"));
    await start("up");
    expect(read("api").env.FACTORY_PROJECTS).toBe(id(2));
    put("mounted", "");
    put("partial", "");
    await start("resume");
    expect(read("api").env.FACTORY_PROJECTS).toBe(id(2));
    put("mounted", "db");
    put("partial", healthy);
    const check = await local("check");
    expect(check.status, check.stderr).toBe(0);
    const detected = randomUUID();
    if ((await local("incident", "stop", id(2), detected, "empty")).status !== 0) expect.unreachable();
    Object.assign(env, { FACTORY_TOKEN: "synthetic" });
    putJson(
      "containers",
      containers.filter((c) => c.Id === "db"),
    );
    onProgram("confirm", (env) => ({ code: env.FACTORY_APPROVAL_CODE === "false" ? 0 : 1 }));
    // Archived files alone cannot decide approval for an active project with no file.
    const missing = snapshot({ lifecycle: "archived" });
    missing.projects.push(...snapshot({ projectId: id(2), lifecycle: "archived" }).projects);
    missing.projects.push(...snapshot({ projectId: id(3) }).projects);
    putJson("inventory", missing);
    if ((await local("incident", "false-positive", detected)).status !== 1) expect.unreachable();
    putJson("inventory", snapshot({ lifecycle: "archived" }));
    const cleared = await local("incident", "false-positive", detected);
    expect(cleared.status, cleared.stderr).toBe(0);
  });

  // A stored project without a worker remains readable, even without an enrolled approval code.
  it("archived projects leave only the read API", async () => {
    const { start, putJson, projectFile, read } = recoveryHome();
    projectFile(2, (text) => text.replace("approvalCode: false", "approvalCode: true"));
    putJson("inventory", { projects: [1, 2].map((n) => ({ projectId: id(n), lifecycle: "archived" })) });
    const { text } = await start("up");
    expect(text).toMatch(/Starting API/);
    expect(text).not.toMatch(/Starting (board|worker|runner|proxy|project setup)/);
    const { env } = read("api");
    expect(env.FACTORY_ARCHIVED_PROJECTS).toBe([PROJECT, id(2)].join(","));
    for (const key of ["FACTORY_PROJECTS", "FACTORY_RUNNER_PORT", "FACTORY_MCP_PORT", "FACTORY_APPROVAL_CODE"])
      if (env[key] !== undefined) expect.unreachable();
    expect(read("admission").ready).toStrictEqual([]);
  });

  it("incompatible approval switches stop the start before setup", async () => {
    const { projectFile, run, onProgram } = recoveryHome();
    projectFile(1, (text) => text.replace("passthrough: false", "passthrough: true"));
    onProgram("worker", () => ({ code: 1 }));
    for (const field of ["approvalCode", "passthrough"]) {
      projectFile(2, (text) => text.replace(`${field}: false`, `${field}: true`));
      const { status, stdout, stderr } = await run("up");
      if (status !== 1) expect.unreachable();
      expect(stderr).toMatch(
        field === "approvalCode" ? /same approvalCode/ : /passthrough: true in one project at most/,
      );
      expect(stdout).not.toMatch(/Starting project setup/);
    }
  });

  // The board is optional, so without one the rest has to run, and the owner has to read how to get one.
  it("a missing board leaves the API and workers running without a board login or address", async () => {
    const { env, start, run } = recoveryHome();
    env.FACTORY_BOARD_APP = "";
    const { text, calls } = await start("up");
    expect(text).toMatch(/Starting API.*Starting worker.*Starting runner/s);
    expect(text).toMatch(/No board is installed.*pnpm factory:board install/);
    expect(text).not.toMatch(/Starting board|Board: http/);
    expect(loginsMade(calls)).toStrictEqual(["factory-up", "factory-terminal"]);
    expect((await run("board")).stderr).toMatch(/No board is installed/);
  });

  // The board's address is missing then, so the owner has to read why.
  it("a start that gets no board login runs the rest and says that the board is off", async () => {
    const { start, onProgram } = recoveryHome();
    onProgram("login factory-board", () => ({ code: 1 }));
    const { text } = await start("up");
    expect(text).toMatch(/Starting API.*Starting worker.*Starting runner/s);
    expect(text).toMatch(/The factory could not make a board login, so the board is off\./);
    expect(text).not.toMatch(/Starting board|Board: http/);
  });

  it("an incompatible board is skipped", async () => {
    const { root, env, start, writeFixture, run } = recoveryHome();
    Object.assign(env, { FACTORY_BOARD_APP: join(root, "built") });
    writeFixture("built/main.js", 'console.log("unexpected board")');
    const manifest = { client: "web", version: "2.0.0", program: "main.js", start: 1, contract: "1.99.0" };
    writeFixture("built/factory-client.json", JSON.stringify(manifest));
    const { text, calls } = await start("up");
    expect(text).toMatch(/Board 2\.0\.0 .*contract 1\.99\.0.*contract 1\.\d+\.\d+.*pnpm factory:board install/);
    expect(text).not.toMatch(/Starting board|Board: http/);
    expect(loginsMade(calls)).toStrictEqual(["factory-up", "factory-terminal"]);
    writeFixture("built/factory-client.json", JSON.stringify({ ...manifest, contract: "1.0.0", start: 2 }));
    expect((await run("board")).stderr).toMatch(/start 2.*start 1/);
    writeFixture("built/factory-client.json", "{");
    expect((await run("board")).stderr).toMatch(/cannot check the board/);
  });

  it("the installed board gets the settings and prints codes", async () => {
    const { at, run, start, env, onProgram, boardContractFile, root, put, writeFixture } = recoveryHome();
    env.FACTORY_BOARD_APP = "";
    const app = join(repository, "scripts/stand-in-board");
    const archive = new Bun.Archive(
      {
        "main.js": readFileSync(join(app, "main.js")),
        "factory-client.json": readFileSync(join(app, "factory-client.json")),
      },
      { compress: "gzip" },
    );
    const release = await archive.bytes();
    const digest = `sha256:${createHash("sha256").update(release).digest("hex")}`;
    const asset = { name: "factory-web-1.0.0.tgz", digest };
    spyOn(webRequests, "fetch").mockImplementation(async (input) =>
      String(input).endsWith("/latest")
        ? Response.json({ tag_name: "v1.0.0", assets: [asset] })
        : new Response(release),
    );
    await installBoard(at.home, undefined, undefined, boardContractFile);
    onProgram("board", (env) => {
      const { FACTORY_BOARD_ROOT, FACTORY_BOARD_PORT, FACTORY_API_URL, FACTORY_TOKEN, FACTORY_PROJECT } = env;
      if (!FACTORY_BOARD_ROOT || !FACTORY_BOARD_PORT) expect.unreachable();
      expect(FACTORY_API_URL).toBe(`http://127.0.0.1:${Number(FACTORY_BOARD_PORT) - 3}`);
      expect(FACTORY_TOKEN).toBeTruthy();
      expect(FACTORY_PROJECT).toBe(PROJECT);
      put(`board-code:${FACTORY_BOARD_ROOT}`, FACTORY_BOARD_PORT);
      return { line: `Board ready: http://factory.localhost:${FACTORY_BOARD_PORT}` };
    });
    const { text } = await start("up");
    expect(text).toMatch(new RegExp(`Board ready: http://factory.localhost:${PORT + 3}`));
    expect((await run("board")).stdout).toMatch(new RegExp(`Stand-in code for port ${PORT + 3}`));
    writeFileSync(join(at.home, "clients/web/1.0.0/main.js"), 'console.log("unexpected board")');
    expect((await run("board")).stderr).toMatch(/cannot check the installed board/);
    for (const name of ["main.js", "factory-client.json"])
      writeFixture(`external-board/${name}`, readFileSync(join(app, name), "utf8"));
    Object.assign(env, { FACTORY_BOARD_APP: join(root, "external-board") });
    expect((await run("board")).stdout).toMatch(new RegExp(`Stand-in code for port ${PORT + 3}`));
  });

  it("a single project keeps its runner settings and messages with a fresh boot on resume", async () => {
    const { start, put, read, onProgram, putJson } = recoveryHome();
    const line = `Runner ready for ${PROJECT} on host local-${PORT}`;
    onProgram("runner", (env) => {
      putJson("runner", env);
      return { line };
    });
    const { text } = await start("up");
    expect(text).not.toMatch(/inherits|factory: 1111|Starting project inventory/);
    const order = (out: string) =>
      out
        .split("\n")
        .filter((line) => /^(Starting|Stopping) /.test(line))
        .join("\n");
    const services = "Starting API\nStarting board\nStarting proxy";
    const shutdown = "Stopping proxy\nStopping board\nStopping API";
    expect(order(text)).toBe(
      `Starting local stack\nStarting database migration\nStarting project setup\n${services}\nStarting worker\nStarting runner\nStopping runner\nStopping worker\n${shutdown}`,
    );
    const message = `The factory runs. API: http://127.0.0.1:${PORT}. Stop it with Ctrl-C.\nBoard: http://factory.localhost:${PORT + 3}. A new browser needs a code. Get one with: pnpm factory:board\n`;
    const waiting = `New tickets for ${PROJECT} are closed until the API confirms program checks. `;
    if (!text.includes(message.replace("API:", `${waiting}API:`))) expect.unreachable(text);
    if (read("runner").FACTORY_ALLOWED_HOSTS !== "legacy.example.org") expect.unreachable();
    if (read("runner").FACTORY_PROJECT_HOSTS !== undefined) expect.unreachable();
    const first = read("admission");
    expect(first.ready).toStrictEqual([PROJECT]);
    onProgram("runner", () => ({ line: `${line}\nAPI confirmed program checks for ${PROJECT}: 1 passed.` }));
    put("mounted", "");
    const resumed = await start("resume");
    if (
      !order(resumed.text).endsWith(
        `Starting recovery check\n${services}\nStarting runner\nStarting worker\nStopping worker\nStopping runner\n${shutdown}`,
      )
    )
      expect.unreachable(resumed.text);
    if (!resumed.text.includes(message)) expect.unreachable(resumed.text);
    const second = read("admission");
    expect(second.ready).toStrictEqual([PROJECT]);
    expect(first.bootId).not.toBe(second.bootId);
  });

  // Each runner has its own proxy settings file, including after a restart without setup.
  it("two named projects serve open work together and resume without inheriting legacy hosts", async () => {
    const { at, start, put, projectFile, putJson, read, snapshot, onProgram } = recoveryHome();
    rmSync(join(at.home, "project.yaml"));
    projectFile(2);
    projectFile(3);
    const projects = [id(2), id(3)];
    putJson("inventory", {
      state: "complete",
      projects: projects.flatMap((projectId) => snapshot({ projectId }).projects),
    });
    onProgram("runner", (env) => {
      const project = env.FACTORY_PROJECTS;
      putJson(`runner-${project}`, env);
      return {
        line: `Runner ready for ${project} on host local-${PORT}`,
        ...(project === id(2) && { lineAfterReady: `API confirmed program checks for ${project}: 1 passed.` }),
      };
    });
    // The old first project is gone and the former second now uses settings.json.
    mkdirSync(at.proxy, { recursive: true });
    for (const name of ["settings", id(2), id(4)]) writeFileSync(join(at.proxy, `${name}.json`), "stale");
    for (const verb of ["up", "resume"]) {
      if (verb === "resume") put("mounted", "");
      const { calls, text } = await start(verb);
      expect(calls.includes("project setup")).toBe(verb === "up");
      expect(read("api").env.FACTORY_PROJECTS).toBe(projects.join(","));
      if (!calls.includes("FACTORY_PROXY_SETTINGS=/settings")) expect.unreachable();
      expect(calls.split("\n").filter((line) => line.startsWith(at.proxy))).toStrictEqual([]);
      for (const [i, project] of projects.entries()) {
        const runner = read(`runner-${project}`);
        const file = i ? `${project}.json` : "settings.json";
        expect(parseHostSettings(runner).proxy?.hosts).toStrictEqual([]);
        expect(runner.FACTORY_PROXY_SETTINGS).toBe(join(at.proxy, file));
        if (calls.includes(`/settings/${file}`)) expect.unreachable();
      }
      expect(read("admission").ready, text).toStrictEqual(projects);
      if (!text.includes(`New tickets for ${id(3)} are closed until the API confirms program checks.`))
        expect.unreachable(text);
    }
  });

  // Why: one gate covers the installation. A project left out must keep it closed, or the owner would never learn of it.
  it("an update closes the served projects before the API and reopens them only when all can serve", async () => {
    const { at, start, put, putJson, projectFile, env, onProgram, log } = recoveryHome();
    projectFile(2);
    const projects = `${PROJECT},${id(2)}`;
    // Reopening beside an archived project reads the stack's settings again. They can come from the caller's variables.
    Object.assign(env, { POSTGRES_PORT: "25432", FACTORY_TOKEN: "caller" });
    const hold = holdPath(at.home);
    onProgram("close admission", (env) => {
      log(`close ${env.FACTORY_PROJECTS}`);
    });
    onProgram("reopen admission", (env) => {
      log(`reopen ${env.FACTORY_PROJECTS}`);
      if (env.POSTGRES_PORT !== "25432" || env.FACTORY_TOKEN === "caller") return { code: 1 };
      rmSync(hold);
    });
    onProgram("runner", (env) => ({ line: `Runner ready for ${env.FACTORY_PROJECTS} on host local-${PORT}` }));
    const complete = await start("up", undefined, "--after-update");
    expect(complete.calls).toMatch(new RegExp(`close ${projects}\ndata [^]*reopen ${projects}\n`));
    expect(complete.text).not.toMatch(/New starts remain closed/);
    put(`fail-${id(2)}`, "");
    if (existsSync(hold)) expect.unreachable();
    const partial = await start("up", undefined, "--after-update");
    expect(partial.calls).toMatch(new RegExp(`close ${PROJECT}\ndata `));
    expect(partial.calls).not.toMatch(/reopen/);
    expect(partial.text).toMatch(/The factory runs.*New starts remain closed/s);
    // The owner reads which project it is and how to go on without it. The test of the drain runs that command.
    if (!partial.text.includes(`Not running: repo2 (${id(2)}).`)) expect.unreachable(partial.text);
    if (!partial.text.includes(`run: FACTORY_PROJECTS=${PROJECT} node deploy/local/update.ts abort`))
      expect.unreachable(partial.text);
    // No drain came before this start. It closed admission, so additions stay closed with it.
    const update = readFileSync(hold, "utf8");
    expect(JSON.parse(update).projects).toStrictEqual(projects.split(","));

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
    expect(lost.calls).not.toMatch(/reopen/);
    if (!lost.text.includes(`Projects of the update without a project file: ${id(2)}.`)) expect.unreachable(lost.text);
    expect(lost.text).toMatch(/New starts remain closed/);
    expect(readFileSync(hold, "utf8")).toBe(update);
    stored("archived");
    expect((await start("up", undefined, "--after-update")).calls).toMatch(/reopen/);
  });

  it("a failed setup of every project preserves the previous installation", async () => {
    const { at, start, put, projectFile, run } = recoveryHome();
    projectFile(2);
    await start("up");
    const saved = () => readFileSync(join(at.home, "installation.json"), "utf8");
    const before = saved();
    for (const n of [1, 2]) put(`fail-${id(n)}`, "");
    const result = await run("up");
    if (result.status !== 1) expect.unreachable();
    expect(result.stderr).toMatch(/No project completed setup/);
    expect(result.stdout).not.toMatch(/Starting API/);
    expect(saved()).toBe(before);
  });

  it("project checks refuse before a login, key change or stack start, even with Docker available", async () => {
    const { at, projectFile, run } = recoveryHome();
    projectFile(1, (text) => text.replace("approvalCode: false", "approvalCode: true"));
    const file = join(at.home, "project.yaml");
    for (const verb of ["up", "resume"]) {
      const result = await run(verb);
      if (result.status !== 1) expect.unreachable();
      if (!result.stderr.endsWith(`Or approve with a plain yes: write the line approvalCode: false into ${file}.\n`))
        expect.unreachable(result.stderr);
      if (result.stdout !== "") expect.unreachable();
      if (existsSync(join(at.runner, "key"))) expect.unreachable();
    }
  });

  it("a broken single project still lists an open private file first", async () => {
    const { at, projectFile, run } = recoveryHome();
    projectFile(1, () => "[");
    writeFileSync(join(at.runner, "account"), "claude: owner@example.com", { mode: 0o644 });
    const { status, stderr } = await run("up");
    if (status !== 1) expect.unreachable();
    expect(stderr).toMatch(/Only you may read .*runner\/account.*\n {2}- .*project\.yaml can't be read: see line 1\./);
  });

  it("a used installation refuses unsuitable projects before it changes anything", async () => {
    const { get, at, projectFile, run, start, put, healthy } = recoveryHome();
    await start("up");
    const key = readFileSync(join(at.runner, "key"), "utf8");
    const refused = async (why: RegExp) => {
      for (const stack of [healthy, ""]) {
        put("partial", stack);
        put("calls", "");
        const { status, stderr } = await run("up");
        if (status !== 1) expect.unreachable();
        expect(stderr).toMatch(why);
        expect(readFileSync(join(at.runner, "key"), "utf8")).toBe(key);
        expect(get("calls")).not.toMatch(/login|migrate|stack-up/);
      }
    };
    projectFile(1, (text) => text.replace("approvalCode: false", "approvalCode: true"));
    await refused(/stepup enroll/);
    projectFile(1);
    projectFile(2, (text) => text.replace("repo2", "repo1"));
    await refused(/repo2\.yaml.*repository/);
  });

  it("a legacy file needing enrollment does not hide a broken named project", async () => {
    const { projectFile, run } = recoveryHome();
    projectFile(1, (text) => text.replace("approvalCode: false", "approvalCode: true"));
    projectFile(2, () => "[");
    expect((await run("up")).stderr).toMatch(/repo2\.yaml, line/);
  });

  it("a readable legacy project warns and starts its worker and runner", async () => {
    const { at, start } = recoveryHome();
    const path = join(at.home, "project.yaml");
    chmodSync(path, 0o644);
    const { text } = await start("up");
    if (!text.includes(`chmod 600 '${path}'`)) expect.unreachable(text);
    expect(text).toMatch(/Starting worker[\s\S]*Starting runner/);
  });

  it("keeps the board available when a worker fails and the remaining runner sits out", async () => {
    const { start, projectFile, read, run, onProgram } = recoveryHome();
    projectFile(2);
    onProgram("runner", () => ({ code: 75 }));
    onProgram("worker", (env) => (env.FACTORY_PROJECTS === PROJECT ? { code: 1 } : { line: "Worker ready here" }));
    const { text } = await start("up");
    expect(text).toMatch(/The factory runs for reads and recovery/);
    expect(text).toMatch(/Board: http/);
    expect(text).toMatch(/Starting runner/);
    expect(read("admission").ready).toStrictEqual([]);

    onProgram("worker", () => ({ code: 1 }));
    const failed = await run("up");
    expect(failed.status).toBe(1);
    expect(failed.stderr).toMatch(/worker.*ended with exit code 1/);
  });

  it("a worker or runner crash stops its partner and withdraws only their project until the last one fails", async () => {
    const { start, projectFile, read, onProgram } = recoveryHome();
    projectFile(2);
    for (const role of ["worker", "runner"]) {
      const label = role === "worker" ? "Worker" : "Runner";
      onProgram(role, (env) => ({ line: `${label} ready for ${env.FACTORY_PROJECTS} on host local-${PORT}` }));
      onProgram(`stop ${role}`, () => ({ line: "partner stopped" }));
    }
    const { text } = await start("up", () => "crash");
    expect(read("admission").ready).toStrictEqual([PROJECT, id(2)]);
    expect(read("survivors").ready).toStrictEqual([id(2)]);
    expect(read("survivors").served).toStrictEqual([PROJECT, id(2)]);
    expect(read("stop").ready).toStrictEqual([]);
    if (!text.includes(`runner ${id(2)} ended with exit code 2`)) expect.unreachable(text);
  });
});
