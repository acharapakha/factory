import { afterEach, describe, expect, it, mock, spyOn } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { openVersions } from "../../../apps/api/src/bindings/new-version.ts";
import { ticketsBeforeRestart } from "../../../apps/api/src/bindings/work.ts";
import { updateChoice } from "../../../apps/worker/src/bindings/database.ts";
import { Lab, type Ticket } from "../../../apps/worker/tests/whole-path/lab.ts";
import * as run from "../../../apps/worker/tests/whole-path/run-stand-ins.ts";
import { standIn, TABLE } from "../../../apps/worker/tests/whole-path/table.ts";
import { base, fixture } from "../../../packages/features/broker/tests/fakes.ts";
import * as db from "../../../packages/platform-db/src/index.ts";
import { FILTERED, places, writePrivate } from "../factory.ts";
import { onlyMaintenance } from "../maintenance.ts";
import { type UpdateSystem, updateCommand } from "../update.ts";
import { compose } from "./compose.ts";
import { cleanHomes, id, PROJECT } from "./home.ts";
import { advance, factory } from "./launcher.ts";

const OLD = "a".repeat(40);
const NEW = "b".repeat(40);
const folders: string[] = [];

function ticket(key: string, changes: object = {}, reason: object = {}, waitsFor?: object, projectId = PROJECT) {
  const itemId = `item-${key}`;
  const unknown = { variant: "unknown" };
  return {
    ticket: { key, labels: { untrusted: true, sensitive: false, uSources: ["ticket-1"], sSources: [] } },
    startedAt: "2026-01-02T03:04:05.000Z",
    status: {
      projectId,
      itemId,
      revision: "1",
      status: "running",
      stage: { stageId: "implement", traversalSeq: 1, state: "running" },
      tasks: unknown,
      openSteers: unknown,
      spend: unknown,
      ...changes,
    },
    reason: { projectId, itemId, ...reason },
    progress: { projectId, itemId, pullRequest: { variant: "none" }, ...(waitsFor && { waitsFor }) },
  };
}
const inPhase = (phase: string) => ({
  tasks: {
    variant: "known",
    items: [{ assignmentId: "assignment-1", state: "running", run: { runId: "run-1", phase } }],
    omitted: 0,
  },
});
const written = () => ticket("ONE-1", inPhase("in_turn"));
const checked = () =>
  ticket("ONE-2", { stage: { stageId: "ship", traversalSeq: 1, state: "running" } }, {}, { kind: "checks" });

/** What GitHub knows of a commit. Main's own checks come from the push to it. */
const green = (own: object = {}, more: object[] = [], state = "SUCCESS") => ({
  statusCheckRollup: { state },
  checkSuites: {
    nodes: [
      ...more,
      {
        status: "COMPLETED",
        conclusion: "SUCCESS",
        branch: { name: "main" },
        workflowRun: { event: "push", workflow: { resourcePath: "/octo/factory/actions/workflows/ci.yml" } },
        ...own,
      },
    ],
  },
});

/** Time passes only while everything waits for it. */
function clock() {
  let time = Date.UTC(2026, 0, 2);
  const timers: { readonly at: number; resolve(): void }[] = [];
  const tick = () => {
    const next = timers.sort((a, b) => a.at - b.at).shift();
    if (!next) return;
    time = next.at;
    next.resolve();
  };
  return {
    now: () => time,
    sleep: (ms: number) =>
      new Promise<void>((resolve) => {
        timers.push({ at: time + ms, resolve });
        // Everything that is ready goes first.
        setTimeout(tick, 1);
      }),
  };
}

/** Makes the installation a managed one. Gives what Docker says about its stack. */
function manage(at: ReturnType<typeof places>, data = "data") {
  const identity = { installation: "22222222-aaaa-4222-8222-222222222222", generation: 0 };
  const pair = { ...identity, data, project: "test", created: "yesterday" };
  const record = { "x-factory": pair, volumes: { "postgres-data": { external: true, name: "db" } } };
  for (const folder of [join(at.home, data), join(at.home, "maintenance")])
    mkdirSync(folder, { recursive: true, mode: 0o700 });
  const register = (incident: string) =>
    writePrivate(join(at.home, "maintenance/register.json"), JSON.stringify({ ...identity, incident }));
  register("clear");
  writePrivate(join(at.home, "maintenance/selection.json"), JSON.stringify(record));
  const stack = compose();
  const volumes = [{ type: "volume", target: "/var/lib/postgresql", source: "postgres-data" }];
  const services = { ...stack.services, postgres: { ...stack.services.postgres, volumes } };
  const docker: UpdateSystem["docker"] = (_cwd, _env, ...args) => {
    if (args[0] === "volume")
      return JSON.stringify([{ Name: "db", CreatedAt: "yesterday", Labels: { "com.docker.compose.project": "test" } }]);
    return args.at(-1) === "--environment" ? "" : JSON.stringify({ ...stack, services, ...record });
  };
  return { docker, register };
}

