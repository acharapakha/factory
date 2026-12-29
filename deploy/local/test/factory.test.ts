// The factory's start and stop, with small programs in place of the real ones and private folders in a temporary home.
import { afterEach, expect, jest, mock, onTestFinished, spyOn, test } from "bun:test";
import { execFileSync, spawn, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { once } from "node:events";
import {
  chmodSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { createServer as httpServer } from "node:http";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { setTimeout as pause } from "node:timers/promises";
import { gzipSync } from "node:zlib";
import { parseHostSettings, parseRunnerConfig } from "../../../apps/runner/src/bindings/runner.ts";
import { machineDefaults, parseProjectFile } from "../../../packages/features/projects/src/api/index.ts";
import { acceptOwn, addOwn, findOwnConnector } from "../../../packages/platform/own/src/index.ts";
import { loadPacks } from "../../../packages/platform/packs/src/index.ts";
import { findBoard, installBoard, installNewestBoard } from "../board.ts";
import { readBuild } from "../build.ts";
import {
  type Machine,
  places,
  plan,
  prepare,
  readProject,
  readStack,
  stackState,
  startLogins,
  writeReadiness,
} from "../factory.ts";
import { type Program, type Projects, type Supervision, supervise } from "../supervisor.ts";
import { reopen, waitForUpdate } from "../update.ts";
import { freePorts } from "./free-ports.ts";
import { recoveryHome } from "./home.ts";
import { releases } from "./releases.ts";
import "../../../packages/testkit/src/leftovers.ts";

afterEach(() => {
  mock.restore();
  jest.useRealTimers();
});

const repository = realpathSync(join(import.meta.dirname, "../../.."));
/** The checkout has no board of its own. */
const BOARD = { FACTORY_BOARD_APP: join(repository, "scripts/stand-in-board") };
const PROJECT = "11111111-aaaa-4111-8111-111111111111";
const machine: Machine = {
  project: {
    file: "/project.yaml",
    projectId: PROJECT,
    profileId: "main",
    profiles: { main: { provider: "claude", model: "a-model", effort: "high", modelClass: "coding" } },
    approvalCode: false,
    criticalPaths: [],
    passthrough: false,
    reviewApproval: true,
    helpers: false,
  },
  build: "build-1",
  apiEnv: { FACTORY_CLAUDE_PROGRAM: "/claude", FACTORY_LINEAR_PLUGIN: "/plugin" },
  dockerSocket: "/d",
  image: `sandbox-base@sha256:${"a".repeat(64)}`,
  scanner: "/scanner",
};

function home(): string {
  const path = realpathSync(mkdtempSync(join(tmpdir(), "factory-home-")));
  onTestFinished(() => rmSync(path, { recursive: true, force: true }));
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
/** The file that a start of the board runs. */
function startedProgram(home: string) {
  const board = findBoard(home, {});
  return "program" in board ? realpathSync(board.program) : board.problem;
}
function alive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

async function waitForExit(pid: number): Promise<void> {
  const deadline = AbortSignal.timeout(2_000);
  while (alive(pid)) await pause(5, undefined, { signal: deadline });
  await pause(10);
}

/** For a test that waits for a line or a call. It runs in real time, also if the test has its own clock. */
const LIMIT = { timeout: 60_000 };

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
/** It fails once `file` is there. Before that, its last line could overtake the one that says it is ready. */
const failsOnce = (file: string) => `setInterval(() => {
  if (!require("node:fs").existsSync(${JSON.stringify(file)})) return;
  console.error('lost');
  process.exit(4);
}, 5)`;
const step = (name: string, code: string, undo?: string): Program => ({
  name,
  cwd: tmpdir(),
  env: {},
  command: [process.execPath, "-e", code],
  ...(undo === undefined ? {} : { undo: [process.execPath, "-e", undo] }),
});

/** It ends at once, and what it started says the readiness line after that. */
const exitsBeforeItsLine = (name: string, exitCode: number): Program => ({
  ...step(
    name,
    `require("node:child_process").spawn("sh", ["-c", "sleep 0.2; echo ready; sleep 0.2"],
       { detached: true, stdio: "inherit" }).unref();
     process.exitCode = ${exitCode};`,
  ),
  env: { PATH: "/bin:/usr/bin" },
  ready: /^ready$/,
});

/** Runs the programs and gives what was reported, what they noted and every process ID they had. */
async function run(programs: (log: string) => Supervision["programs"], more: Partial<Supervision> = {}) {
  const log = join(home(), "log");
  const reported: string[] = [];
  const pids = new Set<number>();
  const stop = new AbortController();
  const { running: onRunning, ...rest } = more;
  let current: number[] = [];
  // A test that ran out of time leaves them behind.
  onTestFinished(() => {
    for (const pid of current.filter(alive)) process.kill(-pid, "SIGKILL");
  });
  const result = await supervise({
    programs: programs(log),
    signal: stop.signal,
    report: (line) => reported.push(line),
    running: async (all) => {
      current = all.map(({ pid }) => pid);
      for (const pid of current) pids.add(pid);
      await onRunning?.(all);
    },
    onReady: () => stop.abort(),
    ...rest,
  }).then(
    () => "stopped",
    (error: Error) => error.message,
  );
  current = [];
  expect([...pids].filter(alive), "a program is still running").toStrictEqual([]);
  return {
    result,
    reported,
    pids: [...pids],
    noted: existsSync(log) ? readFileSync(log, "utf8").trim().split("\n") : [],
  };
}

// Why: the worker needs the migrated database, and a stop in the wrong order takes the database from under it.
test("programs start one after another and stop in the opposite order, with the steps taken back last", async () => {
  const append = (log: string, text: string) =>
    `require("node:fs").appendFileSync(${JSON.stringify(log)}, "${text}\\n")`;
  const { result, noted } = await run((log) => [
    step("stack", append(log, "stack up"), append(log, "stack down")),
    lasting("api", log),
    lasting("worker", log),
  ]);
  if (result !== "stopped") expect.unreachable();
  expect(noted).toStrictEqual(["stack up", "start api", "start worker", "stop worker", "stop api", "stack down"]);
});

// Why: without the worker the owner can still see and cancel tickets. Ending everything would take that away, too.
test("a program that has nothing to serve sits out, and only one that may do so", async () => {
  let without: string | undefined;
  const programs = (maySitOut: boolean) => (log: string) => [
    lasting("api", log),
    { ...lasting("worker", log, "process.exit(75)"), maySitOut },
    lasting("runner", log),
  ];
  const stop = new AbortController();
  const onReady = (name?: string) => {
    without = name;
    stop.abort();
  };
  const { result, noted } = await run(programs(true), { onReady, signal: stop.signal });
  expect([result, without]).toStrictEqual(["stopped", "worker"]);
  expect(noted).toStrictEqual(["start api", "start worker", "stop api"]);
  if ((await run(programs(false))).result !== "worker ended with exit code 75") expect.unreachable();
});

// Why: workers that sit out must be left out of the runner's plan, while other workers can still serve.
test("startup continues past opt-outs and later stages receive the readiness lines", async () => {
  let log: string;
  const { result, noted, reported } = await run(
    (file) => {
      log = file;
      const optOut = (name: string): Program => ({ ...lasting(name, log, "process.exit(75)"), maySitOut: "continue" });
      return [
        lasting("api", log),
        optOut("worker-a"),
        lasting("worker-b", log),
        optOut("worker-c"),
        ({ ready, satOut }) => {
          expect(satOut).toStrictEqual(["worker-a", "worker-c"]);
          expect(ready).toStrictEqual([
            { name: "api", line: "ready" },
            { name: "worker-b", line: "ready" },
          ]);
          return [
            {
              ...lasting("runner", log, 'console.error("ready for worker-b")'),
              ready: /^ready for /,
            },
          ];
        },
        ({ ready }) => {
          expect(ready.at(-1)).toStrictEqual({ name: "runner", line: "ready for worker-b" });
          writeFileSync(log, "publish readiness\n", { flag: "a" });
          return [];
        },
      ];
    },
    { onStopping: () => writeFileSync(log, "clear readiness\n", { flag: "a" }) },
  );
  if (result !== "stopped") expect.unreachable();
  if (!reported.includes("worker-a ended with exit code 75. Startup continues.")) expect.unreachable();
  expect(noted).toStrictEqual([
    "start api",
    "start worker-a",
    "start worker-b",
    "start worker-c",
    "start runner",
    "publish readiness",
    "clear readiness",
    "stop runner",
    "stop worker-b",
    "stop api",
  ]);
});

// Why: 75 only opts out during startup. Even a worker that exited while its PID was being saved was ready.
test("exit 75 after readiness fails supervision even if the readiness line comes late", async () => {
  const { result, noted, reported } = await run((log) => [
    lasting("api", log),
    { ...exitsBeforeItsLine("worker", 75), maySitOut: "continue" },
    () => expect.unreachable("planned a runner after the worker died"),
  ]);
  if (result !== "worker ended with exit code 75") expect.unreachable();
  if (!reported.includes("[worker] ready")) expect.unreachable();
  expect(noted).toStrictEqual(["start api", "stop api"]);
});

// Why: the exit code during teardown cannot turn a readiness deadline into an opt-out.
test(
  "a timeout still fails startup when the stopped worker exits 75",
  async () => {
    jest.useFakeTimers();
    const { result, noted } = await run(
      (log) => [
        {
          ...lasting(
            "worker",
            log,
            'process.removeAllListeners("SIGTERM"); process.on("SIGTERM", () => { say("exit 75"); process.exit(75); })',
          ),
          maySitOut: "continue",
          ready: /^never$/,
          withinMs: 300,
        },
        lasting("runner", log),
      ],
      {
        // Not before the worker could write its note, however slow the computer is.
        report: (line) => {
          if (line === "[worker] ready") jest.advanceTimersByTime(300);
        },
      },
    );
    if (result !== "worker was not ready in 0.3 s") expect.unreachable();
    expect(noted).toStrictEqual(["start worker", "exit 75"]);
  },
  LIMIT,
);

test("a project timeout stops its partner and allows the next project to start", async () => {
  const { result, reported, noted } = await run(
    (log) => [
      { ...lasting("worker", log), project: "one" },
      { ...lasting("runner", log), project: "one", ready: /^never$/, withinMs: 300 },
      { ...lasting("next", log), project: "two" },
    ],
    { onProjectFailure: (id) => id === "one" },
  );
  if (result !== "stopped") expect.unreachable();
  if (!reported.some((line) => line.includes("runner was not ready in 0.3 s"))) expect.unreachable();
  if (!(noted.includes("stop worker") && noted.includes("start next"))) expect.unreachable();
});

// Why: a planner that fails still has to clear readiness and stop the programs it relied on.
test("a throwing stage runs the stopping hook and tears down earlier programs", async () => {
  let log: string;
  const { result, noted } = await run(
    (file) => {
      log = file;
      return [
        lasting("api", log),
        () => {
          throw new Error("could not plan runner");
        },
      ];
    },
    { onStopping: () => writeFileSync(log, "clear readiness\n", { flag: "a" }) },
  );
  if (result !== "could not plan runner") expect.unreachable();
  expect(noted).toStrictEqual(["start api", "clear readiness", "stop api"]);
});

// Why: cleanup can fail too, but the owner still needs the reason startup failed.
test("a throwing stopping hook preserves the startup failure", async () => {
  const { result, noted, reported } = await run((log) => [lasting("api", log), step("worker", "process.exit(2)")], {
    onStopping: () => {
      throw new Error("could not clear readiness");
    },
  });
  if (result !== "worker ended with exit code 2") expect.unreachable();
  if (!reported.includes("onStopping failed: could not clear readiness")) expect.unreachable();
  expect(noted).toStrictEqual(["start api", "stop api"]);
});

// Why: clearing readiness can take time, and programs must still be up until it finishes.
test("teardown waits for an asynchronous stopping hook", async () => {
  const events: string[] = [];
  const { result } = await run((log) => [lasting("api", log)], {
    report: (line) => {
      if (line === "Stopping api") events.push(line);
    },
    onStopping: async () => {
      await pause(0);
      events.push("cleared readiness");
    },
  });
  if (result !== "stopped") expect.unreachable();
  expect(events).toStrictEqual(["cleared readiness", "Stopping api"]);
});

// Why: a stop received while recording a PID takes precedence over a startup result waiting to be handled.
// Why: a program that isn't on record yet would be left behind if this process died now. So it may do nothing before.
test("a program runs only once its PID is on record, and never if everything stops before that", async () => {
  const stop = new AbortController();
  const { result, noted } = await run((log) => [lasting("api", log), lasting("worker", log)], {
    signal: stop.signal,
    running: async (all) => {
      if (!all.some(({ name }) => name === "worker")) return;
      await pause(300);
      stop.abort();
    },
    onReady: () => expect.unreachable("published readiness after stopping"),
  });
  if (result !== "stopped") expect.unreachable();
  expect(noted).toStrictEqual(["start api", "stop api"]);
});

// Why: the shell that holds a program may live a while longer. It must not get the word to start it in that time.
for (const more of [{}, { aside: "Start everything again." }])
  test(`a program ${"aside" in more ? "that the others don't need " : ""}is never let go once everything stops`, async () => {
    const stop = new AbortController();
    const { result, noted } = await run((log) => [lasting("api", log), { ...lasting("board", log), ...more }], {
      signal: stop.signal,
      running: (all) => {
        if (all.some(({ name }) => name === "board")) stop.abort();
      },
      // Long enough for the program to start and say so, if it could.
      onStopping: () => pause(500),
    });
    if (result !== "stopped") expect.unreachable();
    expect(noted).toStrictEqual(["start api", "stop api"]);
  });

// Why: the next start only finds what is on record. Whatever isn't must end with the process that started it.
test("a program that isn't on record yet ends when its supervisor is killed", async () => {
  const log = join(home(), "log");
  const code = `
    import { supervise } from ${JSON.stringify(new URL("../supervisor.ts", import.meta.url).href)};
    await supervise({ programs: [${JSON.stringify({ ...lasting("worker", log), ready: undefined })}],
      signal: new AbortController().signal, report: () => {},
      running: ([{ pid }]) => { process.stdout.write(String(pid)); return new Promise((done) => setTimeout(done, 60_000)); } });
  `;
  const child = spawn(process.execPath, ["--input-type=module", "--eval", code], {
    stdio: ["ignore", "pipe", "inherit"],
  });
  onTestFinished(() => child.kill("SIGKILL"));
  const [pid]: unknown[] = await once(child.stdout, "data");
  if (!alive(Number(String(pid)))) expect.unreachable();
  child.kill("SIGKILL");
  await waitForExit(Number(String(pid)));
  if (existsSync(log)) expect.unreachable();
});

// Why: a stop during planning must prevent the programs the stage just returned from starting.
test("stopping inside a stage skips its returned programs", async () => {
  const stop = new AbortController();
  const { result, reported, noted } = await run(
    (log) => [
      lasting("api", log),
      () => {
        stop.abort();
        return [lasting("runner", log)];
      },
    ],
    { signal: stop.signal, onReady: () => expect.unreachable("published readiness after stopping") },
  );
  if (result !== "stopped") expect.unreachable();
  if (reported.includes("Starting runner")) expect.unreachable();
  expect(noted).toStrictEqual(["start api", "stop api"]);
});

// Why: a failed startup must cancel pending retries even when the failed program takes time to stop.
test("an aside does not start again during teardown after a readiness timeout", async () => {
  jest.useFakeTimers();
  const reported: string[] = [];
  const { result } = await run(
    (log) => [
      { ...step("board", "process.exit(1)"), aside: "Start everything again." },
      {
        ...lasting(
          "worker",
          log,
          'process.removeAllListeners("SIGTERM"); process.on("SIGTERM", () => console.log("stopping"))',
        ),
        ready: /^never$/,
        withinMs: 1,
      },
    ],
    {
      againAfterMs: [10],
      stopWithinMs: 100,
      report: (line) => {
        reported.push(line);
        if (line === "[worker] ready") {
          jest.advanceTimersByTime(1);
        }
        if (line === "[worker] stopping") {
          jest.advanceTimersByTime(10);
          setImmediate(() => jest.advanceTimersByTime(100));
        }
      },
    },
  );
  if (result !== "worker was not ready in 0.001 s") expect.unreachable();
  if (!reported.includes("[worker] stopping")) expect.unreachable();
  if (reported.includes("Starting board again")) expect.unreachable();
});

async function bounded<T>(answer: Promise<T>, what: string): Promise<T> {
  const deadline = Promise.withResolvers<never>();
  using _timer = setTimeout(() => deadline.reject(new Error(`Timed out waiting for ${what}`)), 20_000);
  return await Promise.race([answer, deadline.promise]);
}

/**
 * Serves an API and one project without a name, and then lets `act` start and end others. `said` resolves once a line
 * was reported. Everything stops when `act` is done.
 */
async function serving(
  act: (projects: Projects, the: { log: string; said(line: string): Promise<void>; stop(): void }) => Promise<void>,
  more: Partial<Supervision> = {},
) {
  const stop = new AbortController();
  const lines: string[] = [];
  const waiting = new Map<string, () => void>();
  const said = (line: string) =>
    bounded(new Promise<void>((resolve) => (lines.includes(line) ? resolve() : waiting.set(line, resolve))), line);
  let log = "";
  let acted: Promise<void> | undefined;
  const outcome = await run(
    (file) => {
      log = file;
      return [lasting("api", log), lasting("worker", log)];
    },
    {
      ...more,
      signal: stop.signal,
      report: (line) => {
        lines.push(line);
        waiting.get(line)?.();
        more.report?.(line);
      },
      onReady: (_without, _off, projects) => {
        acted = act(projects, { log, said, stop: () => stop.abort() }).finally(() => stop.abort());
        // It is awaited below, once everything has stopped.
        acted.catch(() => {});
      },
    },
  );
  await acted;
  return { ...outcome, reported: lines };
}
const pair = (log: string, id: string) => [lasting(`worker-${id}`, log), lasting(`runner-${id}`, log)];
/** Prints `ready`, which isn't what it is waited for. */
const never = (name: string, log: string): Program => ({ ...lasting(name, log), ready: /^never$/ });
/** Needs a moment to end. */
const slow = (name: string, log: string): Program =>
  lasting(
    name,
    log,
    `process.removeAllListeners("SIGTERM");
     process.on("SIGTERM", () => setTimeout(() => { say("stop ${name}"); process.exit(0); }, 200))`,
  );
const both = (id: string) => ({
  is: "ready",
  lines: [
    { name: `worker-${id}`, line: "ready" },
    { name: `runner-${id}`, line: "ready" },
  ],
});

// A missing report must fail the action so its cleanup can stop the programs.
test("a missing report ends the wait and stops supervision", async () => {
  jest.useFakeTimers();
  await expect(
    serving(async (_projects, { said }) => {
      const missing = said("never reported");
      jest.advanceTimersByTime(30_000);
      await Promise.race([missing, pause(0)]);
    }),
  ).rejects.toThrow(/Timed out/);
});

// Recovery needs both programs even while the runner is handling its stop signal.
test("a new PID record includes the project still stopping", async () => {
  let names: string[] = [];
  await serving(
    async (projects, { log }) => {
      await projects.start("b", [lasting("worker-b", log), slow("runner-b", log)]);
      const ending = projects.end("b");
      await projects.start("c", [lasting("worker-c", log)]);
      await ending;
      expect(names).toStrictEqual(["api", "worker", "worker-b", "runner-b", "worker-c"]);
    },
    {
      running: (all) => {
        names = all.map(({ name }) => name);
      },
    },
  );
});

test("a worker that ended before its readiness line came cannot make the factory ready", async () => {
  const worker = exitsBeforeItsLine("worker-b", 4);
  const { result } = await run(() => [worker]);
  if (result !== "worker-b ended with exit code 4") expect.unreachable();
});

test("a worker that ended before its readiness line came cannot start its runner or make its project ready", async () => {
  const worker = exitsBeforeItsLine("worker-b", 4);
  const { result, reported } = await serving(
    async (projects, { log }) => {
      const answer = await projects.start("b", [worker, lasting("runner-b", log)]);
      expect(answer).toStrictEqual({ is: "failed", reason: "worker-b ended with exit code 4" });
    },
    {
      onProjectFailure: () => expect.unreachable("the project never served"),
    },
  );
  if (result !== "stopped") expect.unreachable();
  if (reported.includes("Starting runner-b")) expect.unreachable();
});

test("ending a starting project from its own running callback is refused", async () => {
  let projects: Projects;
  const { result } = await serving(
    async (current, { log }) => {
      projects = current;
      expect<unknown>(await current.start("b", pair(log, "b"))).toStrictEqual(both("b"));
      expect(await current.end("b")).toBe(true);
    },
    {
      running: async (all) => {
        if (all.at(-1)?.name !== "worker-b") return;
        await Promise.resolve();
        await expect(bounded(projects.end("b"), "end during recording")).rejects.toThrow(/running callback/);
      },
    },
  );
  if (result !== "stopped") expect.unreachable();
});

test("ending a project from a starting report prevents the spawn", async () => {
  let projects: Projects;
  let ending: Promise<boolean> | undefined;
  let spawned = false;
  await serving(
    async (current, { log }) => {
      projects = current;
      if ((await current.start("b", pair(log, "b"))).is !== "failed") expect.unreachable();
      expect(await ending).toBe(true);
      if (spawned !== false) expect.unreachable();
      expect(await current.start("b", [])).toStrictEqual({ is: "ready", lines: [] });
    },
    {
      report: (line) => {
        if (line === "Starting runner-b") ending = projects.end("b");
      },
      running: (all) => {
        spawned ||= all.some(({ name }) => name === "runner-b");
      },
    },
  );
});

test("an empty project name is rejected before it can affect other programs", async () => {
  await serving(async (projects, { log }) => {
    await expect(projects.start("", pair(log, "b"))).rejects.toThrow(/project name/i);
    await expect(projects.end("")).rejects.toThrow(/project name/i);
  });
});

// Even without programs, ending an accepted start must agree with the start's answer.
test("ending at the readiness decision cannot cancel a start that returns ready", async () => {
  await serving(async (projects) => {
    const started = projects.start("b", []);
    await Promise.resolve();
    const ended = await projects.end("b");
    expect((await started).is).toBe(ended ? "failed" : "ready");
  });
});

test("ending a ready project during shutdown waits for its programs", async () => {
  await serving(async (projects, { log, stop }) => {
    const onExit = mock();
    await projects.start("b", [{ ...lasting("worker-b", log), onExit }]);
    stop();
    expect(await projects.end("b")).toBe(false);
    expect(onExit.mock.calls.length).toBe(1);
  });
});

test("the stopping hook can wait for a ready project to end", async () => {
  let projects: Projects;
  const onExit = mock();
  const { result } = await serving(
    async (current, { log }) => {
      projects = current;
      await current.start("b", [{ ...lasting("worker-b", log), onExit }]);
    },
    {
      onStopping: async () => {
        expect(await bounded(projects.end("b"), "end during shutdown")).toBe(false);
        expect(onExit.mock.calls.length).toBe(1);
      },
    },
  );
  if (result !== "stopped") expect.unreachable();
});

test("a restart waits for the partner being stopped by the project failure callback", async () => {
  let projects: Projects;
  let worker = 0;
  const onExit = mock();
  const { result } = await serving(
    async (current, { log, said }) => {
      projects = current;
      const runner = { ...slow("runner-b", log), onExit };
      expect<unknown>(await current.start("b", [lasting("worker-b", log), runner])).toStrictEqual(both("b"));
      if (!(worker > 0)) expect.unreachable();
      process.kill(worker, "SIGKILL");
      await said("Stopping project b");
      if ((await current.start("b", [lasting("replacement", log)])).is !== "ready") expect.unreachable();
    },
    {
      running: (all) => {
        worker = all.find(({ name }) => name === "worker-b")?.pid ?? worker;
      },
      report: (line) => {
        if (line === "Starting replacement") expect(onExit.mock.calls.length).toBe(1);
      },
      onProjectFailure: (id) => {
        void projects.end(id);
        return true;
      },
    },
  );
  if (result !== "stopped") expect.unreachable();
});

// Why: with one project at the start its programs have no project. One added later must still fail alone, and a repair
// may not need a restart of the others. Its new worker must not meet the old runner.
test("a project added while the factory runs fails alone and starts again once its old programs are gone", async () => {
  const failed = Promise.withResolvers<string>();
  const { result, noted, reported } = await serving(
    async (projects, { log }) => {
      const dies = join(home(), "die");
      const worker = lasting(
        "worker-b",
        log,
        `setInterval(() => { if (require("node:fs").existsSync(${JSON.stringify(dies)})) process.exit(4); }, 5)`,
      );
      expect<unknown>(await projects.start("b", [worker, slow("runner-b", log)])).toStrictEqual(both("b"));
      writeFileSync(dies, "");
      expect(await bounded(failed.promise, "project failure")).toBe("b");
      expect<unknown>(await projects.start("b", pair(log, "b"))).toStrictEqual(both("b"));
    },
    {
      onProjectFailure: (id) => {
        failed.resolve(id);
        return true;
      },
    },
  );
  if (result !== "stopped") expect.unreachable();
  if (!reported.includes("worker-b ended with exit code 4. Project b stopped.")) expect.unreachable();
  expect(noted).toStrictEqual([
    ...["start api", "start worker", "start worker-b", "start runner-b"],
    ...["stop runner-b", "start worker-b", "start runner-b"],
    ...["stop runner-b", "stop worker-b", "stop worker", "stop api"],
  ]);
});

// Why: whatever goes wrong with a new project, those that work must not notice it, and the caller has to hear why.
test(
  "a project that can't start is taken back with the reason, and the others go on",
  async () => {
    jest.useFakeTimers();
    let unwritable = false;
    const { result, noted } = await serving(
      async (projects, { log }) => {
        const start = async (last: Program) => projects.start("b", [lasting("worker-b", log), last]);
        const optsOut: Program = { ...lasting("runner-b", log, "process.exit(75)"), maySitOut: "continue" };
        expect(await start(optsOut)).toStrictEqual({ is: "failed", reason: "runner-b ended with exit code 75" });
        expect(await start({ ...slow("slow runner", log), ready: /^never$/, withinMs: 300 })).toStrictEqual({
          is: "failed",
          reason: "slow runner was not ready in 0.3 s",
        });
        unwritable = true;
        expect(await start(lasting("runner-b", log))).toStrictEqual({ is: "failed", reason: "could not save the ID" });
        unwritable = false;
        await expect(start({ ...step("runner-b", ""), aside: "Start it again." })).rejects.toThrow(/can't be an aside/);
        writeFileSync(log, "all failed\n", { flag: "a" });
        expect<unknown>(await projects.start("b", pair(log, "b"))).toStrictEqual(both("b"));
      },
      {
        onProjectFailure: () => expect.unreachable("asked about a project that never served"),
        // Not before the runner could write its note, however slow the computer is.
        report: (line) => {
          if (line === "[slow runner] ready") jest.advanceTimersByTime(300);
        },
        running: (all) => {
          if (unwritable && all.some(({ name }) => name === "runner-b")) throw new Error("could not save the ID");
        },
      },
    );
    if (result !== "stopped") expect.unreachable();
    const before = noted.slice(0, noted.indexOf("all failed"));
    // Even on a timeout the worker stays until the runner has finished stopping.
    const slowStart = before.indexOf("start slow runner");
    expect(before.slice(slowStart + 1, slowStart + 3)).toStrictEqual(["stop slow runner", "stop worker-b"]);
    if (before.filter((line) => line === "start worker-b").length !== 3) expect.unreachable();
    if (before.filter((line) => line === "stop worker-b").length !== 3) expect.unreachable();
    if (!(!before.includes("stop worker") && !before.includes("stop api"))) expect.unreachable();
  },
  LIMIT,
);

// Why: setup has to end before the project's file is saved, so it runs alone and leaves the project free to start.
test("one project ends and starts again beside another, also after a start of steps only", async () => {
  let restart: () => void;
  const { result, noted } = await serving(
    async (projects, { log }) => {
      expect(await projects.start("b", [step("setup", "")])).toStrictEqual({ is: "ready", lines: [] });
      expect(await projects.end("b")).toBe(false);
      await projects.start("b", pair(log, "b"));
      await projects.start("c", [lasting("worker-c", log)]);
      // A restart requested immediately must not let end return before the old programs are gone.
      let next: ReturnType<Projects["start"]> | undefined;
      restart = () => {
        next = projects.start("b", pair(log, "b"));
      };
      expect(await projects.end("b")).toBe(true);
      writeFileSync(log, "b is gone\n", { flag: "a" });
      expect<unknown>(await next).toStrictEqual(both("b"));
    },
    {
      report: (line) => {
        if (line === "Stopping project b") restart();
      },
      onProjectFailure: () => expect.unreachable("a project that was ended has not failed"),
    },
  );
  if (result !== "stopped") expect.unreachable();
  expect(noted).toStrictEqual([
    ...["start api", "start worker", "start worker-b", "start runner-b", "start worker-c"],
    ...["stop runner-b", "stop worker-b", "b is gone", "start worker-b", "start runner-b"],
    ...["stop runner-b", "stop worker-b", "stop worker-c", "stop worker", "stop api"],
  ]);
});

// Why: Ctrl-C can come at any moment. A program still starting is on nobody's list of ready programs.
test("a stop while a project starts ends its programs first, in the opposite order", async () => {
  const { result, noted } = await serving(async (projects, { log, said, stop }) => {
    // It takes its time to end, and those it relies on have to wait for it.
    const runner: Program = { ...slow("runner-b", log), ready: /^never$/ };
    const onExit = mock();
    const worker = { ...lasting("worker-b", log), onExit };
    const started = projects.start("b", [worker, runner, lasting("late-b", log)]);
    await said("[runner-b] ready");
    stop();
    const ended = projects.end("b").then((answer) => [answer, onExit.mock.calls.length]);
    expect(await started).toStrictEqual({ is: "stopped" });
    expect(onExit.mock.calls.length).toBe(1);
    expect(await ended).toStrictEqual([false, 1]);
    expect(await projects.start("c", pair(log, "c"))).toStrictEqual({ is: "stopped" });
  });
  if (result !== "stopped") expect.unreachable();
  expect(noted).toStrictEqual([
    ...["start api", "start worker", "start worker-b", "start runner-b"],
    ...["stop runner-b", "stop worker-b", "stop worker", "stop api"],
  ]);
});

// Why: a start under way must not hide that a program everything needs is gone.
test("a required program that ends while a project starts still ends everything", async () => {
  let api = 0;
  const { result, noted } = await serving(
    async (projects, { log, said }) => {
      const started = projects.start("b", [never("runner-b", log)]);
      await said("[runner-b] ready");
      process.kill(api, "SIGKILL");
      expect(await started).toStrictEqual({ is: "stopped" });
    },
    {
      running: (all) => {
        api = all.find(({ name }) => name === "api")?.pid ?? api;
      },
    },
  );
  if (result !== "api was stopped by SIGKILL") expect.unreachable();
  expect(noted).toStrictEqual(["start api", "start worker", "start runner-b", "stop runner-b", "stop worker"]);
});

// Why: a second start would run a project's worker twice. An owner who ends a project must not wait for its start.
test("only one project starts at a time, and it can be ended meanwhile", async () => {
  const { result, reported } = await serving(async (projects, { log, said }) => {
    const started = projects.start("b", [lasting("worker-b", log), never("runner-b", log)]);
    expect(await projects.start("c", pair(log, "c"))).toStrictEqual({ is: "refused", because: "busy" });
    expect(await projects.start("b", pair(log, "b"))).toStrictEqual({ is: "refused", because: "running" });
    await said("[runner-b] ready");
    expect(await projects.end("b")).toBe(true);
    expect(await started).toStrictEqual({ is: "failed", reason: "The project was ended." });
    expect<unknown>(await projects.start("c", pair(log, "c"))).toStrictEqual(both("c"));
    expect(await projects.start("c", pair(log, "c"))).toStrictEqual({ is: "refused", because: "running" });
  });
  if (result !== "stopped") expect.unreachable();
  if (reported.filter((line) => line === "Starting worker-c").length !== 1) expect.unreachable();
});

// Why: a program that is gone while its child holds the output open would count as running for as long as that child lives.
test("a program that ends is noticed although something it started keeps its output open", async () => {
  const pidFile = join(home(), "pids");
  // One child in the program's group, and one that left it, which nobody but its parent could find again.
  const leaves = `const { spawn } = require("node:child_process");
    const pids = [false, true].map((detached) => {
      const child = spawn("sleep", ["60"], { stdio: "inherit", detached });
      child.unref();
      return child.pid;
    });
    require("node:fs").writeFileSync(${JSON.stringify(pidFile)}, pids.join(" "));
    process.exit(3);`;
  const { result } = await run(() => [step("migration", leaves)]);
  const [inGroup, outside] = readFileSync(pidFile, "utf8").split(" ").map(Number);
  if (!(inGroup && outside)) expect.unreachable();
  onTestFinished(() => process.kill(outside, "SIGKILL"));
  expect(result).toMatch(/^migration ended with exit code 3/);
  expect(alive(inGroup)).toBe(false);
}, 20_000);

// Why: a factory of which one part is gone looks alive and does nothing, so it must stop and say which part it was.
test(
  "a program that fails or ends by itself stops the others and is named",
  async () => {
    const broken = await run((log) => [lasting("api", log), step("migration", "process.exit(3)")]);
    if (broken.result !== "migration ended with exit code 3") expect.unreachable();
    expect(broken.noted).toStrictEqual(["start api", "stop api"]);

    const started = join(home(), "started");
    const lost = await run((log) => [lasting("api", log), lasting("worker", log, failsOnce(started))], {
      onReady: () => writeFileSync(started, ""),
    });
    if (lost.result !== "worker ended with exit code 4: lost") expect.unreachable();
    expect(lost.noted).toStrictEqual(["start api", "start worker", "stop api"]);

    const absent = await run(() => [{ ...step("proxy", ""), command: [join(tmpdir(), "no-such-program")] }]);
    expect(absent.result).toMatch(/^proxy could not start: /);
    const slow = await run((log) => [{ ...lasting("api", log), ready: /^never$/, withinMs: 300 }]);
    if (slow.result !== "api was not ready in 0.3 s") expect.unreachable();
  },
  LIMIT,
);

// Why: a page that only shows things may never end a ticket. The owner has to hear that it is gone, once and with the
// way to get it back, and a stop still has to find all that runs.
test(
  "a program that the others don't need can fail or end, and the others go on",
  async () => {
    const back = "Start all of it again.";
    const aside = (log: string, more: string): Program => ({ ...lasting("board", log, more), aside: back });
    // It waits until all have started, however slow the computer is.
    const started = join(home(), "started");
    const dies = failsOnce(started);
    /** Stops everything as soon as this was reported. */
    const until = (last: RegExp) => {
      const stop = new AbortController();
      const reported: string[] = [];
      const offs: (readonly string[])[] = [];
      const report = (line: string) => {
        reported.push(line);
        if (last.test(line)) stop.abort();
      };
      const onReady = (_: string | undefined, off: readonly string[]) => {
        offs.push(off);
        writeFileSync(started, "");
      };
      return { more: { signal: stop.signal, report, onReady, againAfterMs: [10, 10] }, reported, offs };
    };

    // It ends while the others run, each time that it is started.
    const gone = until(/stays off/);
    const lost = await run((log) => [lasting("api", log), aside(log, dies), lasting("worker", log)], gone.more);
    if (lost.result !== "stopped") expect.unreachable();
    if (lost.noted.filter((line) => line === "start board").length !== 3) expect.unreachable();
    expect(lost.noted.slice(-2)).toStrictEqual(["stop worker", "stop api"]);
    const why = "board ended with exit code 4: lost.";
    expect(gone.reported.filter((line) => line.startsWith("board "))).toStrictEqual([
      ...Array(2).fill(`${why} Everything else goes on. It is started again in 0.01 s`),
      `${why} It stays off, and everything else goes on. ${back}`,
    ]);
    expect(gone.offs).toStrictEqual([[]]);

    // Killed from outside, it says no reason. What it said when it was ready is none.
    const killed = until(/^board was stopped/);
    await run((log) => [aside(log, 'setTimeout(() => process.kill(process.pid, "SIGKILL"), 50)')], killed.more);
    const last = "board was stopped by SIGKILL. Everything else goes on. It is started again in 0.01 s";
    expect(killed.reported.at(-1)).toBe(last);

    // It never gets ready, or there is no such program. The next one starts nevertheless.
    const broken = [
      [{ ready: /^never$/, withinMs: 300 }, "was not ready in 0.3 s"],
      [{ command: [join(tmpdir(), "no-such-program")] as const }, "could not start: "],
    ] as const;
    for (const [change, reason] of broken) {
      const never = until(/^\[worker\] ready$/);
      const { result, noted } = await run(
        (log) => [{ ...aside(log, ""), ...change }, lasting("worker", log)],
        // No second start, which could fall into the stop and be noted after it.
        { ...never.more, againAfterMs: [60_000] },
      );
      if (result !== "stopped") expect.unreachable();
      if (!(noted.includes("start worker") && noted.at(-1) === "stop worker")) expect.unreachable();
      if (!never.reported.some((line) => line.startsWith(`board ${reason}`))) expect.unreachable(reason);
    }

    // It runs again after a first failure, and is then stopped with the others.
    const again = until(/^\[board\] ready$/);
    const mark = join(home(), "mark");
    const once = `const fs = require("node:fs");
    if (!fs.existsSync(${JSON.stringify(mark)})) { fs.writeFileSync(${JSON.stringify(mark)}, ""); process.exit(4); }`;
    const second = await run((log) => [lasting("api", log), aside(log, once)], again.more);
    if (second.result !== "stopped") expect.unreachable();
    expect(second.noted.toSorted()).toStrictEqual([
      "start api",
      "start board",
      "start board",
      "stop api",
      "stop board",
    ]);
    expect(again.offs).toStrictEqual([["board"]]);

    // Another program that ends still ends everything, also while this one waits for its next start.
    const other = until(/^nothing$/);
    const ended = await run((log) => [aside(log, "process.exit(4)"), lasting("api", log, dies)], {
      ...other.more,
      againAfterMs: [60_000],
    });
    if (ended.result !== "api ended with exit code 4: lost") expect.unreachable();
  },
  LIMIT,
);

// Why: Node prints an error as its message, then the stack and an object. The owner once read only "exit code 1: }".
test("a program that ends with a printed error is reported with its message", async () => {
  const failure = 'Object.assign(new Error("address in use"), { code: "EADDRINUSE", at: { port: 1 } })';
  for (const code of [`console.error(${failure}); process.exit(1)`, `throw ${failure}`]) {
    const { result } = await run(() => [step("API", code)]);
    if (result !== "API ended with exit code 1: Error: address in use") expect.unreachable();
  }
});

// Why: a warning after the error, or an empty or indented first line, took the place of the reason.
test("a warning, an empty line or an indentation doesn't hide why a program ended", async () => {
  const warned = 'console.error("no database"); process.emitWarning("old"); setImmediate(() => process.exit(1))';
  const cases = [
    [warned, "no database"],
    ['console.error("   \\n  no database\\n"); process.exit(1)', "no database"],
    ['console.error("  at start\\nno database\\n  at end"); process.exit(1)', "no database"],
  ] as const;
  for (const [code, reason] of cases) {
    const { result } = await run(() => [step("API", code)]);
    expect(result).toBe(`API ended with exit code 1: ${reason}`);
  }
});

// Why: after a crash in the middle of a start, only this record says what was left running.
test("a program is recorded before it is ready", async () => {
  const recorded: { name: string; pid: number }[] = [];
  const { result, pids } = await run((log) => [{ ...lasting("api", log), ready: /^never$/, withinMs: 300 }], {
    running: (all) => {
      recorded.push(...all);
    },
  });
  if (result !== "api was not ready in 0.3 s") expect.unreachable();
  expect(recorded.map(({ name }) => name)).toStrictEqual(["api"]);
  expect(pids).toStrictEqual(recorded.map(({ pid }) => pid));
});

// Why: without its record nobody finds a started program again, so it may not outlive the start that failed to write it.
test("a program whose ID can't be recorded is stopped with the others", async () => {
  const pids: number[] = [];
  const { result, noted } = await run((log) => [lasting("api", log), lasting("worker", log)], {
    running: (all) => {
      pids.push(...all.map(({ pid }) => pid));
      if (all.length > 1) throw new Error("the disk is full");
    },
  });
  if (result !== "the disk is full") expect.unreachable();
  if (!noted.includes("stop api")) expect.unreachable();
  if (pids.length !== 3) expect.unreachable();
  expect(pids.filter(alive)).toStrictEqual([]);
});

// Why: a program that ignores the request to stop would otherwise stay for ever with its port and its connections.
test("a program that does not stop is killed, with what it started", async () => {
  const { result, reported } = await run(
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
  if (result !== "stopped") expect.unreachable();
  if (!reported.includes("runner did not stop in 0.2 s and is killed")) expect.unreachable();
  const child = Number(/child (\d+)/.exec(reported.join("\n"))?.[1]);
  if (!(child > 0)) expect.unreachable();
  // The killed child is gone once its new parent has collected it.
  await waitForExit(child);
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
    ...BOARD,
  };
  const stack = readStack(config);
  const programs = plan(places("/home/x/.factory"), stack, machine, caller, {
    stackRuns: false,
    token: "the-login",
    boardToken: "board-login",
  });
  expect(programs.map(({ name }) => name)).toStrictEqual([
    "local stack",
    "database migration",
    "project setup",
    "API",
    "board",
    "proxy",
    "worker",
    "runner",
  ]);
  const { ready, command } = programs.find(({ name }) => name === "proxy") ?? {};
  if (!(ready && command)) expect.unreachable();
  // On Linux the sandbox's user may write in the runs' workspaces. A proxy that was broken into must not.
  const profile = JSON.parse(
    readFileSync(new URL("../../../images/sandbox-base/profile.json", import.meta.url), "utf8"),
  );
  const user = command[command.indexOf("--user") + 1] ?? "";
  expect(user).toMatch(/^[1-9]\d*:[1-9]\d*$/);
  expect(user).not.toBe(profile.user);
  if (ready.test('{"settings":"refused","runs":0,"closed":0}')) expect.unreachable();
  if (ready.test('{"settings":"applied","runs":0,"closed":0}')) expect.unreachable();
  if (!ready.test('{"settings":"applied","runs":0,"closed":0,"ready":true}')) expect.unreachable();
  // Only the board may be gone while the others go on.
  expect(programs.flatMap(({ name, aside }) => (aside === undefined ? [] : [name]))).toStrictEqual(["board"]);
  // Without these two the API still shows and cancels open tickets. Without anything else nothing works.
  expect(programs.flatMap(({ name, maySitOut }) => (maySitOut ? [name] : []))).toStrictEqual(["worker", "runner"]);
  // The stack itself is started as by hand, with the caller's variables. No other program gets one of them.
  for (const { name, env, command } of programs.slice(1)) {
    const values = JSON.stringify([env, command]);
    if (values.includes("canary")) expect.unreachable(name);
    for (const password of Object.values(stack.passwords)) if (values.includes(password)) expect.unreachable(name);
    for (const [, address] of values.matchAll(/\b(\d+\.\d+\.\d+\.\d+)\b/g)) expect(address, name).toBe("127.0.0.1");
  }
  if (programs.some(({ command }) => command.includes("--publish") || command.includes("-p"))) expect.unreachable();
  const runner = programs.at(-1)?.env ?? {};
  expect(Object.keys(runner).filter((name) => secretNames.test(name))).toStrictEqual([]);
  if (runner.FACTORY_PROJECTS !== PROJECT) expect.unreachable();

  const services: Record<string, { ports?: { published: string }[] }> = JSON.parse(config).services;
  const used = Object.values(services).flatMap(({ ports = [] }) => ports.map(({ published }) => published));
  const api = programs.find(({ name }) => name === "API")?.env ?? {};
  if (api.FACTORY_PROJECTS !== PROJECT) expect.unreachable();
  const board = programs.find(({ name }) => name === "board")?.env ?? {};
  const ports = [api.FACTORY_API_PORT, api.FACTORY_MCP_PORT, api.FACTORY_RUNNER_PORT, board.FACTORY_BOARD_PORT];
  expect(new Set([...used, ...ports]).size).toBe(new Set(used).size + 4);
  expect(board.FACTORY_API_URL).toBe(`http://127.0.0.1:${api.FACTORY_API_PORT}`);
  expect(runner.FACTORY_MCP_URL).toBe(`http://127.0.0.1:${api.FACTORY_MCP_PORT}/mcp/v1`);
  expect(runner.FACTORY_RUNNER_URL).toBe(`http://127.0.0.1:${api.FACTORY_RUNNER_PORT}`);
});

// Only the stack chooses the port. An ambient exporter URL must not redirect traces.
test("runner traces are opt-in and go to the published loopback HTTP port", () => {
  const bin = home();
  writeFileSync(join(bin, "claude"), "");
  const services = JSON.parse(config).services;
  services.jaeger.ports = [
    { target: 4317, published: "14317" },
    { target: 4318, published: "14318" },
  ];
  const stack = readStack(JSON.stringify({ services }));
  const runner = (enabled: string) => {
    const env = { PATH: bin, FACTORY_TELEMETRY: enabled, FACTORY_OTLP_TRACES_URL: "http://example.org/v1/traces" };
    const programs = plan(places("/home/x/.factory"), stack, machine, env, {
      stackRuns: true,
      token: "",
      boardToken: "",
    });
    const settings = programs.find(({ name }) => name === "runner")?.env;
    if (!settings) expect.unreachable();
    parseRunnerConfig(settings);
    return settings;
  };
  if (parseHostSettings(runner("")).traces !== undefined) expect.unreachable();
  const enabled = runner("true");
  expect(parseHostSettings(enabled).traces).toStrictEqual({
    build: machine.build,
    url: "http://127.0.0.1:14318/v1/traces",
  });
  for (const url of [
    "http://example.org:4318/v1/traces",
    "http://127.0.0.1:4318/other",
    "http://127.0.0.1:65536/v1/traces",
  ])
    if (parseHostSettings({ ...enabled, FACTORY_OTLP_TRACES_URL: url }).traces !== undefined) expect.unreachable();
});

// Why: two factories on one machine with the same names would remove each other's containers.
test("another first port moves every address and gives the machine and the proxy names of their own", () => {
  const made = (env: Record<string, string>) =>
    plan(
      places("/home/x/.factory"),
      readStack(config),
      machine,
      { ...BOARD, ...env },
      {
        stackRuns: false,
        token: "",
        boardToken: "board-login",
      },
    );
  const values = (env: Record<string, string>) => {
    const programs = made(env);
    const of = (name: string) => programs.find((program) => program.name === name);
    const [api, runner] = [of("API")?.env ?? {}, of("runner")?.env ?? {}];
    return [
      api.FACTORY_API_PORT,
      api.FACTORY_MCP_PORT,
      api.FACTORY_RUNNER_PORT,
      of("board")?.env.FACTORY_BOARD_PORT,
      runner.FACTORY_MCP_URL,
      runner.FACTORY_RUNNER_URL,
      runner.FACTORY_HOST_ID,
      of("proxy")?.command.find((word) => word.startsWith("factory-proxy")),
    ];
  };
  const [usual, moved] = [values({}), values({ FACTORY_PORT: "18090" })];
  expect(moved.slice(0, 3)).toStrictEqual(["18090", "18091", "18092"]);
  if (!usual.every((value, index) => value !== undefined && value !== moved[index])) expect.unreachable();
  for (const FACTORY_PORT of ["", "80", "65533", "8090x"]) expect(() => made({ FACTORY_PORT })).toThrow(/FACTORY_PORT/);
});

// Older starts used the default channel for the board. A person can now use its old name on a different channel.
test("startup revokes only the old board login and reports it once", async () => {
  for (const legacy of [true, false]) {
    const at = places(home());
    mkdirSync(at.logins, { mode: 0o700 });
    const login = (...args: string[]) =>
      execFileSync(process.execPath, ["apps/api/src/main.ts", "login", ...args], {
        cwd: repository,
        env: { FACTORY_LOGIN_ROOT: at.logins },
        encoding: "utf8",
      });
    login("create", "factory-up");
    login("create", "web", ...(legacy ? [] : ["--channel", "web"]));
    login("create", "desk");
    const list = () => JSON.parse(login("list")) as { device: string; channel: string; revoked: boolean }[];
    const [, web, desk] = list();
    expect(web?.channel).toBe(legacy ? "api" : "web");
    const lines: string[] = [];
    const start = () => startLogins(at, BOARD, (line) => lines.push(line));
    await start();
    const [, previous, other, board] = list();
    expect<unknown>(previous).toStrictEqual({ ...web, revoked: legacy });
    expect(other).toStrictEqual(desk);
    expect([board?.device, board?.channel, board?.revoked]).toStrictEqual(["factory-board", "web", false]);
    expect(lines).toStrictEqual(legacy ? ["Revoked the old board login web on channel api."] : []);
    lines.length = 0;
    await start();
    expect(lines).toStrictEqual([]);
  }
});

// Why: the login decides what is set up in the owner's name, and a worker, a setup and a runner that name the machine,
// the build or the image differently leave every run waiting.
test("only the setup gets the owner's login, and the programs agree on what the setup records", () => {
  const programs = plan(
    places("/home/x/.factory"),
    readStack(config),
    machine,
    { FACTORY_CODEX_PROGRAM: "/bin/codex", ...BOARD },
    { stackRuns: false, token: "secret-login", boardToken: "board-login" },
  );
  const holders = programs.filter(({ env, command }) => JSON.stringify([env, command]).includes("secret-login"));
  expect(holders.map(({ name }) => name)).toStrictEqual(["project setup"]);
  // The board has another one, so that the owner can end it alone.
  const withBoard = programs.filter(({ env, command }) => JSON.stringify([env, command]).includes("board-login"));
  expect(withBoard.map(({ name }) => name)).toStrictEqual(["board"]);
  const env = (name: string) => programs.find((program) => program.name === name)?.env ?? {};
  for (const name of ["FACTORY_HOST_ID", "FACTORY_SANDBOX_IMAGE", "FACTORY_DATA_ROOT"])
    expect(new Set(["project setup", "worker", "runner"].map((program) => env(program)[name])).size, name).toBe(1);
  // Without it the worker does not start: it checks a change again that it joined with a branch that moved.
  expect(env("worker").FACTORY_SCANNER).toBe(env("runner").FACTORY_SCANNER);
  expect(env("worker").FACTORY_ACCOUNT_FILE).toBe(env("runner").FACTORY_ACCOUNT_FILE);
  // The runner stores there what the API shows before an approval.
  expect(env("API").FACTORY_DATA_ROOT).toBe(env("runner").FACTORY_DATA_ROOT);
  // An own folder in another place would leave out the user's instructions without a word.
  if (env("worker").FACTORY_OWN_ROOT !== "/home/x/.factory/own") expect.unreachable();
  expect(env("API").FACTORY_OWN_ROOT).toBe(env("worker").FACTORY_OWN_ROOT);
  // The runner reads the files of the own skills there, and starts with no setting that it doesn't know.
  parseRunnerConfig(env("runner"));
  if (parseHostSettings(env("runner")).ownRoot !== "/home/x/.factory/own") expect.unreachable();
  if (env("worker").FACTORY_WORKFLOW_BUILD !== "build-1") expect.unreachable();
  if (env("project setup").FACTORY_WORKFLOW_BUILD !== "build-1") expect.unreachable();
  if (env("project setup").FACTORY_CODEX_PROGRAM !== "/bin/codex") expect.unreachable();
  if (env("runner").FACTORY_CODEX_PROGRAM !== undefined) expect.unreachable();
  expect(JSON.parse(env("runner").FACTORY_PROFILES ?? "")).toStrictEqual(machine.project.profiles);
});

test("the launcher checks projects with own trackers and gives the API only the own login subtree", async () => {
  const user = home();
  if (factory("secrets", user).status !== 0) expect.unreachable();
  const at = places(join(user, ".factory"));
  const root = join(at.home, "own");
  const name = "connector-jira";
  await addOwn(root, {
    kind: "connector",
    name,
    why: "Install tracker",
    files: [
      { path: "connector.yaml", bytes: "kind: work-source\n" },
      { path: "index.ts", bytes: 'export const connector = { id: "connector-jira", title: "Jira", open() {} };' },
    ],
  });
  const file = join(at.home, "project.yaml");
  const example = readFileSync(join(repository, "deploy/local/project.example.yaml"), "utf8")
    .replace("<uuid>", PROJECT)
    .replaceAll(/<[^>]+>/g, "value")
    .replace("connector-linear", name);
  writeFileSync(file, example, { mode: 0o600 });
  // Without Docker the start ends at its checks, also on a machine that has it.
  const tools = join(user, "tools");
  mkdirSync(tools);
  writeFileSync(join(tools, "docker"), "#!/bin/sh\nexit 1\n", { mode: 0o755 });
  const up = () => factory("up", user, `${tools}:/bin:/usr/bin`, { FACTORY_OWN_ROOT: "/unrelated" }).stderr;
  expect(up()).toMatch(/factory\.ts own accept connector-jira/);
  const found = await findOwnConnector(root, name);
  if (!found) expect.unreachable();
  if (!(await acceptOwn(root, name, found.digest))) expect.unreachable();
  const stderr = up();
  expect(stderr, stderr).not.toMatch(/project\.yaml can't be used|has no ticket tracker/);
  expect(stderr).toMatch(/can't start yet/);

  const stack = readStack(config);
  prepare(at, stack);
  mkdirSync(join(at.secrets, "own", name), { recursive: true, mode: 0o700 });
  writeFileSync(join(at.secrets, "own", name, "token"), "own-login", { mode: 0o600 });
  writeFileSync(join(at.secrets, "unrelated"), "other-login", { mode: 0o600 });
  const programs = plan(at, stack, machine, {}, { stackRuns: true, token: "", boardToken: "board-login" });
  const setup = programs.find((program) => program.name === "project setup")?.env;
  const api = programs.find((program) => program.name === "API")?.env;
  if (setup?.FACTORY_OWN_ROOT !== root) expect.unreachable();
  if (api?.FACTORY_OWN_ROOT !== root) expect.unreachable();
  expect(api?.FACTORY_OWN_SECRETS_ROOT).toBe(join(at.secrets, "own"));
  expect<unknown>(readdirSync(api.FACTORY_OWN_SECRETS_ROOT, { recursive: true }).sort()).toStrictEqual([
    name,
    `${name}/token`,
  ]);
  expect(api.FACTORY_SECRETS_ROOT).toBe(join(at.home, "api-secrets"));
  expect<unknown>(readdirSync(api.FACTORY_SECRETS_ROOT, { recursive: true }).sort()).toStrictEqual([
    "postgres",
    "postgres/factory_app",
    "runner",
    "runner/key",
  ]);
});

// Why: the first upgrade creates an open policy. Even a brief API start before closing it would admit work.
test("an update closes the project before the API listens and reopens only after the runner", async () => {
  const programs = plan(
    places(home()),
    readStack(config),
    machine,
    {},
    {
      stackRuns: true,
      token: "owner",
      boardToken: "board",
      afterUpdate: true,
    },
  );
  const gates = ["close admission", "API", "reopen admission"];
  for (const name of gates)
    if (programs.find((p) => p.name === name)?.env.FACTORY_PROJECTS !== PROJECT) expect.unreachable();
  const { noted } = await run((log) =>
    programs.map(({ name, ready, maySitOut }) => {
      if (name === "worker") return { ...lasting(name, log, "process.exit(75)"), maySitOut: !!maySitOut };
      if (ready) return lasting(name, log);
      return step(name, `require("node:fs").appendFileSync(${JSON.stringify(log)}, "${name}\\n")`);
    }),
  );
  if (!(noted.indexOf("close admission") >= 0 && noted.indexOf("close admission") < noted.indexOf("start API")))
    expect.unreachable();
  if (!(noted.includes("start worker") && !noted.includes("reopen admission"))) expect.unreachable();
  if (programs.at(-2)?.name !== "runner") expect.unreachable();
  if (programs.at(-1)?.name !== "reopen admission") expect.unreachable();
  // Discovery, reopen and its read, then rollback and its read, with room for process startup.
  if (!((programs.at(-1)?.withinMs ?? 60_000) > 5 * 15_000)) expect.unreachable();
});

// Why: a command can take effect even when the reply is lost. A read of just the first project misses the second.
test("an update drains every project, waits for its items and checks again before stopping", async () => {
  const second = "22222222-aaaa-4222-8222-222222222222";
  const projects = [PROJECT, second];
  const closed = new Set<string>();
  const items: string[] = [];
  let revision = 1;
  let refuseClose = false;
  const server = httpServer(async (request, response) => {
    const projectId = request.url?.split("/")[3] ?? "";
    if (request.method === "POST") {
      let body = "";
      for await (const chunk of request) body += chunk;
      if (JSON.parse(body).payload.draining) {
        if (!refuseClose) closed.add(projectId);
      } else if (projectId !== second) closed.delete(projectId);
      response.destroy();
      return;
    }
    response.writeHead(200, { "content-type": "application/json" });
    response.end(
      JSON.stringify({
        projectId,
        mode: "manual",
        maxOpen: 1,
        revision: projectId === second ? revision : 1,
        draining: closed.has(projectId),
        activeItemIds: projectId === second ? items : [],
      }),
    );
  });
  server.listen(0, "127.0.0.1");
  onTestFinished(() => server.close());
  await once(server, "listening");
  const address = server.address();
  if (!(address && typeof address === "object")) expect.unreachable();
  const owner = { baseUrl: `http://127.0.0.1:${address.port}`, token: "owner" };
  const idle = async () => [];
  await waitForUpdate(owner, projects, idle, 0);
  expect(closed).toStrictEqual(new Set(projects));

  items.push("item-waiting");
  await expect(waitForUpdate(owner, projects, idle, 0)).rejects.toThrow(/timed out.*item-waiting/);
  expect(closed).toStrictEqual(new Set(projects));
  items.pop();

  // An abort and a new drain during inspection can leave a workflow behind with no open item.
  let inspections = 0;
  await waitForUpdate(owner, projects, async () => {
    if (++inspections === 1) revision += 2;
    return [];
  });
  if (inspections !== 2) expect.unreachable();

  // Only the first project accepts the reopen command.
  await expect(reopen(owner, projects)).rejects.toThrow(/remain closed/);
  expect(closed).toStrictEqual(new Set(projects));

  // The owner reopens the other project while the update checks for workflows.
  await expect(
    waitForUpdate(
      owner,
      projects,
      async () => {
        closed.delete(second);
        return [];
      },
      0,
    ),
  ).rejects.toThrow(/is not closed/);

  closed.add(second);
  refuseClose = true;
  await expect(reopen(owner, projects)).rejects.toThrow(
    /Admission may be open for some projects.*update.ts drain.*update.ts abort/,
  );
  expect(closed).toStrictEqual(new Set([second]));
});

function installedUpdate() {
  const user = home();
  const at = places(join(user, ".factory"));
  mkdirSync(at.home, { mode: 0o700 });
  writeFileSync(join(at.home, "project.yaml"), `projectId: ${PROJECT}\nprofileId: main\nmodel: test\neffort: high\n`);
  mkdirSync(join(user, "deploy/local"), { recursive: true });
  const docker = (ps: string) =>
    writeFileSync(
      join(user, "docker"),
      `#!/bin/sh
if [ "$1" = ps ]; then ${ps}; else cat "$HOME/config"; fi
`,
      { mode: 0o755 },
    );
  docker("exit 0");
  const stopped = (port: number) => {
    const { status, stderr } = spawnSync(process.execPath, [join(repository, "deploy/local/update.ts"), "stopped"], {
      cwd: user,
      env: { HOME: user, PATH: `${user}:/bin:/usr/bin`, FACTORY_PORT: String(port) },
      encoding: "utf8",
      timeout: 10_000,
    });
    expect(status, stderr).toBe(1);
    return stderr;
  };
  return { user, at, docker, stopped };
}

// Why: a launcher can hold its lock before it binds a port, and its children can outlive it.
test("stopped refuses a held start lock, surviving process, busy port or leftover proxy", async () => {
  const { user, at, docker, stopped } = installedUpdate();
  const first = await freePorts(6);
  const taken = first + 2;
  {
    using lock = new DatabaseSync(join(at.home, "start.lock"));
    lock.exec("BEGIN EXCLUSIVE");
    expect(stopped(first)).toMatch(/Another start/);
    const failed = spawnSync(process.execPath, ["deploy/local/factory.ts", "up", "--after-update"], {
      env: { HOME: user, PATH: user },
      encoding: "utf8",
    });
    expect(failed.stderr).toMatch(/Admission may be open for some projects.*update.ts drain.*update.ts abort/);
  }
  writeFileSync(join(user, "ps"), "#!/bin/sh\necho earlier\n", { mode: 0o755 });
  writeFileSync(at.running, JSON.stringify([{ name: "worker", pid: process.pid, since: "earlier" }]));
  expect(stopped(first)).toMatch(/earlier start still runs.*worker/);
  writeFileSync(join(user, "ps"), "#!/bin/sh\nexit 1\n");
  expect(stopped(first)).toMatch(/Cannot identify a process/);
  writeFileSync(at.running, "[]");
  const server = createServer();
  onTestFinished(() => void server.close());
  await once(server.listen(taken, "127.0.0.1"), "listening");
  for (const port of [taken, taken - 1, taken - 2]) expect(stopped(port)).toMatch(new RegExp(`uses port ${taken}`));
  docker("echo old");
  expect(stopped(taken + 1)).toMatch(/proxy's container/);
  docker("exit 1");
  expect(stopped(taken + 1)).toMatch(/cannot check.*proxy/);
});

// Why: even a project with no work can still be setting up. A large Compose file must reach inventory too.
test("stopped reports provisioning and the work of a stopped project from the installed inventory with a large stack configuration", async () => {
  const { user, stopped } = installedUpdate();
  writeFileSync(join(user, "config"), config + " ".repeat(1 << 20));
  mkdirSync(join(user, "apps/migrate/src"), { recursive: true });
  const project = {
    projectId: PROJECT,
    lifecycle: "provisioning",
    intakes: [],
    items: [],
    runs: [],
    deliveries: [],
    turns: [],
    approvals: [],
    effects: [],
  };
  const inventory = (changes: object) => {
    const report = { state: "complete", projects: [{ ...project, ...changes }] };
    writeFileSync(join(user, "apps/migrate/src/main.ts"), `console.log(JSON.stringify(${JSON.stringify(report)}))`);
  };
  const port = await freePorts(4);
  inventory({});
  expect(stopped(port)).toMatch(new RegExp(`${PROJECT} provisioning`));
  // Nothing ends the work of a stopped project, so the answer names the way out.
  inventory({ lifecycle: "suspended", deliveries: [{}] });
  expect(stopped(port)).toMatch(new RegExp(`${PROJECT} is stopped.*deliveries: 1. Start it: project start ${PROJECT}`));
});

// Why: even a build without admission can have a pending delivery after its last visible ticket ended.
test("the first update refuses outstanding work after stopping the old API", async () => {
  await expect(waitForUpdate(undefined, [PROJECT], async () => ["pending delivery"], 0)).rejects.toThrow(
    /pending delivery/,
  );
});

// Why: someone else may use a stack that already runs. Even an interrupted start of it would take it down.
test("a healthy stack is left alone, and an unclear one is not taken for a stopped one", () => {
  const programs = plan(
    places("/home/x/.factory"),
    readStack(config),
    machine,
    {},
    { stackRuns: true, token: "t", boardToken: "board-login" },
  );
  if (programs[0]?.name !== "database migration") expect.unreachable();
  if (programs.find(({ name }) => name === "API")?.env.FACTORY_PROJECTS !== PROJECT) expect.unreachable();

  const services: Record<string, { healthcheck?: unknown }> = JSON.parse(config).services;
  const lines = Object.keys(services)
    .filter((name) => services[name]?.healthcheck)
    .map((Service) => JSON.stringify({ Service, Health: "healthy" }));
  expect(stackState(config, lines.join("\n"))).toBe("up");
  expect(stackState(config, "")).toBe("down");
  expect(stackState(config, lines.slice(1).join("\n"))).toBe("unclear");
  expect(stackState(config, undefined)).toBe("unclear");
});

// Why: a changed setting would replace the password that the database really has, and a planted link would lead a
// secret to another place.
test("a stored password is never replaced, and no link leads a new one away", () => {
  const user = home();
  if (factory("secrets", user).status !== 0) expect.unreachable();
  const at = places(join(user, ".factory"));
  const stored = join(at.secrets, "postgres/factory_app");
  prepare(at, { passwords: { factory_app: "first" } });
  prepare(at, { passwords: { factory_app: "first" } });
  expect(() => prepare(at, { passwords: { factory_app: "second" } })).toThrow(/factory_app differs/);
  expect(readFileSync(stored, "utf8")).toBe("first");

  const away = join(user, "away");
  symlinkSync(away, join(at.secrets, "runner/key.new"));
  prepare(at, { passwords: {} });
  expect(existsSync(away)).toBe(false);

  // The proxy's folder is opened for every user, so a link must not choose which one that is.
  rmSync(at.proxy, { recursive: true });
  mkdirSync(away, { mode: 0o700 });
  symlinkSync(away, at.proxy);
  expect(() => prepare(at, { passwords: {} })).toThrow(/real folder/);
  if ((statSync(away).mode & 0o7777) !== 0o700) expect.unreachable();
});

// Why: the owner searches for the message printed at startup or during project setup.
test("the local guide explains the problems of project setup", () => {
  const guide = readFileSync(join(repository, "deploy/local/README.md"), "utf8");
  expect(guide).toMatch(/A provider account address appears in this repository.*Take the address out/);
  expect(guide).toMatch(/has invalid profile settings.*project check/);
  expect(guide).toMatch(/Skipped profile .*Codex could not confirm its settings.*The project file/);
});

// Why: the owner writes this one file, so the example must have every line that a start reads.
test("the project file gives the runner's settings, and a missing line is named", () => {
  const user = home();
  const at = { ...places(user), home: user };
  const example = readFileSync(join(repository, "deploy/local/project.example.yaml"), "utf8");
  const write = (text: string) => writeFileSync(join(user, "project.yaml"), text);
  write(example);
  expect(String(readProject(at))).toMatch(/angle brackets, in line 5, 41, /);
  const filled = example.replace("<uuid>", PROJECT).replace(/<[^>]*>/g, "x");
  write(filled);
  const automatic = { ...machine.project, profiles: {}, file: join(user, "project.yaml") };
  expect(readProject(at)).toStrictEqual(automatic);
  write(
    example
      .replace(/^# (provider|profileId|model|effort): /gm, "$1: ")
      .replace("<uuid>", PROJECT)
      .replace(/<a model[^>]*>/, "a-model")
      .replace(/<[^>]*>/g, "x"),
  );
  expect(readProject(at)).toStrictEqual({ ...machine.project, file: join(user, "project.yaml") });
  write("projectId: x\nmodel: a-model\n");
  expect(String(readProject(at))).toMatch(/needs the lines/);
});

const reviewWithCodex = () =>
  readFileSync(join(repository, "deploy/local/project.example.yaml"), "utf8")
    .replace(/^# (provider|profileId|model|effort): /gm, "$1: ")
    .replace("<uuid>", PROJECT)
    .replace(/<[^>]*>/g, "example")
    .replace("profileId: main", `"profileId": ${"a".repeat(64)}`)
    .replace("ticket_without_validation", "ticket_with_review")
    .concat("\nprofiles:\n  second: { provider: codex, model: test, effort: low, modelClass: review }\n");

// Why: the runner needs the same profiles as setup, even when YAML quoting or a generated ID matters.
test("only the runner gets the normalized project profiles and reserves extra time for Antigravity", async () => {
  const user = home();
  const at = places(user);
  const text = reviewWithCodex();
  writeFileSync(join(user, "project.yaml"), text);
  const parsed = parseProjectFile(
    text,
    machineDefaults({ image: machine.image, dataRoot: at.data }, await loadPacks()),
  );
  if (!parsed.ok) expect.unreachable();
  const project = readProject(at);
  if (Array.isArray(project)) expect.unreachable(String(project));
  const bin = home();
  const caller = { PATH: `${bin}:${user}`, FACTORY_PROFILES: "canary", OPENAI_API_KEY: "canary", CODEX_HOME: "canary" };
  writeFileSync(join(user, "codex"), "");
  const claudeProgram = join(bin, "claude");
  const local = { ...machine, project, apiEnv: { ...machine.apiEnv, FACTORY_CLAUDE_PROGRAM: claudeProgram } };
  writeFileSync(claudeProgram, "");
  const start = (env: NodeJS.ProcessEnv) =>
    plan(at, readStack(config), local, env, {
      stackRuns: true,
      token: "secret",
      boardToken: "board",
    });
  const chosen = join(user, "chosen");
  const programs = start({ ...caller, FACTORY_CODEX_PROGRAM: chosen });
  const runner = programs.find(({ name }) => name === "runner");
  if (!runner) expect.unreachable();
  expect(programs.filter(({ env }) => env.FACTORY_PROFILES).map(({ name }) => name)).toStrictEqual(["runner"]);
  if (JSON.stringify(runner.env).includes("canary")) expect.unreachable();
  parseRunnerConfig(runner.env);
  const host = parseHostSettings(runner.env);
  expect(host.profiles).toStrictEqual(parsed.value.profiles);
  if (host.codexProgram !== chosen) expect.unreachable();
  expect(programs.find(({ name }) => name === "project setup")?.env.FACTORY_CODEX_PROGRAM).toBe(host.codexProgram);
  expect(start(caller).find(({ name }) => name === "runner")?.env.FACTORY_CODEX_PROGRAM).toBe(join(user, "codex"));
  // Why: the programs are read one after the other. A slow one must not keep the others from starting.
  const limit = (list: typeof programs) => list.find(({ name }) => name === "runner")?.withinMs;
  if (Object.keys(project.profiles).length !== 3) expect.unreachable();
  expect(limit(programs)).toBe(240_000);
  const alone = { ...local, project: { ...project, profiles: machine.project.profiles } };
  expect(
    limit(plan(at, readStack(config), alone, caller, { stackRuns: true, token: "secret", boardToken: "board" })),
  ).toBe(160_000);
  // Why: setup pins the runner's exact tools, and the worker decides on the plan. All three must read the same line.
  if (host.helpers !== false) expect.unreachable();
  writeFileSync(join(user, "project.yaml"), text.replace("helpers: false", "helpers: true"));
  const split = readProject(at);
  if (Array.isArray(split)) expect.unreachable(String(split));
  const helped = plan(at, readStack(config), { ...local, project: split }, caller, {
    stackRuns: true,
    token: "secret",
    boardToken: "board",
  }).filter(({ env }) => env.FACTORY_HELPERS);
  expect(helped.map(({ name }) => name).toSorted()).toStrictEqual(["runner", "worker"]);
  if (parseHostSettings(helped.find(({ name }) => name === "runner")?.env ?? {}).helpers !== true) expect.unreachable();
  const missing = start({ PATH: bin });
  for (const program of ["project setup", "runner"])
    expect(missing.find(({ name }) => name === program)?.env.FACTORY_CODEX_PROGRAM).toBe(join(bin, "codex"));
  // Why: an owner without this provider never hears of it, also when its program is installed.
  writeFileSync(join(user, "agy"), "");
  const leftOver = { ...caller, FACTORY_AGY_PROGRAM: join(user, "agy") };
  if (JSON.stringify(start(leftOver)).includes("FACTORY_AGY_PROGRAM")) expect.unreachable();
  writeFileSync(join(user, "project.yaml"), text.replace("codex, model: test", "agy, model: gemini-test"));
  const withAgy = readProject(at);
  if (Array.isArray(withAgy)) expect.unreachable(String(withAgy));
  const chosenAgy = plan(at, readStack(config), { ...local, project: withAgy }, caller, {
    stackRuns: true,
    token: "secret",
    boardToken: "board",
  });
  expect(
    chosenAgy.filter(({ env }) => env.FACTORY_AGY_PROGRAM === join(user, "agy")).map(({ name }) => name),
  ).toStrictEqual(["project setup", "runner"]);
  expect(parseHostSettings(chosenAgy.find(({ name }) => name === "runner")?.env ?? {}).agyProgram).toBe(
    join(user, "agy"),
  );
});

// Why: setup must be able to keep an open ticket's pins even after Codex disappears from PATH.
test("a missing Codex program is left to setup, and no account address is asked for", () => {
  const user = home();
  if (factory("secrets", user).status !== 0) expect.unreachable();
  const at = places(join(user, ".factory"));
  writeFileSync(join(at.home, "project.yaml"), reviewWithCodex(), { mode: 0o600 });
  const { stderr } = factory("up", user, "/bin:/usr/bin");
  expect(stderr).toMatch(/The factory can't start yet/);
  expect(stderr).not.toMatch(/FACTORY_CODEX_PROGRAM|e-mail|runner\/account/);
});

test("only approvalCode: true asks for a code, and the API and worker get the same choice", () => {
  const user = home();
  const at = { ...places(user), home: user };
  const read = (line: string) => {
    writeFileSync(
      join(user, "project.yaml"),
      `projectId: ${PROJECT}\nprofileId: main\nmodel: a-model\neffort: high\n${line}\n`,
    );
    return readProject(at);
  };
  for (const [line, approvalCode] of [
    ["", false],
    ["# approvalCode: true", false],
    ["approvalCode: true", true],
    ["approvalCode: false # a plain yes", false],
  ] as const) {
    const project = read(line);
    if (Array.isArray(project)) expect.unreachable(line);
    expect(project.approvalCode, line).toBe(approvalCode);
    expect(project.reviewApproval, line).toBe(line.startsWith("approvalCode: false"));
    const programs = plan(
      places(user),
      readStack(config),
      { ...machine, project },
      {},
      { stackRuns: true, token: "", boardToken: "board-login" },
    );
    const told = programs.flatMap(({ name, env }) =>
      env.FACTORY_APPROVAL_CODE === undefined ? [] : [[name, env.FACTORY_APPROVAL_CODE]],
    );
    // The worker refuses to let programs approve where a code is needed.
    expect(told.sort()).toStrictEqual([
      ["API", String(approvalCode)],
      ["worker", String(approvalCode)],
    ]);
  }
  for (const line of [
    "approvalCode:",
    "approvalCode: no",
    "approvalCode: False",
    "approvalCode : off",
    'approvalCode: "false"',
    "approvalCode: 'false'",
    'approvalCode: "true"',
  ])
    expect(String(read(line)), line).toMatch(/approvalCode: true or approvalCode: false/);
});

// Why: with this line a program approves in the owner's place. It must be off unless it is written out, never replace a
// code, and reach both programs, because the worker ends what the API allowed.
test("the project file says whether programs may approve, for the API and the worker alike", () => {
  const user = home();
  const at = { ...places(user), home: user };
  const read = (code: boolean, line: string) => {
    const lines = [
      `projectId: ${PROJECT}`,
      "profileId: main",
      "model: a-model",
      "effort: high",
      `approvalCode: ${code}`,
    ];
    writeFileSync(join(user, "project.yaml"), `${[...lines, line].join("\n")}\n`);
    return readProject(at);
  };
  for (const [line, passthrough] of [
    ["", false],
    ["# passthrough: true", false],
    ["passthrough: false", false],
    ["passthrough: true # agents approve", true],
  ] as const) {
    const project = read(false, line);
    if (Array.isArray(project)) expect.unreachable(line);
    const programs = plan(
      places(user),
      readStack(config),
      { ...machine, project },
      {},
      { stackRuns: true, token: "", boardToken: "" },
    );
    const told = programs.flatMap(({ name, env }) =>
      env.FACTORY_PASSTHROUGH === undefined ? [] : [[name, env.FACTORY_PASSTHROUGH]],
    );
    // The file speaks for its own project, so the programs learn which one that is.
    const expected = passthrough ? PROJECT : "false";
    expect(told.sort()).toStrictEqual([
      ["API", expected],
      ["worker", expected],
    ]);
  }
  for (const line of ["passthrough:", "passthrough: yes", 'passthrough: "true"'])
    expect(String(read(false, line)), line).toMatch(/passthrough: true or passthrough: false/);
  expect(String(read(true, "passthrough: true"))).toMatch(/only you can approve/);
  expect(String(read(true, "reviewApproval: true"))).toMatch(/only you can approve/);
  expect(String(read(false, 'reviewApproval: "true"'))).toMatch(
    /must say reviewApproval: true or reviewApproval: false/,
  );

  // The worker alone answers from a review. A caller's environment must never override the file.
  for (const [line, expected] of [
    ["", PROJECT],
    ["reviewApproval: true", PROJECT],
    ["reviewApproval: false", "false"],
  ] as const) {
    const project = read(false, line);
    if (Array.isArray(project)) expect.unreachable();
    const programs = plan(
      places(user),
      readStack(config),
      { ...machine, project },
      { FACTORY_REVIEW_APPROVAL: "other" },
      { stackRuns: true, token: "", boardToken: "" },
    );
    expect(
      programs.flatMap(({ name, env }) =>
        env.FACTORY_REVIEW_APPROVAL === undefined ? [] : [[name, env.FACTORY_REVIEW_APPROVAL]],
      ),
    ).toStrictEqual([["worker", expected]]);
  }
});

// Why: a line that is read wrongly would protect nothing, and nobody would notice.
test("the project file's critical paths reach the API and the worker alone, and a wrong line stops the start", () => {
  const user = home();
  const at = { ...places(user), home: user };
  const read = (line: string) => {
    const lines = [`projectId: ${PROJECT}`, "profileId: main", "model: a-model", "effort: high", "approvalCode: false"];
    writeFileSync(join(user, "project.yaml"), [...lines, line, ""].join("\n"));
    return readProject(at);
  };
  for (const [line, paths] of [
    ["", []],
    ['criticalPaths: ["infra/**", "a#b"] # mine', ["infra/**", "a#b"]],
    ['"criticalPaths": ["infra/**"]', ["infra/**"]],
    ['criticalPaths:\n  - "infra/**"\n  - src', ["infra/**", "src"]],
  ] as const) {
    const project = read(line);
    if (Array.isArray(project)) expect.unreachable(line);
    const programs = plan(
      places(user),
      readStack(config),
      { ...machine, project },
      {},
      { stackRuns: true, token: "", boardToken: "board-login" },
    );
    const told = programs.flatMap(({ name, env }) =>
      env.FACTORY_CRITICAL_PATHS === undefined ? [] : [[name, JSON.parse(env.FACTORY_CRITICAL_PATHS)]],
    );
    expect(told.toSorted(([a], [b]) => String(a).localeCompare(String(b)))).toStrictEqual([
      ["API", paths],
      ["worker", paths],
    ]);
  }
  for (const line of ["criticalPaths:", "criticalPaths: infra", "criticalPaths: [1]", 'criticalPaths: [""]'])
    expect(String(read(line)), line).toMatch(/criticalPaths as a list/);
  for (const line of ['criticalPaths:["infra"]', "criticalPaths: []\ncriticalPaths: [a]"])
    expect(String(read(line)), line).toMatch(/can't be read: see line/);
});

// Why: whoever wants no code must get through without an authenticator, and whoever wants one must hear at once that it
// isn't set up, however its file was lost.
test("a start asks for the code's setup only where the project file wants a code", () => {
  const user = home();
  if (factory("secrets", user).status !== 0) expect.unreachable();
  const example = readFileSync(join(repository, "deploy/local/project.example.yaml"), "utf8").replace(/<[^>]*>/g, "x");
  const said = (text: string) => {
    writeFileSync(join(user, ".factory/project.yaml"), text, { mode: 0o600 });
    return factory("up", user, "/bin:/usr/bin").stderr;
  };
  expect(said(example)).not.toMatch(/stepup enroll/);
  expect(said(example.replace("approvalCode: false", "approvalCode: true"))).toMatch(/stepup enroll/);
  expect(said(example.replace(/^approvalCode: false$/m, ""))).not.toMatch(/stepup enroll/);
});

// Why: whoever has this key can ask about every live run, so an old one must stop working and no other user may read it.
test("each start makes a new key for the runner, in two files that only this user can read", () => {
  const user = home();
  if (factory("secrets", user).status !== 0) expect.unreachable();
  const at = places(join(user, ".factory"));
  const files = [join(at.secrets, "runner/key"), join(at.runner, "key")];
  const keys = [1, 2].map(() => {
    prepare(at, { passwords: {} });
    const [first, second] = files.map((path) => {
      if ((statSync(path).mode & 0o7777) !== 0o600) expect.unreachable();
      return readFileSync(path, "utf8");
    });
    if (first !== second) expect.unreachable();
    expect(first ?? "").toMatch(/^[\w-]{43}$/);
    return first;
  });
  expect(keys[0]).not.toBe(keys[1]);
});

// The old build still owns the port. The candidate must check the project and tools without starting anything.
test("the update check reports missing prerequisites while the installed factory runs", async () => {
  const user = home();
  if (factory("secrets", user).status !== 0) expect.unreachable();
  const at = places(join(user, ".factory"));
  const project = readFileSync(join(repository, "deploy/local/project.example.yaml"), "utf8")
    .replace(/^# (provider|profileId|model|effort): /gm, "$1: ")
    .replace("<uuid>", PROJECT)
    .replace(/<[^>]*>/g, "value")
    .replace("effort: high", "effort: bogus");
  writeFileSync(join(at.home, "project.yaml"), project, { mode: 0o600 });
  const tools = join(user, "tools");
  mkdirSync(tools);
  writeFileSync(join(tools, "docker"), "#!/bin/sh\nexit 1\n", { mode: 0o755 });
  const server = createServer();
  onTestFinished(() => void server.close());
  const port = await freePorts(4);
  await once(server.listen(port, "127.0.0.1"), "listening");
  const { status, stdout, stderr } = spawnSync(process.execPath, ["deploy/local/check.ts"], {
    cwd: repository,
    env: { HOME: user, PATH: `${tools}:/bin:/usr/bin`, FACTORY_PORT: String(port) },
    encoding: "utf8",
  });
  if (status !== 1) expect.unreachable();
  if (stdout !== "") expect.unreachable();
  expect(stderr).toMatch(/effort isn't valid/);
  expect(stderr).toMatch(/Docker does not answer/);
  expect(stderr).not.toMatch(/Another program uses port/);
  expect(existsSync(join(at.home, "start.lock"))).toBe(false);
  expect(existsSync(join(at.runner, "key"))).toBe(false);
});

test("a Codex-only project can start with a tracker that has no machine requirements", async () => {
  const { root, env, projectFile, put, start, read } = recoveryHome();
  rmSync(join(root, "bin/claude"));
  Reflect.deleteProperty(env, "FACTORY_LINEAR_PLUGIN");
  projectFile(1, (text) =>
    text
      .replace("provider: claude", "provider: codex")
      .replace("connector: connector-linear", "connector: connector-other"),
  );
  put(
    "apps/api/src/bindings/trackers.ts",
    `
    export const trackers = () => [{ id: "connector-other", title: "Other", connect: () => () => undefined }];
    export { trackerNamed } from ${JSON.stringify(join(repository, "apps/api/src/bindings/trackers.ts"))};
  `,
  );
  await start("up");
  for (const settings of [read("api").env, read("setup-programs")]) {
    expect(Object.hasOwn(settings, "FACTORY_CLAUDE_PROGRAM")).toBe(false);
    expect(Object.hasOwn(settings, "FACTORY_LINEAR_PLUGIN")).toBe(false);
  }
});

// Why: a first project names no model, and setup runs before any start has written down what Claude offers.
test("a project that names no model gives setup the installed Claude, whatever its tracker", async () => {
  const { at, root, projectFile, start, read } = recoveryHome();
  projectFile(1, (text) =>
    text
      .replace(/^(provider|profileId|model|effort): .*\n/gm, "")
      .replace("connector: connector-linear", "connector: connector-tickets-folder")
      .replace(/linear:agent:[^\s,}]+/, "folder:TASK"),
  );
  await start("up");
  expect(read("setup-programs").FACTORY_CLAUDE_PROGRAM).toBe(join(root, "bin/claude"));
  const latest = { main: { provider: "codex", model: "gpt-6", effort: "high", modelClass: "coding" } };
  writeFileSync(join(at.home, "models.json"), JSON.stringify({ latest, kept: {} }), { mode: 0o600 });
  await start("up");
  expect(read("setup-programs").FACTORY_CLAUDE_PROGRAM).toBe(join(root, "bin/claude"));
});

test("a Codex-only project using Linear still needs Claude and its plugin", () => {
  const { root, env, projectFile, run } = recoveryHome();
  rmSync(join(root, "bin/claude"));
  Reflect.deleteProperty(env, "FACTORY_LINEAR_PLUGIN");
  projectFile(1, (text) => text.replace("provider: claude", "provider: codex"));
  const { status, stderr } = run("up");
  if (status !== 1) expect.unreachable();
  expect(stderr).toMatch(/The Claude program is not installed\. Install Claude Code, run claude and enter \/login/);
  expect(stderr).toMatch(/No Claude plugin brings Linear\. Install one with Linear's server in Claude Code\./);
});

// Why: the owner should learn everything that is missing at once, and nothing may be started before it is there.
test("a start that can't work says everything that is missing and starts nothing", () => {
  const user = home();
  const tools = join(user, "tools");
  mkdirSync(tools);
  writeFileSync(join(tools, "docker"), `#!/bin/sh\necho "$1" >> '${user}/calls'\nexit 1\n`);
  chmodSync(join(tools, "docker"), 0o755);
  const { status, stdout, stderr } = factory("up", user, `${tools}:/bin:/usr/bin`, {
    FACTORY_CLAUDE_PROGRAM: "/stand-in",
    FACTORY_TEST_STAND_INS: "allowed",
  });
  // A stand-in in place of the real program would do no work and report it as done.
  expect(stderr).toMatch(/Unset FACTORY_CLAUDE_PROGRAM/);
  expect(stderr).toMatch(/Unset FACTORY_TEST_STAND_INS/);
  if (status !== 1) expect.unreachable();
  if (stdout !== "") expect.unreachable();
  expect(stderr).toMatch(/Docker does not answer/);
  expect(stderr).not.toMatch(/there is no folder/);
  // What only the owner can do. Whether there is a code to set up is said in the file that is still missing.
  expect(stderr).toMatch(/project\.yaml/);
  expect(stderr).not.toMatch(/e-mail|runner\/account/);
  expect(stderr).not.toMatch(/stepup enroll/);
  expect(stderr).not.toMatch(/Claude program is not installed|No Claude plugin brings Linear/);
  // It checked Docker without starting the stack.
  expect(new Set(readFileSync(join(user, "calls"), "utf8").trim().split("\n"))).toStrictEqual(
    new Set(["info", "context"]),
  );
  if (!statSync(join(user, ".factory/secrets")).isDirectory()) expect.unreachable();
});

// Why: two starts at once would both find nothing running, and the second would replace the first one's key. The ports
// don't tell: each of the two can have its own.
test("while one start runs, a second one in the same home is refused whatever its ports, and a crash frees the home", async () => {
  const user = home();
  if (factory("secrets", user).status !== 0) expect.unreachable();
  const lock = JSON.stringify(join(user, ".factory/start.lock"));
  const holder = spawn(
    process.execPath,
    [
      "-e",
      `const { DatabaseSync } = require("node:sqlite");
       globalThis.held = new DatabaseSync(${lock});
       held.exec("BEGIN EXCLUSIVE");
       console.log("held");
       setInterval(() => {}, 1000);`,
    ],
    { stdio: ["ignore", "pipe", "inherit"] },
  );
  onTestFinished(() => holder.kill("SIGKILL"));
  await once(holder.stdout, "data");
  const second = () => factory("up", user, "/bin:/usr/bin", { FACTORY_PORT: "18090" });
  const refused = second();
  if (refused.status !== 1) expect.unreachable();
  expect(refused.stderr).toMatch(/Another start of the factory runs/);
  expect(refused.stderr).not.toMatch(/can't start yet/);
  holder.kill("SIGKILL");
  await once(holder, "exit");
  expect(second().stderr).toMatch(/can't start yet/);
});

// Why: the programs refuse a password or a login that others can read, but only after the whole stack has started, or
// at the first approval.
test("a start names every folder and file that others can read, with the command that closes it", () => {
  const user = home();
  if (factory("secrets", user).status !== 0) expect.unreachable();
  const at = places(join(user, ".factory"));
  prepare(at, { passwords: { factory_app: "a", factory_migrator: "b" } });
  mkdirSync(join(at.secrets, "stepup"), { mode: 0o700 });
  const files = [join(at.secrets, "stepup/owner"), join(at.logins, "logins")];
  for (const file of files) writeFileSync(file, "x", { mode: 0o600 });
  // A Mac puts this into every folder that its owner opens. No store reads it.
  for (const folder of [at.logins, at.secrets]) writeFileSync(join(folder, ".DS_Store"), "", { mode: 0o644 });
  const problems = () => factory("up", user, "/bin:/usr/bin").stderr.match(/chmod \d+ '[^']+'/g) ?? [];
  expect(problems()).toStrictEqual([]);
  mkdirSync(join(at.logins, ".writer"));
  expect(factory("up", user, "/bin:/usr/bin").stderr).toMatch(/login command .* rmdir '.*\/logins\/\.writer'/);
  const open = [...files, join(at.secrets, "postgres/factory_migrator")];
  const ofApi = join(at.home, "api-secrets/postgres");
  for (const file of open) chmodSync(file, 0o644);
  for (const folder of [join(at.secrets, "stepup"), ofApi, at.home]) chmodSync(folder, 0o755);
  expect(problems().toSorted()).toStrictEqual(
    [
      ...open.map((file) => `chmod 600 '${file}'`),
      `chmod 700 '${join(at.secrets, "stepup")}'`,
      `chmod 700 '${ofApi}'`,
      `chmod 700 '${at.home}'`,
    ].toSorted(),
  );
  expect(factory("secrets", user).stderr).toMatch(/other users can open .*chmod 700/);
});

// Why: the board only shows things. A port that it can't have is a reason to go without it, not to start nothing.
test("a start goes on when another program uses the board's port, and only then", async () => {
  const [board, api] = [createServer(), createServer()];
  onTestFinished(() => [board, api].map((other) => other.close()));
  const first = await freePorts(4);
  await once(board.listen(first + 3, "127.0.0.1"), "listening");
  const user = home();
  if (factory("secrets", user).status !== 0) expect.unreachable();
  const problems = () => factory("up", user, "/bin:/usr/bin", { FACTORY_PORT: String(first) }).stderr;
  const without = problems();
  expect(without).toMatch(/can't start yet/);
  expect(without).not.toMatch(/Another program uses port/);
  await once(api.listen(first, "127.0.0.1"), "listening");
  expect(problems()).toMatch(new RegExp(`Another program uses port ${first}`));
});

test("a start with the newest board installs a newer release and uses it", async () => {
  const folder = home();
  const { web, archive, newest } = releases(folder);
  // Also with no board at all.
  newest("1.9.0", archive("1.9.0"));
  expect(await installNewestBoard(folder, {})).toBe("Board 1.9.0 is installed.");
  // Versions are compared as numbers, not as text.
  newest("1.10.0", archive("1.10.0"));
  expect(await installNewestBoard(folder, {})).toBe("Board 1.10.0 is installed.");
  expect(startedProgram(folder)).toBe(join(web, "1.10.0/main.js"));
});

test("a start downloads no board that is the same or older than the installed one, or overridden", async () => {
  const folder = home();
  const { archive, current, publish, newest } = releases(folder);
  await publish("1.10.0", archive("1.10.0"));
  for (const version of ["1.10.0", "1.9.0"]) {
    const asked = newest(version, archive(version));
    expect(await installNewestBoard(folder, {})).toBe(undefined);
    expect(asked).toStrictEqual(["https://api.github.com/repos/acharapakha/factory-web/releases/latest"]);
    expect(current()).toBe("1.10.0");
  }
  const asked = newest("2.0.0", archive("2.0.0"));
  expect(await installNewestBoard(folder, BOARD)).toBe(undefined);
  expect(asked).toStrictEqual([]);
});

test("a start keeps the old board and says why in one line when the newest one can't be installed", async () => {
  const folder = home();
  const { web, archive, publish, newest } = releases(folder);
  await publish("1.0.0", archive("1.0.0"));
  const kept = async (why: RegExp) => {
    const line = (await installNewestBoard(folder, {})) ?? "";
    expect(line).toMatch(/^The newest board was not installed: .+$/);
    expect(line).toMatch(why);
    expect(startedProgram(folder)).toBe(join(web, "1.0.0/main.js"));
    expect(readdirSync(web).sort()).toStrictEqual(["1.0.0", "current"]);
  };
  newest("1.1.0", archive("1.1.0"), false);
  await kept(/failed its checksum\.$/);
  // The installed board works, so the line asks the owner to install nothing.
  newest("1.1.0", archive("1.1.0", { contract: "2.0.0" }));
  await kept(/: Board 1\.1\.0 needs contract 2\.0\.0 and this factory has contract [\d.]+\.$/);
  spyOn(globalThis, "fetch").mockImplementation(async () => {
    throw new TypeError("fetch failed");
  });
  await kept(/fetch failed/);
  // A GitHub that never answers is left at the time limit, which all requests share.
  const limit = new AbortController();
  const timeout = spyOn(AbortSignal, "timeout").mockImplementation(() => limit.signal);
  spyOn(globalThis, "fetch").mockImplementation((_: string, { signal }: { signal: AbortSignal }) => {
    const answer = new Promise((_, reject) => signal.addEventListener("abort", () => reject(signal.reason)));
    limit.abort(new Error("Timed out."));
    return answer;
  });
  await kept(/Timed out\.$/);
  expect(timeout.mock.calls.map((call) => call)).toStrictEqual([[30_000]]);
});

test("a newer board that is installed during the download of a start stays", async () => {
  const folder = home();
  const { archive, current, publish, newest } = releases(folder);
  await publish("1.0.0", archive("1.0.0"));
  newest("1.1.0", archive("1.1.0"));
  const answer = globalThis.fetch;
  spyOn(globalThis, "fetch").mockImplementation(async (url: string) => {
    // As the owner's `board install 1.2.0` in another terminal, while the start downloads 1.1.0.
    if (url.endsWith(".tgz")) await publish("1.2.0", archive("1.2.0"));
    return answer(url);
  });
  expect(await installNewestBoard(folder, {})).toBe(undefined);
  expect(current()).toBe("1.2.0");
});

test("factory:up with the newest board option runs the newer board, or the old one after a failed download", async () => {
  const { at, root, env, put, start } = recoveryHome();
  // The start takes the installed board, not a build in a folder.
  Reflect.deleteProperty(env, "FACTORY_BOARD_APP");
  const { archive, current, publish } = releases(at.home);
  /** A board that stays up and notes in the checkout which version runs. */
  const board = (version: string) =>
    archive(
      version,
      {},
      `require("node:fs").writeFileSync("running-board", "${version}"); console.log("Board ready: loopback"); setInterval(() => {}, 1000);`,
    );
  await publish("1.0.0", board("1.0.0"));
  const bytes = gzipSync(board("1.1.0"));
  const release = {
    tag_name: "v1.1.0",
    assets: [{ name: "factory-web-1.1.0.tgz", digest: `sha256:${createHash("sha256").update(bytes).digest("hex")}` }],
  };
  put("board.tgz", "");
  writeFileSync(join(root, "board.tgz"), bytes);
  // Replaces GitHub's answers inside the launcher.
  Object.assign(env, { NODE_OPTIONS: `--import=${join(root, "github.mjs")}` });
  const up = async (downloadStatus: number) => {
    put(
      "github.mjs",
      `import { readFileSync } from "node:fs";
      const real = globalThis.fetch;
      globalThis.fetch = async (url, options) => {
        if (String(url) === "https://api.github.com/repos/acharapakha/factory-web/releases/latest")
          return Response.json(${JSON.stringify(release)});
        if (String(url).startsWith("https://github.com/"))
          return new Response(readFileSync(${JSON.stringify(join(root, "board.tgz"))}), { status: ${downloadStatus} });
        return real(url, options);
      };`,
    );
    const { text } = await start("up", undefined, "--newest-board");
    const said = text.split("\n").filter((line) => /newest board|Board [\d.]+ is installed/.test(line));
    return { said, runs: readFileSync(join(root, "running-board"), "utf8") };
  };
  expect(await up(500)).toStrictEqual({
    said: ["The newest board was not installed: The board download failed (HTTP 500)."],
    runs: "1.0.0",
  });
  expect(await up(200)).toStrictEqual({ said: ["Board 1.1.0 is installed."], runs: "1.1.0" });
  expect(current()).toBe("1.1.0");
});

test("factory:up takes the newest board option, also after an update", () => {
  const user = home();
  const up = (...options: string[]) =>
    spawnSync(process.execPath, ["deploy/local/factory.ts", "up", ...options], {
      cwd: repository,
      env: { HOME: user, PATH: user },
      encoding: "utf8",
    }).stderr;
  for (const options of [
    ["--newest-board"],
    ["--after-update", "--newest-board"],
    ["--newest-board", "--after-update"],
  ])
    expect(up(...options)).toMatch(/can't start yet/);
  expect(up("--newest-board", "--newest-board")).toMatch(/^Usage: /);
  expect(up("--newest-board", "--other")).toMatch(/^Usage: /);
});

// A failed update must leave the working version selected and no partial install to pick up later.
test("a broken download or incompatible release keeps the previous board", async () => {
  const folder = home();
  const { web, archive, current, publish } = releases(folder);
  const old = archive("1.0.0");
  await publish("1.0.0", old);
  const next = archive("1.1.0");
  await expect(publish("1.1.0", next, false)).rejects.toThrow(/checksum/);
  await expect(publish("1.1.0", archive("1.1.0", { contract: "2.0.0" }))).rejects.toThrow(/contract 2\.0\.0/);
  await expect(publish("1.1.0", old)).rejects.toThrow(/does not match/);
  expect(readdirSync(web).sort()).toStrictEqual(["1.0.0", "current"]);
  expect(startedProgram(folder)).toBe(join(web, "1.0.0/main.js"));
  await publish("1.1.0", next);
  expect(current()).toBe("1.1.0");
  await publish("1.0.0", old);
  expect(current()).toBe("1.0.0");
  await expect(publish("1.1.0", archive("1.1.0", { extra: true }))).rejects.toThrow(/differs/);
  expect(current()).toBe("1.0.0");
});

// A damaged board tells the owner to install it again, so that has to work for the same version.
test("installing again repairs a damaged board", async () => {
  const folder = home();
  const { web, archive, publish } = releases(folder);
  const release = archive("1.0.0");
  await publish("1.0.0", release);
  const installed = join(web, "1.0.0");
  const damage = [
    () => rmSync(join(installed, ".checked")),
    () => writeFileSync(join(installed, "main.js"), "changed"),
    () => writeFileSync(join(installed, "factory-client.json"), "{"),
    // Changed after the installation, so its own words about what it needs count for nothing.
    () =>
      writeFileSync(
        join(installed, "factory-client.json"),
        JSON.stringify({ client: "web", version: "1.0.0", start: 1, contract: "2.0.0", program: "main.js" }),
      ),
  ];
  for (const change of damage) {
    change();
    expect(JSON.stringify(findBoard(folder, {}))).toMatch(/cannot check the installed board, so run/);
    await publish("1.0.0", release);
    expect(startedProgram(folder)).toBe(join(installed, "main.js"));
    expect(readdirSync(web).sort()).toStrictEqual(["1.0.0", "current"]);
  }
});

test("a board for an earlier factory asks for a newer one, and an odd answer from GitHub is said plainly", async () => {
  const folder = home();
  const { archive, publish } = releases(folder);
  await expect(publish("1.0.0", archive("1.0.0", { contract: "0.9.0" }))).rejects.toThrow(
    /so run pnpm factory:board install\.$/,
  );
  await expect(publish("1.0.0", archive("1.0.0", { contract: "2.0.0" }))).rejects.toThrow(/with an earlier version\.$/);
  for (const answer of [null, {}, { tag_name: "v1.0.0" }]) {
    spyOn(globalThis, "fetch").mockImplementation(async () => Response.json(answer));
    await expect(installBoard(folder)).rejects.toThrow(/names no board release/);
  }
});

// Even a release matching GitHub's checksum must not write through links or outside its folder.
test("the installer refuses links and paths outside the release", async () => {
  const { archive, publish, app, web } = releases(home());
  const version = "1.0.0";
  const tar = archive(version);
  symlinkSync("../main.js", join(app, "page/link"));
  await expect(publish(version, archive(version))).rejects.toThrow(/unsafe/);
  // Change the last file name, keeping the header checksum valid.
  const at = tar.indexOf("page/index.html");
  if (!(at > 0 && at % 512 === 0)) expect.unreachable();
  tar.write("../outside.html", at);
  tar.fill(32, at + 148, at + 156);
  const sum = tar.subarray(at, at + 512).reduce((n, byte) => n + byte, 0);
  tar.write(`${sum.toString(8).padStart(6, "0")}\0 `, at + 148);
  await expect(publish(version, tar)).rejects.toThrow(/unsafe/);
  expect(readdirSync(web)).toStrictEqual([]);
});

// Why: a code opens the board. Entered while another program holds the board's address, it is given away.
test("a code comes with a warning as long as the board doesn't run", () => {
  const user = home();
  if (factory("secrets", user).status !== 0) expect.unreachable();
  const app = join(user, "app");
  mkdirSync(app);
  copyFileSync(join(BOARD.FACTORY_BOARD_APP, "factory-client.json"), join(app, "factory-client.json"));
  writeFileSync(join(app, "main.js"), 'console.log("A stand-in code")');
  const code = () => factory("board", user, undefined, { FACTORY_BOARD_APP: app }).stdout;
  const warning = /The board doesn't run now\. Enter the code only once pnpm factory:up has named/;
  expect(code()).toMatch(warning);
  const since = execFileSync("ps", ["-o", "lstart=", "-p", String(process.pid)], { encoding: "utf8" }).trim();
  const runs = (name: string) =>
    writeFileSync(join(user, ".factory/running.json"), JSON.stringify([{ name, pid: process.pid, since }]));
  runs("board");
  const without = code();
  expect(without).toMatch(/A stand-in code\n/);
  expect(without).not.toMatch(warning);
  runs("API");
  expect(code()).toMatch(warning);
});

// Why: the approval secret will lie here, so no other user may read it and the owner has to know the place. The command
// must only name the enrolment: its output is for the owner's eyes alone.
test("the secrets command makes a private folder, prints its place and enrols nothing", () => {
  const user = home();
  const { secrets, logins, runner, data } = places(join(user, ".factory"));
  for (let round = 0; round < 2; round += 1) {
    const { status, stdout } = factory("secrets", user);
    if (status !== 0) expect.unreachable();
    if (!stdout.startsWith(`The secrets folder is ${secrets}\n`)) expect.unreachable();
    expect(stdout).toMatch(/stepup enroll/);
    expect(stdout).not.toMatch(/e-mail|account/);
  }
  for (const path of [secrets, logins, runner, data])
    if ((statSync(path).mode & 0o7777) !== 0o700) expect.unreachable();
  expect(existsSync(join(secrets, "stepup"))).toBe(false);
  expect(existsSync(join(runner, "account"))).toBe(false);

  chmodSync(secrets, 0o755);
  const open = factory("secrets", user);
  if (open.status !== 1) expect.unreachable();
  expect(open.stderr).toMatch(/other users can open .*chmod 700/);
  rmSync(secrets, { recursive: true });
  symlinkSync(logins, secrets);
  expect(factory("secrets", user).stderr).toMatch(/not a link/);

  // A link further up moves the folder just as well.
  const other = home();
  symlinkSync(join(user, ".factory"), join(other, ".factory"));
  rmSync(secrets);
  expect(factory("secrets", other).stderr).toMatch(/not a link/);
});

// Why: an open ticket stays with the build it started on. A new file is new code, so it must not pass for the same build.
test("the build's name changes with every file that Git doesn't ignore, and only then", async () => {
  const folder = home();
  const git = (...args: string[]) =>
    execFileSync("git", ["-C", folder, "-c", "user.name=x", "-c", "user.email=x@example.com", ...args]);
  const write = (name: string, text: string) => writeFileSync(join(folder, name), text);
  const build = async () => (await readBuild(process.env, folder))?.build;
  git("init", "--quiet");
  write(".gitignore", "*.log\n");
  write("code.ts", "1");
  git("add", ".");
  git("-c", "core.hooksPath=/dev/null", "-c", "commit.gpgsign=false", "commit", "--quiet", "-m", "x");

  const clean = await build();
  expect(clean ?? "").toMatch(/^[0-9a-f]{12}$/);
  write("run.log", "ignored");
  expect(await build()).toBe(clean);

  const seen = [clean];
  const isNew = async () => {
    const now = await build();
    expect(now ?? "").toMatch(/^[0-9a-f]{12}-[0-9a-f]{12}$/);
    if (seen.includes(now)) expect.unreachable();
    expect(await build()).toBe(now);
    seen.push(now);
  };
  write("new.ts", "1");
  await isNew();
  write("new.ts", "2");
  await isNew();
  rmSync(join(folder, "new.ts"));
  write("other name.ts", "2");
  await isNew();
  write("code.ts", "2");
  await isNew();
  write("code.ts", "1");
  rmSync(join(folder, "other name.ts"));
  expect(await build()).toBe(clean);
  // A link names what runs, also when it leads nowhere. A file that holds the same words is something else.
  symlinkSync("nowhere", join(folder, "link.ts"));
  await isNew();
  rmSync(join(folder, "link.ts"));
  write("link.ts", "nowhere");
  await isNew();
  chmodSync(join(folder, "link.ts"), 0o755);
  await isNew();
  rmSync(join(folder, "link.ts"));
  // Git lists this name first, and it begins with a space.
  write(" first.ts", "1");
  await isNew();
  write(" first.ts", "2");
  await isNew();
});

function projectLauncher() {
  const user = home();
  writeFileSync(
    join(user, "docker"),
    `#!/bin/sh
test -z "$FACTORY_TOKEN" || exit 1
case "$1" in
  compose) echo '{"services":{"postgres":{"environment":{"POSTGRES_DB":"demo"},"ports":[{"published":5543}]},"temporal":{"ports":[{"published":7233}]},"postgres-bootstrap":{"environment":{}}}}' ;;
  image) touch "$HOME/inspected"; echo "sandbox-base@sha256:${"a".repeat(64)}" ;;
  *) exit 1 ;;
esac`,
    { mode: 0o700 },
  );
  const run = `
    import { places, runProject } from "./deploy/local/factory.ts";
    process.exitCode = await runProject(process.argv.slice(2), places(process.env.HOME), process.env, process.argv[1]);
  `;
  const env = { HOME: user, PATH: `${user}:${process.env.PATH}`, FACTORY_TOKEN: "synthetic", OTHER: "unrelated" };
  const operator = join(user, "operator.mjs");
  return { user, operator, env, args: ["--input-type=module", "--eval", run, operator] };
}

// Reading stored projects must work even when the services or sandbox cannot start.
test("the project launcher needs only the database and login settings", () => {
  const { user, operator, env: caller, args } = projectLauncher();
  writeFileSync(operator, `console.log(JSON.stringify({args: process.argv.slice(2), env: process.env}));`);
  const result = spawnSync(process.execPath, [...args, "inventory"], {
    cwd: repository,
    env: { ...caller, FACTORY_PORT: "invalid" },
    encoding: "utf8",
    timeout: 15_000,
  });
  expect(result.status, result.stderr).toBe(0);
  const { env, args: received } = JSON.parse(result.stdout);
  expect(received).toStrictEqual(["project", "inventory"]);
  if (env.OTHER !== undefined) expect.unreachable();
  if (env.FACTORY_TOKEN !== "synthetic") expect.unreachable();
  expect(existsSync(join(user, "inspected"))).toBe(false);
  expect(env.FACTORY_LOGIN_ROOT).toBe(join(user, "logins"));
  expect(env.FACTORY_SECRETS_ROOT).toBe(join(user, "secrets"));
  expect(
    Object.keys(env)
      .filter((name) => name.startsWith("FACTORY_"))
      .sort(),
  ).toStrictEqual(["FACTORY_LOGIN_ROOT", "FACTORY_SECRETS_ROOT", "FACTORY_TOKEN"]);
  if (env.TEMPORAL_ADDRESS !== undefined) expect.unreachable();
  expect([env.PGHOST, env.PGPORT, env.PGDATABASE]).toStrictEqual(["127.0.0.1", "5543", "demo"]);
});

// Why: an addition that failed on a full disk leaves a longer list of projects, and the next one still has to be withdrawn.
test("the readiness can still change, and also grow, when no new file can be written", () => {
  const folder = home();
  const file = join(folder, "readiness.json");
  const read = () => JSON.parse(readFileSync(file, "utf8"));
  writeReadiness(file, JSON.stringify({ served: ["a"], ready: ["a"] }));
  chmodSync(folder, 0o500);
  try {
    for (const next of [
      { served: ["a", "a longer näme"], ready: [] },
      { served: [], ready: [] },
    ]) {
      writeReadiness(file, JSON.stringify(next));
      expect(read()).toStrictEqual(next);
    }
    expect(() => writeReadiness(file, JSON.stringify("x".repeat(5000)))).toThrow(
      expect.objectContaining({ code: "EACCES" }),
    );
    expect(read()).toStrictEqual({ served: [], ready: [] });
  } finally {
    chmodSync(folder, 0o700);
  }
});

// Why: an unfinished setup without its file holds up updates, and the log sends the owner to this command.
test("the owner can give up an unfinished setup from the launcher", () => {
  const { operator, env, args } = projectLauncher();
  writeFileSync(
    operator,
    `console.log(JSON.stringify({args: process.argv.slice(2), instance: process.env.FACTORY_INSTANCE_ID}));`,
  );
  const result = spawnSync(process.execPath, [...args, "abandon", "a-project"], {
    cwd: repository,
    env,
    encoding: "utf8",
    timeout: 15_000,
  });
  expect(result.status, result.stderr).toBe(0);
  expect(JSON.parse(result.stdout)).toStrictEqual({ args: ["project", "abandon", "a-project"], instance: "local" });
});

// The child must be able to hide input at the terminal. The stand-in asks for a code even though these reads never do.
test("the project launcher forwards the terminal and exit status", () => {
  const { operator, env, args } = projectLauncher();
  const terminal = new URL("../../../apps/api/src/bindings/step-up.ts", import.meta.url);
  writeFileSync(
    operator,
    `import { createProcessTerminal } from "${terminal}";
    const code = await createProcessTerminal().readHidden("One-time approval code: ");
    if (code.length !== 6) throw new Error();
    process.exitCode = 2;`,
  );
  const result = spawnSync("python3", ["apps/cli/tests/approval-pty.py", process.execPath, ...args, "idle"], {
    cwd: repository,
    env,
    input: "937581\n",
    encoding: "utf8",
    timeout: 15_000,
  });
  expect(result.status, result.stderr || result.stdout).toBe(2);
});

// Why: a setting added after the backup of an update would silently go with a rollback.
test("a setting is added only under the start lock or while the factory runs", () => {
  const { user, operator, env, args } = projectLauncher();
  const at = places(user);
  writeFileSync(
    operator,
    `import { DatabaseSync } from "node:sqlite";
    const lock = new DatabaseSync(${JSON.stringify(join(at.home, "start.lock"))}, { timeout: 0 });
    try { lock.exec("BEGIN EXCLUSIVE"); console.log("free"); } catch { console.log("held"); }`,
  );
  const settings = (verb: string, ...more: string[]) =>
    spawnSync(process.execPath, [...args, "settings", verb, crypto.randomUUID(), "policy.protected_paths", ...more], {
      cwd: repository,
      env,
      encoding: "utf8",
      timeout: 15_000,
    });
  if (settings("add", "tools/**").stdout !== "held\n") expect.unreachable();
  if (settings("history").stdout !== "free\n") expect.unreachable();
  const lock = new DatabaseSync(join(at.home, "start.lock"));
  onTestFinished(() => lock.close());
  lock.exec("BEGIN EXCLUSIVE");
  const refused = settings("add", "tools/**");
  expect(refused.status).not.toBe(0);
  if (refused.stdout !== "") expect.unreachable();
  expect(refused.stderr).toMatch(/started, updated or backed up\. Nothing was changed/);
  // The launcher itself holds the lock, and its API is up.
  const since = execFileSync("ps", ["-o", "lstart=", "-p", String(process.pid)], { encoding: "utf8" }).trim();
  writeFileSync(at.running, JSON.stringify([{ name: "API", pid: process.pid, since }]));
  if (settings("add", "tools/**").stdout !== "held\n") expect.unreachable();
});

test("the owner allows questions with the project and the revision alone", () => {
  const { user, operator, env, args } = projectLauncher();
  writeFileSync(operator, `console.log(JSON.stringify({args: process.argv.slice(2), env: process.env}));`);
  const file = join(user, "project.yaml");
  writeFileSync(file, reviewWithCodex(), { mode: 0o600 });
  const settings = (...rest: string[]) =>
    spawnSync(process.execPath, [...args, "settings", ...rest], {
      cwd: repository,
      env,
      encoding: "utf8",
      timeout: 15_000,
    });
  const projectId = /^projectId: (.+)$/m.exec(reviewWithCodex())?.[1] ?? expect.unreachable();
  const stranger = settings("allow-questions", crypto.randomUUID(), "7");
  if (stranger.stdout !== "") expect.unreachable();
  expect(stranger.stderr).toMatch(/No project file names/);
  const digest = `sha256:${"a".repeat(64)}`;
  for (const command of [
    ["allow-questions", projectId, "7", "--yes", digest],
    ["add", projectId, "policy.protected_paths", "tools/**", "--command-id", "retry", "--yes", digest],
    ["explain", projectId, "policy.hard_deny"],
  ]) {
    const { stdout, stderr } = settings(...command);
    if (!stdout) expect.unreachable(stderr);
    const received = JSON.parse(stdout);
    expect(received.args).toStrictEqual(["project", "settings", ...command]);
    if (received.env.FACTORY_PROJECT_FILE !== file) expect.unreachable();
    expect(received.env.FACTORY_DATA_ROOT).toBe(join(user, "data"));
  }
});

// Explain needs the exact defaults used at setup. A missing image must never hide project history.
test("settings explain and add receive the setup image and data root", () => {
  const { user, operator, env, args } = projectLauncher();
  writeFileSync(operator, `console.log(JSON.stringify({args: process.argv.slice(2), env: process.env}));`);
  for (const verb of ["history", "explain", "add"]) {
    const command = ["settings", verb, crypto.randomUUID(), "policy.protected_paths"];
    if (verb === "add") command.push("tools/**", "--command-id", "retry");
    const { status, stderr, stdout } = spawnSync(process.execPath, [...args, ...command], {
      cwd: repository,
      env,
      encoding: "utf8",
      timeout: 15_000,
    });
    expect(status, stderr).toBe(0);
    const received = JSON.parse(stdout);
    expect(received.args).toStrictEqual(["project", ...command]);
    expect(existsSync(join(user, "inspected"))).toBe(verb !== "history");
    expect(received.env.FACTORY_DATA_ROOT).toBe(verb !== "history" ? join(user, "data") : undefined);
    expect(received.env.FACTORY_SANDBOX_IMAGE).toBe(
      verb !== "history" ? `sandbox-base@sha256:${"a".repeat(64)}` : undefined,
    );
  }
});