function installation() {
  const folder = realpathSync(mkdtempSync(join(tmpdir(), "update-test-")));
  folders.push(folder);
  const env: Record<string, string> = { HOME: folder, FACTORY_HOME: join(folder, "home") };
  const root = join(folder, "checkout");
  const at = places(undefined, env);
  mkdirSync(at.home, { mode: 0o700 });
  mkdirSync(join(root, "deploy/local"), { recursive: true });
  mkdirSync(join(root, ".git"));
  writeFileSync(join(root, "deploy/local/.env"), "POSTGRES_PORT=1\n");
  writePrivate(
    at.running,
    JSON.stringify([{ name: "factory:up", pid: 4321, since: "today", root, build: OLD.slice(0, 12) }]),
  );
  writePrivate(join(at.home, "client.json"), JSON.stringify({ url: "http://127.0.0.1:8090", token: "owner" }));
  writePrivate(join(at.home, "readiness.json"), JSON.stringify({ ready: [PROJECT], served: [PROJECT, id(2)] }));

  const launcher = () => {
    const lock = new DatabaseSync(join(at.home, "start.lock"));
    lock.exec("BEGIN EXCLUSIVE");
    return lock;
  };
  let lock: DatabaseSync | undefined = launcher();
  const state = {
    version: OLD,
    newest: NEW,
    checks: green() as object | null,
    /** What the new version says before it ends, if it doesn't start. */
    broken: "",
    /** How it ends then. */
    brokenCode: 1,
    /** Whether the new version has database migrations, and whether it began with them. */
    check: "ready",
    migrating: true,
    copyMs: 8_000,
    /** The running containers with the database volume, and the stack's own one. */
    mountedBy: "db",
    postgres: "db",
    /** Someone starts the stack again right after it went down. */
    restarted: false,
    /** Projects whose new tickets stay closed after the start. */
    closed: [] as string[],
    crashed: false,
    /** Open tickets in the database. */
    stored: [] as { projectId: string; intakes: object[]; items: object[] }[],
    onList: () => {},
    /** The API reads the open tickets for the choice. */
    onVersion: (): unknown => ({ state: "due" }),
    failing: undefined as RegExp | undefined,
    tickets: [written(), checked()],
    after: undefined as ReturnType<typeof ticket>[] | undefined,
    stopMs: 3_000,
    pollMs: 250,
    startMs: 25_000,
    onStop: async () => {},
    /** Each time the command waits. */
    onWait: () => {},
    onStart: async () => {},
    onRollback: () => {},
    startEnv: undefined as NodeJS.ProcessEnv | undefined,
  };
  const { now, sleep } = clock();
  const calls: string[] = [];
  const said: string[] = [];
  const requests: string[] = [];
  let changed = false;
  spyOn(globalThis, "fetch").mockImplementation(
    Object.assign(
      async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = new URL(input instanceof Request ? input.url : String(input));
        requests.push(`${init?.method ?? "GET"} ${url.pathname}`);
        if (url.pathname === "/v1/capabilities")
          return Response.json({
            versions: { bootstrap: 1, families: [] },
            authorizedChoices: [PROJECT, id(2)],
            operations: [],
          });
        if (url.pathname === "/v1/instance/new-version")
          return Response.json({
            running: OLD,
            waitingFor: [],
            staysOpen: [],
            sentence: "",
            ...Object(await state.onVersion()),
          });
        state.onList();
        const projectId = url.pathname.split("/")[3];
        const rows = ((changed && state.after) || state.tickets).filter(({ status }) => status.projectId === projectId);
        // One ticket on each page.
        const place = Number(url.searchParams.get("cursor") ?? 0);
        const more = place + 1 < rows.length && { next: String(place + 1) };
        return Response.json({ projectId, items: rows.slice(place, place + 1), ...more });
      },
      { preconnect: globalThis.fetch.preconnect },
    ),
  );
  const system: UpdateSystem = {
    root,
    output: {
      log: (line) => said.push(line),
      error: (line) => said.push(line),
    },
    now,
    sleep: (ms) => {
      state.onWait();
      return sleep(ms === 250 ? state.pollMs : ms);
    },
    checkLauncher: async (at) => {
      if (readFileSync(at.running, "utf8") === "[]") throw new Error("The running launcher changed.");
    },
    build: async () => ({ commit: state.version, build: state.version.slice(0, 12) }),
    stop: (pid) => {
      expect(pid).toBe(4321);
      calls.push("stop");
      changed = true;
      void Promise.all([state.onStop(), sleep(state.stopMs)]).then(() => {
        if (!state.crashed) writePrivate(at.running, "[]");
        lock?.close();
        lock = undefined;
      });
    },
    run: async (file, args, cwd) => {
      const line = [basename(file), ...args].join(" ");
      calls.push(line);
      if (state.failing?.test(line)) throw new Error("no space left");
      if (line.startsWith("pnpm")) await sleep(8_000);
      if (line.startsWith("docker run")) await sleep(state.copyMs);
      const candidate = cwd !== root && !cwd.startsWith(join(root, "deploy"));
      if (/^(git reset|pnpm install)/.test(line) && !candidate) {
        expect(lock, "files changed under a running factory").toBe(undefined);
        // No other start can come between.
        expect(() => launcher()).toThrow();
      }
      if (line === "git rev-parse FETCH_HEAD") return state.newest;
      if (line === `git merge-base ${NEW} ${state.newest}`) return NEW;
      if (line.startsWith("git merge-base")) return OLD;
      if (line.startsWith("git remote")) return "git@github.com:octo/factory.git";
      if (line.startsWith("git reset")) state.version = args.at(-1) ?? "";
      if (line === `git reset --quiet --keep ${OLD}`) state.onRollback();
      if (line.startsWith("git worktree add")) mkdirSync(join(args.at(-2) ?? "", "deploy/local"), { recursive: true });
      if (file === "gh") return JSON.stringify(state.checks);
      if (line.endsWith("main.ts inventory")) return JSON.stringify({ state: "complete", projects: state.stored });
      if (line.endsWith("check.ts")) {
        expect(existsSync(join(cwd, "deploy/local/.env"))).toBe(true);
        return `A notice.\n${state.check}`;
      }
      if (line.startsWith("docker compose config"))
        return JSON.stringify({ ...compose(), volumes: { "postgres-data": { name: "db" } } });
      if (line === "docker compose --project-name test down") {
        state.mountedBy = state.mountedBy.replace("db", "").trim();
        state.postgres = "";
        if (state.restarted) state.mountedBy = state.postgres = "db";
      }
      if (line === "docker ps -q --no-trunc --filter volume=db") return state.mountedBy;
      if (line === "docker compose ps -q postgres") return state.postgres;
      if (line.startsWith("docker run")) expect(lock).toBe(undefined);
      return "";
    },
    start: (_root, given) => {
      state.startEnv = given;
      const isNew = state.version === NEW;
      calls.push(`start ${isNew ? "new" : "old"}`);
      lock = launcher();
      const running = Promise.withResolvers<void>();
      const end = Promise.withResolvers<{ code: number; said: string }>();
      const finish = (code: number, said = "") => {
        lock?.close();
        lock = undefined;
        end.resolve({ code, said });
      };
      void Promise.all([state.onStart(), sleep(isNew ? state.startMs : 25_000)]).then(() => {
        if (isNew && state.broken) return finish(state.brokenCode, state.broken);
        running.resolve();
        // The owner stops it later.
        void sleep(600_000).then(() => finish(0));
      });
      return {
        running: running.promise,
        ended: end.promise,
        migrating: () => state.migrating,
        closed: () => state.closed,
        kill: (signal) => {
          calls.push(`${signal} ${isNew ? "new" : "old"}`);
          finish(0);
        },
      };
    },
  };
  return {
    at,
    env,
    root,
    state,
    manage: (data?: string) => {
      const { docker, register } = manage(at, data);
      Object.assign(system, { docker });
      return register;
    },
    calls,
    said,
    requests,
    now,
    update: async (...args: string[]) => {
      const status = await updateCommand(args, env, system);
      return { status, text: said.join("\n") };
    },
  };
}

describe("one command updates the factory", () => {
  afterEach(async () => {
    await cleanHomes();
    mock.restore();
    for (const folder of folders.splice(0)) rmSync(folder, { recursive: true, force: true });
  });

  it("a ticket that is written and one that waits for its checks go on with the new version", async () => {
    const { calls, state, requests, update } = installation();
    const { status, text } = await update();
    expect(status, text).toBe(0);
    expect(state.version).toBe(NEW);
    expect(text).toMatch(/The new version runs, b{12}\. The factory was down for 36 s\./);
    expect(text).toMatch(/Ticket ONE-1 goes on\.\nTicket ONE-2 goes on\./);
    // Everything slow comes before the stop.
    const stop = calls.indexOf("stop");
    const before = calls.slice(0, stop).join("\n");
    expect(before).toMatch(/gh api graphql.*worktree add.*pnpm install.*check\.ts.*worktree remove/s);
    expect(calls.slice(stop)).toStrictEqual([
      "stop",
      `git reset --quiet --keep ${NEW}`,
      "pnpm install --frozen-lockfile --prefer-offline --config.confirmModulesPurge=false",
      "start new",
      "docker compose config --format json",
      expect.stringMatching(/main\.ts inventory$/),
    ]);
    // It only reads tickets. Nothing is cancelled and no admission is changed.
    expect(new Set(requests)).toStrictEqual(
      new Set(["GET /v1/capabilities", ...[PROJECT, id(2)].map((project) => `GET /v1/projects/${project}/work`)]),
    );
  });

  it("a manual update also drops a stale trial mark from an already filtered environment", async () => {
    const { env, state, update } = installation();
    env[FILTERED] = String(process.pid);
    env.FACTORY_HAND_BACK_TRIAL = "1";
    expect((await update()).status).toBe(0);
    expect(state.startEnv).not.toHaveProperty("FACTORY_HAND_BACK_TRIAL");
    expect(env.FACTORY_HAND_BACK_TRIAL).toBe("1");
  });

  it("stops the full start before handing back, including after going back", async () => {
    for (const broken of ["", "worker failed", "runner failed"]) {
      const { state, at, requests, calls, update } = installation();
      state.broken = broken;
      mkdirSync(at.data);
      const file = join(at.data, "new-version.json");
      writePrivate(file, JSON.stringify({ state: "updating", choice: "once-idle", available: NEW, changes: [] }));
      state.onStart = async () => {
        // The API can start and clear the choice before a worker fails.
        if (state.version === NEW) writePrivate(file, JSON.stringify({ state: "updated" }));
      };
      const { status, text } = await update(NEW, "--hand-back");
      expect(state.startEnv?.FACTORY_HAND_BACK_TRIAL).toBe(broken ? "rollback" : "1");
      expect(JSON.parse(readFileSync(file, "utf8"))).toEqual(
        broken ? { state: "failed", reason: expect.stringContaining(broken) } : { state: "updated" },
      );
      expect(status, text).toBe(0);
      expect(calls.at(-1)).toBe(broken ? "SIGTERM old" : "SIGTERM new");
      expect(requests.filter((line) => line.endsWith("capabilities"))).toHaveLength(1);
      expect(text).not.toMatch(/goes on/);
      using _free = new DatabaseSync(join(at.home, "start.lock"));
      _free.exec("BEGIN EXCLUSIVE");
      mock.restore();
    }
  });

  // Why: an agent can begin just before the preparation, and the stop would interrupt its agent.
  it("asks for running work again right before the stop", async () => {
    const chosen = { state: "due", choice: "once-idle", available: NEW, changes: [] };
    for (const [found, left] of [
      ["idle", "updated"],
      ["work", "waiting"],
      ["newer", "due"],
      ["cancelled", "available"],
      ["unreadable", "updating"],
      ["unsaved", "updating"],
    ]) {
      const { state, at, calls, update } = installation();
      mkdirSync(at.data);
      const file = join(at.data, "new-version.json");
      const save = (value: object) => writePrivate(file, JSON.stringify(value));
      save({ ...chosen, state: "updating" });
      state.onStart = async () => save({ state: "updated" });
      state.onVersion = () => {
        expect(calls.join("\n")).toMatch(/check\.ts/);
        expect(JSON.parse(readFileSync(file, "utf8"))).toEqual(chosen);
        if (found === "work") save({ ...chosen, state: "waiting" });
        if (found === "newer") save({ ...chosen, available: "c".repeat(40) });
        if (found === "cancelled") save({ state: "available", available: NEW, changes: [] });
        if (found === "unreadable") throw new Error("offline");
        const waitingFor = found === "unsaved" ? [{ projectId: PROJECT, itemId: "item-1", ticket: "ONE-1" }] : [];
        return { state: "due", waitingFor };
      };
      const done = update(NEW, "--hand-back");
      if (left === "updating") await expect(done).rejects.toThrow(/Could not check for running work/);
      else expect((await done).status).toBe(0);
      expect(calls.includes("stop"), found).toBe(found === "idle");
      expect(JSON.parse(readFileSync(file, "utf8")).state).toBe(left);
      mock.restore();
    }
  });

  // Why: a merge that the update holds back says that it waits for checks. The update would wait for it and never come.
  it("stops after the poll of a merge whose target has a failed check", async () => {
    const failed = { name: "test", kind: "check_run", status: "completed", conclusion: "failure" } as const;
    for (const [ci, reason] of [
      ["failed", "ci_base_failed"],
      // With its own checks green, the merge is held back before the target's checks are read.
      ["green", undefined],
    ] as const) {
      const { state, at, calls, update } = installation();
      mkdirSync(at.data);
      const file = join(at.data, "new-version.json");
      const chosen = { choice: "once-idle", available: NEW, changes: [] };
      const f = fixture();
      await f.ready();
      await f.send("push");
      await f.send("pr");
      f.remote.baseChecks = { ok: true, value: { headSha: base, overall: "failed", entries: [failed] } };
      const none = async () => new Map();
      const read = {
        openIntakes: async () => [{ itemId: "item-1", ticket: { identifier: "ONE-1" } }],
        work: async () => ({
          item: { status: "running", revision: 1, endReason: null, ciWaitUntil: "2099-01-02T05:04:05.000Z" },
          traversal: { stageId: "ship", traversalId: "ship-1", traversalSeq: 1 },
          movedAt: new Date(),
          runs: [],
        }),
        itemEffects: async () => new Map([["item-1", f.store.op]]),
        waitingForStep: async () => new Set(),
        waitingForSlot: async () => new Set(),
        holdingSlot: async () => new Set(),
        missingWorkflows: async () => new Set(),
        openQuestions: async () => [],
        standstills: none,
        repairWaits: none,
        providerWaits: none,
        lastReturns: none,
      } as unknown as db.Reads;
      spyOn(db, "readAfterStarts").mockImplementation(async (_context, work) => work(read, true, async () => false));
      const env = { FACTORY_DATA_ROOT: at.data, FACTORY_CHECKOUT: "checkout", FACTORY_RUNNING_COMMIT: OLD };
      const context = { projectId: PROJECT } as unknown as db.ProjectContext;
      const versions = await openVersions(
        env,
        async () => true,
        (begun) => ticketsBeforeRestart(context, begun),
      );
      const answer = versions.bindings.find(([name]) => name === "GetNewVersion")?.[1] ?? expect.unreachable();
      const owner = { verifiedOwnerChannel: true } as Parameters<typeof answer>[0];
      const polls: unknown[] = [];
      // The ship stage polls while the update is due. The API then reads what the broker stored.
      state.onVersion = async () => {
        f.store.otherWrite = updateChoice(at.data).begun();
        f.remote.ci = ci;
        const { receiptState, recoveryRef } = await f.dispatch(f.request("merge"));
        polls.push([f.store.otherWrite, receiptState, recoveryRef]);
        return answer(owner, {}, {});
      };
      state.onStart = async () => writePrivate(file, JSON.stringify({ state: "updated" }));
      writePrivate(file, JSON.stringify({ ...chosen, state: "updating" }));
      expect((await update(NEW, "--hand-back")).status).toBe(0);
      expect(polls).toStrictEqual([[true, "proposed", reason]]);
      expect(f.sends).toHaveLength(2);
      expect(calls).toContain("stop");
      expect(JSON.parse(readFileSync(file, "utf8")).state).toBe("updated");
      mock.restore();
    }
  });

  it("rolls back and retries recording the failure when the trial leaves the writer lock", async () => {
    const { state, at, update } = installation();
    mkdirSync(at.data);
    const file = join(at.data, "new-version.json");
    state.broken = "worker failed";
    state.onStart = async () => {
      if (state.version === OLD) return rmSync(`${file}.writing`);
      writePrivate(file, JSON.stringify({ state: "updated" }));
      writePrivate(`${file}.writing`, "");
    };
    const { status, text } = await update(NEW, "--hand-back");
    expect(status, text).toBe(0);
    expect(text).toContain("EEXIST");
    expect(state.version).toBe(OLD);
    expect(JSON.parse(readFileSync(file, "utf8"))).toEqual({
      state: "failed",
      reason: expect.stringMatching(/worker failed.*previous version started again/),
    });
  });

  it("records rollback only in the data folder selected before the stop", async () => {
    const { state, at, manage, update } = installation();
    manage("data-copy");
    const active = join(at.home, "data-copy/new-version.json");
    mkdirSync(at.data);
    const inactive = join(at.data, "new-version.json");
    const other = JSON.stringify({ state: "available", available: "c".repeat(40), changes: [] });
    writePrivate(inactive, other);
    state.broken = "worker failed";
    state.onStart = async () => {
      if (state.version === NEW) writePrivate(active, JSON.stringify({ state: "updated" }));
    };
    expect((await update(NEW, "--hand-back")).status).toBe(0);
    expect(JSON.parse(readFileSync(active, "utf8"))).toEqual({
      state: "failed",
      reason: expect.stringMatching(/worker failed.*previous version started again/),
    });
    expect(readFileSync(inactive, "utf8")).toBe(other);
  });

  it("keeps the trial failure if Ctrl-C interrupts rollback before the previous version starts", async () => {
    const { state, at, update } = installation();
    mkdirSync(at.data);
    const file = join(at.data, "new-version.json");
    state.broken = "worker failed";
    state.onStart = async () => writePrivate(file, JSON.stringify({ state: "updated" }));
    state.onRollback = () => process.emit("SIGINT", "SIGINT");
    await expect(update(NEW, "--hand-back")).rejects.toThrow(/update was interrupted/);
    expect(state.version).toBe(OLD);
    expect(JSON.parse(readFileSync(file, "utf8"))).toEqual({
      state: "failed",
      reason: expect.stringMatching(/worker failed$/),
    });
  });

  it("checks and takes the chosen main commit even when main has moved", async () => {
    const { state, calls, update } = installation();
    state.newest = "c".repeat(40);
    await expect(update("--help")).rejects.toThrow(/Usage/);
    await expect(update(NEW, NEW)).rejects.toThrow(/Usage/);
    await expect(update("d".repeat(40))).rejects.toThrow(/main/);
    expect((await update(OLD)).status).toBe(0);
    state.checks = green({ conclusion: "FAILURE" });
    await expect(update(NEW)).rejects.toThrow(/not green/);
    expect(calls).not.toContain("stop");
    expect(calls.join("\n")).toContain(`sha=${NEW}`);
    state.checks = green();
    expect((await update(NEW)).status).toBe(0);
    expect(state.version).toBe(NEW);
  });

  it("nothing is stopped for a version whose checks aren't green, or that can't be prepared", async () => {
    for (const [change, why] of [
      [{ checks: green({ status: "IN_PROGRESS", conclusion: null }) }, /not green: they still run/],
      [{ checks: green({ conclusion: "FAILURE" }, [], "FAILURE") }, /not green: failure/],
      [{ checks: green({}, [], "PENDING") }, /not green: pending/],
      // The merge queue's checks of the same commit are not main's own.
      [
        {
          checks: green({
            workflowRun: { event: "merge_group", workflow: { resourcePath: "/octo/factory/actions/workflows/ci.yml" } },
          }),
        },
        /not green: main's ci has no result for it yet\.$/,
      ],
      // Another workflow that ran for the push says nothing about them, even with the same name.
      [
        {
          checks: green({
            workflowRun: {
              event: "push",
              workflow: { name: "ci", resourcePath: "/octo/factory/actions/workflows/docs.yml" },
            },
          }),
        },
        /not green: main's ci has no result for it yet\.$/,
      ],
      [{ checks: green({ branch: { name: "other" } }) }, /not green: main's ci has no result for it yet\.$/],
      [
        { checks: { statusCheckRollup: null, checkSuites: { nodes: [] } } },
        /not green: main's ci has no result for it yet\.$/,
      ],
      [{ checks: null }, /not green: main's ci has no result for it yet\.$/],
      [{ checks: { statusCheckRollup: null, checkSuites: null } }, /not green: main's ci has no result for it yet\.$/],
      // An overall success doesn't stand in for a result that is missing.
      [{ checks: green({ conclusion: null }) }, /not green: a result is missing\.$/],
      [{ checks: { ...green(), statusCheckRollup: null } }, /not green: a result is missing\.$/],
      [{ failing: /check\.ts$/ }, /no space left/],
      [{ failing: /^pnpm install/ }, /no space left/],
    ] as const) {
      const { state, calls, update } = installation();
      Object.assign(state, change);
      await expect(update()).rejects.toThrow(why);
      expect(calls).not.toContain("stop");
      expect(state.version).toBe(OLD);
      if (calls.some((call) => call.includes("worktree add"))) expect(calls.at(-1)).toMatch(/^git worktree remove/);
      mock.restore();
    }
    const { state, calls, update } = installation();
    state.newest = OLD;
    expect(await update()).toMatchObject({ status: 0, text: expect.stringMatching(/already has the newest version/) });
    expect(calls).not.toContain("stop");
  });

  it("a new version that doesn't start leaves the previous one running with the same tickets", async () => {
    for (const change of [
      { broken: "API ended with exit code 1: bad setting" },
      { broken: "The factory is stopped.", brokenCode: 0 },
      // It has migrations, but failed before the first one.
      { broken: "The stack is not healthy.", check: "expand", migrating: false },
    ]) {
      const { state, calls, manage, update } = installation();
      if (change.check) manage();
      Object.assign(state, change);
      const { status, text } = await update();
      expect(status).toBe(1);
      expect(state.version).toBe(OLD);
      expect(text).toInclude(`did not start: ${change.broken}\nGoing back to ${"a".repeat(12)}.`);
      expect(text).toMatch(/The previous version runs again, a{12}\..*ONE-1 goes on\.\nTicket ONE-2 goes on\./s);
      expect(calls.filter((call) => /^(stop|start|git reset|SIG)/.test(call))).toStrictEqual([
        "stop",
        `git reset --quiet --keep ${NEW}`,
        "start new",
        `git reset --quiet --keep ${OLD}`,
        "start old",
      ]);
      expect(calls.join("\n")).not.toMatch(/-v db:\/(?!from:ro )/);
      mock.restore();
    }
  });

  // Why: the previous version can't use a changed database, and what a worker pushed since can't be taken back.
  it("a new version that fails once its migration has begun leaves the factory stopped, with the copy", async () => {
    const { state, calls, manage, update, said } = installation();
    manage();
    Object.assign(state, { check: "expand", broken: "API ended with exit code 1: bad setting" });
    const failed = await update().catch((error: Error) => error.message);
    expect(said.join("\n")).toMatch(/did not start: API ended with exit code 1: bad setting$/);
    expect(failed).toMatch(
      /begun to change the database.*factory is stopped.*Docker volume db-before-update-[\da-f-]{36}\./,
    );
    expect(failed).toMatch(/start the new version with: pnpm factory:up$/);
    expect(state.version).toBe(NEW);
    expect(calls).not.toContain("start old");
    // The copy is written once, and never read or removed.
    expect(calls.filter((call) => call.includes("before-update"))).toStrictEqual([
      expect.stringMatching(/^docker run .* -v db:\/from:ro -v db-before-update-[\da-f-]{36}:\/to /),
    ]);
  });

  // Why: a stack that the owner started runs on when the factory stops, and a database in use can't be copied.
  it("a version with migrations copies the stopped database, however long it takes, and names the copy", async () => {
    const { state, calls, manage, update } = installation();
    manage();
    state.check = "expand";
    state.copyMs = 600_000;
    const { status, text } = await update();
    expect(status).toBe(0);
    expect(text).toMatch(/The new version runs.* in the Docker volume db-before-update-[\da-f-]{36}\./);
    const stop = calls.indexOf("stop");
    expect(calls.slice(stop + 1, stop + 4)).toStrictEqual([
      "docker compose --project-name test down",
      "docker ps -q --no-trunc --filter volume=db",
      expect.stringMatching(/^docker run /),
    ]);
  });

  // Why: the stack of an installation that isn't managed can belong to something else.
  it("a version with migrations stops nothing on an installation that isn't managed", async () => {
    const { state, calls, update } = installation();
    state.check = "expand";
    await expect(update()).rejects.toThrow(/^This command doesn't manage this installation, [^.]+\.$/);
    expect(state.version).toBe(OLD);
    expect(calls).not.toContain("stop");
    expect(calls.join("\n")).not.toMatch(/docker (compose .*down|run)/);
  });

  // Why: a container outside the stack writes on after the stack is down, and the copy would be inconsistent.
  it("a database volume that another container uses is never copied", async () => {
    const before = installation();
    before.manage();
    Object.assign(before.state, { check: "expand", mountedBy: "db\nother" });
    await expect(before.update()).rejects.toThrow(/^Another container uses the database volume db, [^.]+\.$/);
    expect(before.calls).not.toContain("stop");
    mock.restore();

    // Another one comes while the factory stops, or the stack's own one is back after the stack went down.
    for (const restarted of [false, true]) {
      const { state, calls, manage, update } = installation();
      manage();
      Object.assign(state, { check: "expand", restarted });
      state.onStop = async () => {
        if (!restarted) state.mountedBy = "db\nother";
      };
      const { status, text } = await update();
      expect(status).toBe(1);
      expect(text).toMatch(/did not start: Another container uses the database volume db/);
      expect(text).toMatch(/The previous version runs again/);
      expect(calls.join("\n")).not.toMatch(/docker run/);
      mock.restore();
    }
  });

  // Why: the factory runs on for days, and the login that reads the checks must not stay in its environment.
  it("the factory is started without the update's own variables", async () => {
    const { env, state, update } = installation();
    const kept = { ...env, COMPOSE_PROJECT_NAME: "test", FACTORY_PORT: "18090" };
    Object.assign(env, kept, { GH_TOKEN: "private", FACTORY_HAND_BACK_TRIAL: "1" });
    expect((await update()).status).toBe(0);
    expect(state.startEnv).toStrictEqual({ ...kept, [FILTERED]: String(process.pid) });
  });

  it("a project whose new tickets stay closed is named with the version that runs", async () => {
    const { state, update } = installation();
    state.closed = [id(2)];
    const { status, text } = await update();
    expect(text).toInclude(`New tickets stay closed for now in ${id(2)}.`);
    // It didn't run before either.
    expect(status).toBe(0);
    expect(text).not.toMatch(/not complete/);
  });

  it("a project that ran before and takes no new tickets now leaves the update incomplete", async () => {
    const { state, update } = installation();
    state.closed = [PROJECT];
    const { status, text } = await update();
    expect(status).toBe(1);
    expect(text).toInclude(
      `The update is not complete: ${PROJECT} ran before the update and takes no new tickets now.`,
    );
    expect(text).toMatch(/Ticket ONE-1 goes on\./);
    mock.restore();

    // Its runner confirms the checks a moment later.
    const later = installation();
    later.state.closed = [PROJECT];
    later.state.onWait = () => {
      if (later.said.some((line) => line.startsWith("The new version runs"))) later.state.closed = [];
    };
    expect(await later.update()).toMatchObject({ status: 0, text: expect.not.stringMatching(/not complete/) });
  });

  // Why: Git would find the checkout above an unpacked release and change that.
  it("a folder without a .git of its own is refused before Git is asked", async () => {
    const { root, calls, update } = installation();
    rmSync(join(root, ".git"), { recursive: true });
    await expect(update()).rejects.toThrow(/not a Git checkout/);
    expect(calls).toStrictEqual([]);
  });

  it("an incident or another launcher that comes while the tickets are listed stops nothing", async () => {
    for (const [change, why] of [
      [({ home }) => writePrivate(join(home, "incident.json"), "{}"), /Check the incident register/],
      [({ running }) => writePrivate(running, "[]"), /launcher changed/],
    ] satisfies [(at: ReturnType<typeof places>) => void, RegExp][]) {
      const { at, state, calls, update } = installation();
      state.onList = () => change(at);
      await expect(update()).rejects.toThrow(why);
      expect(calls).not.toContain("stop");
      mock.restore();
    }
  });

  it("an incident while the factory stops leaves its version and its database alone", async () => {
    const { state, calls, manage, update } = installation();
    const register = manage();
    state.check = "expand";
    state.onStop = async () => register("open");
    await expect(update()).rejects.toThrow(/its version is unchanged\. Check the incident register/);
    expect(calls.at(-1)).toBe("stop");
  });

  it("an owner who stops the start gets no other version instead", async () => {
    const { state, calls, update } = installation();
    state.onStart = async () => {
      await Promise.resolve();
      process.emit("SIGINT", "SIGINT");
    };
    await expect(update()).rejects.toThrow(/^The factory is stopped\. Start it with: pnpm factory:up$/);
    expect(calls.slice(-2)).toStrictEqual(["start new", "SIGINT new"]);
  });

  it("a factory that doesn't stop is not forced", async () => {
    for (const [change, why] of [
      [{ pollMs: 30_000, onStop: () => new Promise<void>(() => {}) }, /did not stop in time\. It was not forced/],
      [{ crashed: true }, /ended without a clean stop/],
    ] as const) {
      const { state, calls, update } = installation();
      Object.assign(state, change);
      await expect(update()).rejects.toThrow(why);
      expect(state.version).toBe(OLD);
      expect(calls.at(-1)).toBe("stop");
      mock.restore();
    }
  });

  it("nothing is stopped while a project is added or changed, or while another update runs", async () => {
    const adding = installation();
    mkdirSync(join(adding.at.home, "project-requests"), { mode: 0o700 });
    writePrivate(join(adding.at.home, "project-requests/one.state.json"), "{}");
    await expect(adding.update()).rejects.toThrow(/A project is being added or changed/);
    expect(adding.calls).toStrictEqual([]);
    mock.restore();

    // The launcher answers the hold, and has a request in work.
    const busy = installation();
    const readiness = join(busy.at.home, "readiness.json");
    busy.state.onWait = () => {
      const { since } = JSON.parse(readFileSync(join(busy.at.home, "additions.json"), "utf8"));
      const additions = { open: false, because: "maintenance", busy: true, holdSince: since };
      writePrivate(readiness, JSON.stringify({ ready: [PROJECT], additions }));
    };
    writePrivate(readiness, JSON.stringify({ ready: [PROJECT], additions: { open: true } }));
    await expect(busy.update()).rejects.toThrow(/A project is being added or changed/);
    expect(busy.calls).not.toContain("stop");
    mock.restore();

    const twice = installation();
    using _other = onlyMaintenance(twice.at);
    await expect(twice.update()).rejects.toThrow(/Another maintenance command is running/);
    expect(twice.calls).toStrictEqual([]);
  });

  // Why: only the version that runs is a sure way back.
  it("another checkout or another version is refused before anything stops", async () => {
    for (const [other, why] of [
      [{ root: "/elsewhere" }, /not started from this checkout as it is now/],
      [{ build: "c".repeat(12) }, /not started from this checkout as it is now/],
      [{ root: undefined, build: undefined }, /not started from this checkout as it is now/],
    ] as const) {
      const { at, root, calls, update } = installation();
      const launcher = {
        name: "factory:up",
        pid: 4321,
        since: "today",
        root,
        build: OLD.slice(0, 12),
        ...other,
      };
      writePrivate(at.running, JSON.stringify([launcher]));
      await expect(update()).rejects.toThrow(why);
      expect(calls).toStrictEqual([]);
      mock.restore();
    }
  });

  /** Updates the real launcher, with stand-ins for the programs that it starts. */
  async function launched({
    failing = false,
    check = "ready",
    noChecks = false,
    onStop = async () => {},
    onRunning = async () => {},
  }: {
    failing?: boolean;
    check?: string;
    noChecks?: boolean;
    onStop?: () => Promise<void>;
    onRunning?: () => Promise<void>;
  } = {}) {
    const { launch, readiness, at, env, root, put } = await factory();
    mkdirSync(join(root, ".git"), { recursive: true });
    let running = launch();
    await running;
    expect(readiness().ready).toStrictEqual([PROJECT]);
    // The launcher's stand-ins know no managed stack, so only the update sees one, until the factory stops.
    const managed = check === "ready" ? undefined : manage(at);
    const seen: string[] = [];
    let version = OLD;
    const over = Promise.withResolvers<{ code: number; said: string }>();
    const text: string[] = [];
    const status = await updateCommand([], env, {
      root,
      output: {
        log: (line) => {
          text.push(line);
          // The look at the tickets comes last. Then the owner stops it.
          if (line.startsWith("Ticket ONE-2"))
            void running.then((up) => up.stop()).then(() => over.resolve({ code: 0, said: "" }));
        },
        error: () => {},
      },
      sleep: advance,
      now: () => Date.now(),
      checkLauncher: async () => {},
      docker: managed?.docker ?? (() => ""),
      build: async () => ({ commit: version, build: version.slice(0, 12) }),
      tickets: async () => JSON.parse(JSON.stringify([written(), checked()])),
      stop: () => {
        if (managed) rmSync(join(at.home, "maintenance"), { recursive: true });
        void onStop().then(async () => (await running).stop());
      },
      run: async (file, args) => {
        const line = [basename(file), ...args].join(" ");
        if (line === "git rev-parse FETCH_HEAD") return NEW;
        if (line.startsWith("git merge-base")) return OLD;
        if (line.startsWith("git remote")) return "git@github.com:octo/factory.git";
        if (line.startsWith("git worktree add"))
          mkdirSync(join(args.at(-2) ?? "", "deploy/local"), { recursive: true });
        if (file === "gh") return JSON.stringify(green());
        if (line.endsWith("check.ts")) return check;
        if (line.endsWith("main.ts inventory")) return JSON.stringify({ state: "complete", projects: [] });
        if (line.startsWith("git reset")) {
          seen.push(`changes the version, new starts ${readiness().ready.length ? "open" : "closed"}`);
          version = args.at(-1) ?? "";
        }
        if (line.startsWith("docker compose config"))
          return JSON.stringify({ ...compose(), volumes: { "postgres-data": { name: "db" } } });
        return "";
      },
      start: () => {
        const name = version === NEW ? "new" : "old";
        if (version === NEW && failing) put("fail-worker", "");
        if (version === NEW && noChecks) put("no-checks", "");
        const up = Promise.withResolvers<void>();
        let migrating = false;
        let closed: readonly string[] = [];
        running = launch("up", (step) => {
          const at = step === "migrating" ? step : `running without ${step.closed.length}`;
          seen.push(`${name} ${at}, new starts ${readiness().ready.length ? "open" : "closed"}`);
          if (step === "migrating") migrating = true;
          else {
            closed = step.closed;
            void onRunning().then(() => up.resolve());
          }
        });
        const ended = running.then((up) => (up.ended() ? { code: 1, said: up.text() } : over.promise));
        return { running: up.promise, ended, migrating: () => migrating, closed: () => closed, kill: () => {} };
      },
    }).catch((error: Error) => error.message);
    expect(JSON.parse(readFileSync(at.running, "utf8"))).toStrictEqual([]);
    return { status, seen: [...new Set(seen)], text: text.join("\n"), version };
  }

  it("with the real launcher a worker that fails after a migration leaves the factory stopped", async () => {
    const { status, version, seen } = await launched({ failing: true, check: "expand" });
    expect(status).toMatch(/begun to change the database/);
    expect(version).toBe(NEW);
    expect(seen.join()).not.toMatch(/old /);
  }, 30_000);

  it("with the real launcher a runner without program checks leaves the update incomplete", async () => {
    const { status, text } = await launched({ noChecks: true });
    expect(status, text).toBe(1);
    expect(text).toInclude(`The update is not complete: ${PROJECT} ran before the update`);
  }, 30_000);

  // Why: a migration that the update doesn't know of would let the previous version start on a changed database.
  it("no program of a start with a migration begins before the update knows of it", async () => {
    const { launch, lines } = await factory();
    const told = Promise.withResolvers<void>();
    const asked = Promise.withResolvers<void>();
    const up = launch("up", (step) => {
      if (step !== "migrating") return;
      asked.resolve();
      return told.promise;
    });
    await asked.promise;
    await advance(1_000);
    expect(lines("started")).toStrictEqual([]);
    told.resolve();
    await up;
    expect(lines("started")).not.toStrictEqual([]);
    await (await up).stop();
  });

  // Why: both workflows run for real here. Their workers end with the old launcher and come back once the next one runs.
  it("with the real launcher both workflows go on by themselves, with the new version or the previous one", async () => {
    for (const failing of [false, true]) {
      const labs = await Promise.all([Lab.open(), Lab.open()]);
      const [first, second] = labs;
      if (!first || !second) expect.unreachable();
      const begun = Promise.withResolvers<void>();
      const back = Promise.withResolvers<void>();
      // The turn is lost with the runner that started it.
      const cut = standIn("session.runTurn.v1", (world) => async (request) => {
        if (world.count("session.runTurn.v1") === 1) {
          world.losses = 1;
          begun.resolve();
          await back.promise;
        }
        return run.runTurn(world)(request);
      });
      const deliver = async (ticket: Ticket) => {
        expect((await ticket.end()).item.tag).toBe("closed");
        expect(ticket.world.problems).toStrictEqual([]);
        expect(ticket.world.runs.size).toBe(1);
      };
      try {
        await first.ticket([...TABLE.filter(({ name }) => name !== cut.name), cut], (writing) =>
          second.ticket(TABLE, async (waiting) => {
            await writing.start();
            await begun.promise;
            await waiting.start();
            await waiting.resolve(await waiting.asked(), "approved");
            while (waiting.world.ciPending) await new Promise((resolve) => setTimeout(resolve, 1));
            expect(waiting.world.codeHost.pullRequest).toBe("open");

            const { status, text, version, seen } = await launched({
              failing,
              onStop: async () => void (await Promise.all(labs.map((lab) => lab.stopWorkers()))),
              onRunning: async () => {
                await Promise.all(labs.map((lab) => lab.startWorkers()));
                back.resolve();
              },
            });
            expect(status, text).toBe(failing ? 1 : 0);
            expect(version).toBe(failing ? OLD : NEW);
            if (failing) expect(text).toMatch(/did not start: .*Temporal did not accept this worker/s);
            const name = failing ? "old" : "new";
            expect(seen).toStrictEqual([
              "changes the version, new starts closed",
              "new migrating, new starts closed",
              ...(failing ? ["old migrating, new starts closed"] : []),
              `${name} running without 0, new starts open`,
            ]);
            expect(waiting.world.codeHost.pullRequest).toBe("open");

            await writing.resolve(await writing.asked(), "approved");
            await deliver(writing);
            await deliver(waiting);
            expect(writing.world.count("session.runTurn.v1")).toBe(2);
            expect(waiting.world.count("session.runTurn.v1")).toBe(1);
          }),
        );
      } finally {
        back.resolve();
        await Promise.all(labs.map((lab) => lab.close()));
      }
      await cleanHomes();
      mock.restore();
    }
  }, 30_000);

  it("a ticket that starts after the look at the others and before the stop is named too", async () => {
    const { now, state, update } = installation();
    const later = ticket("ONE-7");
    later.startedAt = "2026-02-03T00:00:00.000Z";
    state.after = [...state.tickets, ticket("ONE-6", { status: "failed" }, { endReason: "ci_failed" }), later];
    const [, , late] = state.after;
    // The API still takes tickets while the factory stops.
    state.onStop = async () => {
      if (late) late.startedAt = new Date(now() + 1).toISOString();
    };
    const { text } = await update();
    expect(text).toMatch(/Ticket ONE-2 goes on\.\nTicket ONE-6 does not go on\. .+/);
    expect(text).not.toMatch(/ONE-7/);
  });

  it("a ticket that starts late in a project that isn't served any more is named from the database", async () => {
    const { at, state, calls, update } = installation();
    state.stored = [
      { projectId: PROJECT, intakes: [{ itemId: "item-NEW" }], items: [{ itemId: "item-ONE-1" }] },
      { projectId: id(2), intakes: [{ itemId: "item-TWO-2" }], items: [{ itemId: "item-TWO-1" }] },
    ];
    state.tickets.push(ticket("TWO-1", {}, {}, undefined, id(2)));
    state.after = [written(), checked()];
    state.onStart = async () =>
      writePrivate(join(at.home, "readiness.json"), JSON.stringify({ ready: [PROJECT], served: [PROJECT] }));
    const { text } = await update();
    expect(text).toMatch(/Ticket TWO-1 does not go on\./);
    expect(text).toInclude(
      `The ticket with the item ID item-TWO-2 does not go on. Its project ${id(2)} doesn't run. The lines above say why.`,
    );
    expect(text).not.toMatch(/item-(TWO-1|ONE-1|NEW)/);
    expect(calls.at(-1)).toMatch(/inventory$/);
    mock.restore();

    const unread = installation();
    unread.state.failing = /inventory$/;
    expect((await unread.update()).text).toMatch(/ONE-2 goes on\.\nCould not check every open ticket\. no space left/);
  });

  it("a failed installation or backup brings the previous version back too", async () => {
    for (const failing of [new RegExp(`^git reset.*${NEW}`), /^docker run.*db:\/from/]) {
      const { state, calls, manage, update } = installation();
      manage();
      Object.assign(state, { failing, check: "expand" });
      const { status, text } = await update();
      expect(status).toBe(1);
      expect(text).toMatch(/did not start: .*no space left/);
      expect(state.version).toBe(OLD);
      expect(calls).not.toContain("start new");
      mock.restore();
    }
  });

  it("a ticket that doesn't go on is named with the reason", async () => {
    const { at, state, update } = installation();
    const other = ticket("TWO-1", {}, {}, undefined, id(2));
    state.tickets = [
      written(),
      checked(),
      ticket("ONE-3"),
      ticket("ONE-4", inPhase("stopped")),
      other,
      ticket("ONE-5"),
      ticket("ONE-6"),
    ];
    state.after = [
      ticket("ONE-1", inPhase("stopped")),
      ticket("ONE-2", {}, {}, { kind: "workflow_missing" }),
      ticket("ONE-3", { status: "failed" }, { endReason: "ci_failed" }),
      ticket("ONE-4", inPhase("stopped")),
      other,
      ticket("ONE-5", { status: "delivered" }),
      ticket("ONE-6", {}, {}, { kind: "plan_publication", reason: "1:3:repair:two-9" }),
    ];
    const { status, text } = await update();
    expect(status).toBe(0);
    for (const key of ["ONE-1", "ONE-2", "ONE-3"])
      expect(text).toMatch(new RegExp(`Ticket ${key} does not go on\\. .+`));
    // Its owner had stopped it before, and still has to resume it.
    expect(text).toMatch(/Ticket ONE-4 does not go on\. .+ That was so before the update\./);
    expect(text).not.toMatch(/Ticket ONE-1 .*before the update/);
    expect(text).toInclude(`Ticket TWO-1 does not go on. Its project ${id(2)} doesn't run.`);
    expect(text).toMatch(/Ticket ONE-5 goes on\./);
    expect(text).toMatch(/Ticket ONE-6 does not go on\. .+ Check the plan publisher log/);
    expect(existsSync(join(at.home, "start.lock"))).toBe(true);
  });

  it("it refuses a factory that doesn't run", async () => {
    const { at, calls, update } = installation();
    writePrivate(at.running, "[]");
    await expect(update()).rejects.toThrow(/doesn't run/);
    expect(calls).toStrictEqual([]);
  });
});
