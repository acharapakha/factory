// The factory's start and stop, with small programs in place of the real ones and private folders in a temporary home.

import { afterEach, beforeEach, describe, expect, it, jest, mock, spyOn } from "bun:test";
import { createHash } from "node:crypto";
import { EventEmitter } from "node:events";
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
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PassThrough } from "node:stream";
import { gzipSync } from "node:zlib";
import { standInFor } from "@acharapakha/factory-testkit-processes";
import { operator, operatorError } from "../../../apps/api/src/bindings/logins.ts";
import { projectCommand, setupMessage } from "../../../apps/api/src/bindings/projects.ts";
import { parseHostSettings, parseRunnerConfig } from "../../../apps/runner/src/bindings/runner.ts";
import { machineDefaults, parseProjectFile } from "../../../packages/features/projects/src/api/index.ts";
import { acceptOwn, addOwn, findOwnConnector } from "../../../packages/platform/own/src/index.ts";
import { git as ownGit } from "../../../packages/platform/own/tests/repository.ts";
import { loadPacks } from "../../../packages/platform/packs/src/index.ts";
import { findBoard, installBoard, installNewestBoard } from "../board.ts";
import { readBuild } from "../build.ts";
import { askResult } from "../command.ts";
import {
  boardCommand,
  type Machine,
  makeSecrets,
  onlyStart,
  places,
  plan,
  prepare,
  previousStart,
  readProject,
  readStack,
  restartEnvironment,
  runProject,
  type StartSystem,
  stackState,
  startLogins,
  writeReadiness,
} from "../factory.ts";
import { inventoryBlockers } from "../maintenance.ts";
import { type Program, type Projects, type Supervision, type SupervisorSystem, supervise } from "../supervisor.ts";
import { compose } from "./compose.ts";
import { cleanHomes } from "./home.ts";
import { releases, webRequests } from "./releases.ts";
import { offline, startCommand } from "./start-command.ts";
import { startMachine } from "./start-machine.ts";

const testCleanups: (() => unknown)[] = [];
function registerTestCleanup(cleanup: () => unknown): void {
  testCleanups.push(cleanup);
}

const repository = realpathSync(join(import.meta.dirname, "../../.."));
/** The checkout has no board of its own. */
const BOARD = { FACTORY_BOARD_APP: "" };
let contractFile: string;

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
  platform: "linux",
};

function home(): string {
  const path = realpathSync(mkdtempSync(join(tmpdir(), "factory-home-")));
  registerTestCleanup(() => rmSync(path, { recursive: true, force: true }));
  return path;
}
const testSystem: StartSystem = {
  ...offline,
  nodeVersion: "26",
  async checkProject(at, { file }, env) {
    try {
      await projectCommand(["check", file], { ...env, FACTORY_OWN_ROOT: join(at.home, "own") });
      return [];
    } catch (error) {
      return [`${file} can't be used. ${setupMessage(error)}`];
    }
  },
  firstProject: async () => "Create project.yaml.",
};
function factory(
  command: string,
  HOME: string,
  PATH = process.env.PATH ?? "",
  more: Record<string, string> = {},
  system = testSystem,
) {
  return startCommand(command.split(" "), { HOME, PATH, ...more }, system);
}
/** The file that a start of the board runs. */
function startedProgram(home: string) {
  const board = findBoard(home, {}, contractFile);
  return "program" in board ? realpathSync(board.program) : board.problem;
}
type Behavior = (child: Child) => void;

class Child extends EventEmitter {
  readonly stdin = new PassThrough();
  readonly stdout = new PassThrough();
  readonly stderr = new PassThrough();
  exitCode: number | null = null;
  ended = false;
  started = false;
  stop: Behavior = (child) => child.exit(0);

  readonly pid: number;
  constructor(pid: number) {
    super();
    this.pid = pid;
  }

  exit(code: number | null, signal?: NodeJS.Signals) {
    if (this.ended) return;
    this.ended = true;
    this.exitCode = code;
    this.emit("exit", code, signal);
    this.emit("close");
  }
}

const children = new Map<number, Child>();
const fileFailures = new Map<string, () => void>();
let pid = 0;
const alive = (id: number) => !children.get(id)?.ended;
const kill = (id: number) => children.get(id)?.exit(null, "SIGKILL");
const note = (log: string, text: string) => writeFileSync(log, `${text}\n`, { flag: "a" });
const trigger = (file: string) => {
  writeFileSync(file, "");
  fileFailures.get(file)?.();
};
const behavior = new Map<string, Behavior>();
function command(run: Behavior): readonly [string] {
  const name = `stand-in-${behavior.size}`;
  behavior.set(name, run);
  return [name];
}
const lasting = (name: string, log: string, more?: Behavior): Program => ({
  ...step(name, (child) => {
    note(log, `start ${name}`);
    child.stop = () => {
      note(log, `stop ${name}`);
      child.exit(0);
    };
    more?.(child);
    if (!child.ended) child.stdout.write("ready\n");
  }),
  ready: /^ready$/,
});
const failsOnce =
  (file: string, reason = "lost"): Behavior =>
  (child) => {
    const fail = () => {
      if (reason) child.stderr.write(`${reason}\n`);
      child.exit(4);
    };
    if (existsSync(file)) queueMicrotask(fail);
    else fileFailures.set(file, fail);
  };
const step = (name: string, run?: Behavior, undo?: Behavior): Program => ({
  name,
  cwd: tmpdir(),
  env: {},
  command: command((child) => {
    run?.(child);
    if (!run || undo) child.exit(0);
  }),
  ...(undo && {
    undo: command((child) => {
      undo(child);
      child.exit(0);
    }),
  }),
});
const exitsBeforeItsLine = (name: string, exitCode: number): Program => ({
  ...step(name, (child) => {
    child.exit(exitCode);
    child.stdout.write("ready\n");
  }),
  ready: /^ready$/,
});

async function run(programs: (log: string) => Supervision["programs"], more: Partial<Supervision> = {}) {
  const log = join(home(), "log");
  const reported: string[] = [];
  const pids = new Set<number>();
  const stop = new AbortController();
  const { running: onRunning, ...rest } = more;
  const system: SupervisorSystem = {
    start(program) {
      const child = new Child(++pid);
      children.set(child.pid, child);
      child.stdin.once("data", () => {
        child.started = true;
        const start = behavior.get(program.command[0]);
        if (start) start(child);
        else child.exit(127);
      });
      return child;
    },
    send(handle, signal) {
      const child = handle.pid === undefined ? undefined : children.get(handle.pid);
      if (!child || child.ended) return;
      if (signal === "SIGKILL" || !child.started) child.exit(null, signal);
      else child.stop(child);
    },
    timer(ms) {
      const deadline = Promise.withResolvers<"late">();
      // Leave long retries pending. Short deadlines yield to readiness and teardown microtasks.
      let handle =
        ms < 2000
          ? setImmediate(() => {
              if (more.againAfterMs?.includes(ms)) handle = setImmediate(() => deadline.resolve("late"));
              else deadline.resolve("late");
            })
          : undefined;
      return {
        done: deadline.promise,
        clear: () => {
          if (handle) clearImmediate(handle);
        },
      };
    },
  };
  const result = await supervise(
    {
      programs: programs(log),
      signal: stop.signal,
      report: (line) => reported.push(line),
      running: async (all) => {
        for (const { pid } of all) pids.add(pid);
        await onRunning?.(all);
      },
      onReady: () => stop.abort(),
      ...rest,
    },
    system,
  ).then(
    () => "stopped",
    (error: Error) => error.message,
  );
  expect([...pids].filter(alive), "a program is still running").toStrictEqual([]);
  return {
    result,
    reported,
    pids: [...pids],
    noted: existsSync(log) ? readFileSync(log, "utf8").trim().split("\n") : [],
  };
}

async function bounded<T>(answer: Promise<T>, what: string): Promise<T> {
  const deadline = Promise.withResolvers<never>();
  using _timer = setTimeout(() => deadline.reject(new Error(`Timed out waiting for ${what}`)), 30_000);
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
  lasting(name, log, (child) => {
    child.stop = () =>
      setImmediate(() => {
        note(log, `stop ${name}`);
        child.exit(0);
      });
  });
const both = (id: string) => ({
  is: "ready",
  lines: [
    { name: `worker-${id}`, line: "ready" },
    { name: `runner-${id}`, line: "ready" },
  ],
});

const config = JSON.stringify(compose());
const secretNames = /PASSWORD|SECRET|TOKEN|LOGIN|PG|DOCKER_HOST|COMPOSE/;

const reviewWithCodex = () =>
  readFileSync(join(repository, "deploy/local/project.example.yaml"), "utf8")
    .replace(/^# (provider|profileId|model|effort): /gm, "$1: ")
    .replace("<uuid>", PROJECT)
    .replace(/<[^>]*>/g, "example")
    .replace("profileId: main", `"profileId": ${"a".repeat(64)}`)
    .replace("ticket_without_validation", "ticket_with_review")
    .concat("\nprofiles:\n  second: { provider: codex, model: test, effort: low, modelClass: review }\n");

async function launchMachine(site: ReturnType<typeof startMachine>, options: string[] = [], through = "API") {
  const { env, system } = site;
  const seen: Program[] = [];
  const stop = new AbortController();
  const run = system.run ?? expect.unreachable();
  const result = await startCommand(["up", ...options], env, {
    ...system,
    boardContractFile: contractFile,
    run: async (name, args, settings, raw) => {
      if (args[1] !== "login") return run(name, args, settings, raw);
      let text = "";
      await operator(args.slice(1), {
        env: settings,
        write: (line) => {
          text += line;
        },
      });
      return text.trim();
    },
    inventory: async () => new Map(),
    refreshModels: async () => ({ kept: {} }),
    storage: async () => [],
    signal: stop.signal,
    supervisor: {
      start(program) {
        const child = new Child(++pid);
        child.stdin.once("data", () => {
          seen.push(program);
          if (program.name === through) stop.abort();
          else if (program.name === "API") child.stdout.write("Listening on loopback\n");
          else child.exit(0);
        });
        return child;
      },
      send(child) {
        if (child instanceof Child) child.exit(0);
      },
      timer: () => ({ done: new Promise(() => {}), clear() {} }),
    },
  });
  return { ...result, seen };
}

function projectLauncher() {
  const user = home();
  const env = { HOME: user, PATH: user, FACTORY_TOKEN: "synthetic", OTHER: "unrelated" };
  const at = places(user);
  let launch: NonNullable<NonNullable<Parameters<typeof runProject>[5]>["launch"]>;
  const call = async (...args: string[]) => {
    let received: { args: string[]; env: NodeJS.ProcessEnv; stdio: "inherit" } | undefined;
    const status = await runProject(args, at, env, "operator", undefined, {
      run: async (file, args, settings) => {
        expect([file, ...args]).toStrictEqual(["docker", "compose", "config", "--format", "json"]);
        expect(settings.FACTORY_TOKEN).toBeUndefined();
        expect(settings.OTHER).toBe(env.OTHER);
        return JSON.stringify({
          services: {
            postgres: { environment: { POSTGRES_DB: "demo" }, ports: [{ published: 5543 }] },
            temporal: { ports: [{ published: 7233 }] },
            "postgres-bootstrap": { environment: {} },
          },
        });
      },
      image: async () => {
        writeFileSync(join(user, "inspected"), "");
        return { image: `sandbox-base@sha256:${"a".repeat(64)}` };
      },
      processes: { startOf: async () => "earlier", commandStart: async () => undefined, exists: () => true },
      launch(file, args, options) {
        received = { args: args.slice(1), ...options };
        return launch?.(file, args, options) ?? { status: 0 };
      },
    });
    return { status, ...received };
  };
  return {
    user,
    at,
    env,
    call,
    setLaunch: (next: typeof launch) => {
      launch = next;
    },
  };
}

describe("factory", () => {
  afterEach(async () => {
    try {
      await cleanHomes();
    } finally {
      mock.restore();
      jest.useRealTimers();
      children.clear();
      behavior.clear();
      fileFailures.clear();
    }
  });

  beforeEach(() => {
    BOARD.FACTORY_BOARD_APP = home();
    contractFile = join(BOARD.FACTORY_BOARD_APP, "client-release.json");
    copyFileSync(join(repository, "packages/contracts/client-release.json"), contractFile);
    for (const file of ["factory-client.json", "main.js"])
      copyFileSync(join(repository, "scripts/stand-in-board", file), join(BOARD.FACTORY_BOARD_APP, file));
  });

  // Why: the worker needs the migrated database, and a stop in the wrong order takes the database from under it.
  it("programs start one after another and stop in the opposite order, with the steps taken back last", async () => {
    const { result, noted } = await run((log) => [
      step(
        "stack",
        () => note(log, "stack up"),
        () => note(log, "stack down"),
      ),
      lasting("api", log),
      lasting("worker", log),
    ]);
    if (result !== "stopped") expect.unreachable();
    expect(noted).toStrictEqual(["stack up", "start api", "start worker", "stop worker", "stop api", "stack down"]);
  });

  // Why: without the worker the owner can still see and cancel tickets. Ending everything would take that away, too.
  it("a program that has nothing to serve sits out, and only one that may do so", async () => {
    let without: string | undefined;
    const programs = (maySitOut: boolean) => (log: string) => [
      lasting("api", log),
      { ...lasting("worker", log, (child) => child.exit(75)), maySitOut },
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
  it("startup continues past opt-outs and later stages receive the readiness lines", async () => {
    let log: string;
    const { result, noted, reported } = await run(
      (file) => {
        log = file;
        const optOut = (name: string): Program => ({
          ...lasting(name, log, (child) => child.exit(75)),
          maySitOut: "continue",
        });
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
                ...lasting("runner", log, (child) => child.stderr.write("ready for worker-b\n")),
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
  it("exit 75 after readiness fails supervision even if the readiness line comes late", async () => {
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
  it("a timeout still fails startup when the stopped worker exits 75", async () => {
    const { result, noted } = await run((log) => [
      {
        ...lasting("worker", log, (child) => {
          child.stop = () => {
            note(log, "exit 75");
            child.exit(75);
          };
        }),
        maySitOut: "continue",
        ready: /^never$/,
        withinMs: 300,
      },
      lasting("runner", log),
    ]);
    if (result !== "worker was not ready in 0.3 s") expect.unreachable();
    expect(noted).toStrictEqual(["start worker", "exit 75"]);
  });

  it("a project timeout stops its partner and allows the next project to start", async () => {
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
  it("a throwing stage runs the stopping hook and tears down earlier programs", async () => {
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
  it("a throwing stopping hook preserves the startup failure", async () => {
    const { result, noted, reported } = await run(
      (log) => [lasting("api", log), step("worker", (child) => child.exit(2))],
      {
        onStopping: () => {
          throw new Error("could not clear readiness");
        },
      },
    );
    if (result !== "worker ended with exit code 2") expect.unreachable();
    if (!reported.includes("onStopping failed: could not clear readiness")) expect.unreachable();
    expect(noted).toStrictEqual(["start api", "stop api"]);
  });

  // Why: clearing readiness can take time, and programs must still be up until it finishes.
  it("teardown waits for an asynchronous stopping hook", async () => {
    const events: string[] = [];
    const { result } = await run((log) => [lasting("api", log)], {
      report: (line) => {
        if (line === "Stopping api") events.push(line);
      },
      onStopping: async () => {
        await Promise.resolve();
        events.push("cleared readiness");
      },
    });
    if (result !== "stopped") expect.unreachable();
    expect(events).toStrictEqual(["cleared readiness", "Stopping api"]);
  });

  // Why: a stop received while recording a PID takes precedence over a startup result waiting to be handled.
  // Why: a program that isn't on record yet would be left behind if this process died now. So it may do nothing before.
  it("a program runs only once its PID is on record, and never if everything stops before that", async () => {
    const stop = new AbortController();
    const { result, noted } = await run((log) => [lasting("api", log), lasting("worker", log)], {
      signal: stop.signal,
      running: async (all) => {
        if (!all.some(({ name }) => name === "worker")) return;
        await Promise.resolve();
        stop.abort();
      },
      onReady: () => expect.unreachable("published readiness after stopping"),
    });
    if (result !== "stopped") expect.unreachable();
    expect(noted).toStrictEqual(["start api", "stop api"]);
  });

  // Why: the shell that holds a program may live a while longer. It must not get the word to start it in that time.
  for (const more of [{}, { aside: "Start everything again." }])
    it(`a program ${"aside" in more ? "that the others don't need " : ""}is never let go once everything stops`, async () => {
      const stop = new AbortController();
      const { result, noted } = await run((log) => [lasting("api", log), { ...lasting("board", log), ...more }], {
        signal: stop.signal,
        running: (all) => {
          if (all.some(({ name }) => name === "board")) stop.abort();
        },
        // Long enough for the program to start and say so, if it could.
        onStopping: async () => {
          await Promise.resolve();
        },
      });
      if (result !== "stopped") expect.unreachable();
      expect(noted).toStrictEqual(["start api", "stop api"]);
    });

  // Why: a stop during planning must prevent the programs the stage just returned from starting.
  it("stopping inside a stage skips its returned programs", async () => {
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
  it("an aside does not start again during teardown after a readiness timeout", async () => {
    const reported: string[] = [];
    const { result } = await run(
      (log) => [
        { ...step("board", (child) => child.exit(1)), aside: "Start everything again." },
        {
          ...lasting("worker", log, (child) => {
            child.stop = () => child.stdout.write("stopping\n");
          }),
          ready: /^never$/,
          withinMs: 1,
        },
      ],
      {
        againAfterMs: [10],
        stopWithinMs: 100,
        report: (line) => {
          reported.push(line);
        },
      },
    );
    if (result !== "worker was not ready in 0.001 s") expect.unreachable();
    if (!reported.includes("[worker] stopping")) expect.unreachable();
    if (reported.includes("Starting board again")) expect.unreachable();
  });

  // A missing report must fail the action so its cleanup can stop the programs.
  it("a missing report ends the wait and stops supervision", async () => {
    jest.useFakeTimers();
    await expect(
      serving(async (_projects, { said }) => {
        const missing = said("never reported");
        jest.advanceTimersByTime(30_000);
        await missing;
      }),
    ).rejects.toThrow(/Timed out/);
  });

  // Recovery needs both programs even while the runner is handling its stop signal.
  it("a new PID record includes the project still stopping", async () => {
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

  it("a worker that ended before its readiness line came cannot make the factory ready", async () => {
    const worker = exitsBeforeItsLine("worker-b", 4);
    const { result } = await run(() => [worker]);
    if (result !== "worker-b ended with exit code 4") expect.unreachable();
  });

  it("a worker that ended before its readiness line came cannot start its runner or make its project ready", async () => {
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

  it("ending a starting project from its own running callback is refused", async () => {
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

  it("ending a project from a starting report prevents the spawn", async () => {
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

  it("an empty project name is rejected before it can affect other programs", async () => {
    await serving(async (projects, { log }) => {
      await expect(projects.start("", pair(log, "b"))).rejects.toThrow(/project name/i);
      await expect(projects.end("")).rejects.toThrow(/project name/i);
    });
  });

  // Even without programs, ending an accepted start must agree with the start's answer.
  it("ending at the readiness decision cannot cancel a start that returns ready", async () => {
    await serving(async (projects) => {
      const started = projects.start("b", []);
      await Promise.resolve();
      const ended = await projects.end("b");
      expect((await started).is).toBe(ended ? "failed" : "ready");
    });
  });

  it("ending a ready project during shutdown waits for its programs", async () => {
    await serving(async (projects, { log, stop }) => {
      const onExit = mock();
      await projects.start("b", [{ ...lasting("worker-b", log), onExit }]);
      stop();
      expect(await projects.end("b")).toBe(false);
      expect(onExit.mock.calls.length).toBe(1);
    });
  });

  it("the stopping hook can wait for a ready project to end", async () => {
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

  it("a restart waits for the partner being stopped by the project failure callback", async () => {
    let projects: Projects;
    let worker = 0;
    const onExit = mock();
    const { result } = await serving(
      async (current, { log, said }) => {
        projects = current;
        const runner = { ...slow("runner-b", log), onExit };
        expect<unknown>(await current.start("b", [lasting("worker-b", log), runner])).toStrictEqual(both("b"));
        if (!(worker > 0)) expect.unreachable();
        kill(worker);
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
  it("a project added while the factory runs fails alone and starts again once its old programs are gone", async () => {
    const failed = Promise.withResolvers<string>();
    const { result, noted, reported } = await serving(
      async (projects, { log }) => {
        const dies = join(home(), "die");
        const worker = lasting("worker-b", log, failsOnce(dies, ""));
        expect<unknown>(await projects.start("b", [worker, slow("runner-b", log)])).toStrictEqual(both("b"));
        trigger(dies);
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
  it("a project that can't start is taken back with the reason, and the others go on", async () => {
    let unwritable = false;
    const { result, noted } = await serving(
      async (projects, { log }) => {
        const start = async (last: Program) => projects.start("b", [lasting("worker-b", log), last]);
        const optsOut: Program = { ...lasting("runner-b", log, (child) => child.exit(75)), maySitOut: "continue" };
        expect(await start(optsOut)).toStrictEqual({ is: "failed", reason: "runner-b ended with exit code 75" });
        expect(await start({ ...slow("slow runner", log), ready: /^never$/, withinMs: 300 })).toStrictEqual({
          is: "failed",
          reason: "slow runner was not ready in 0.3 s",
        });
        unwritable = true;
        expect(await start(lasting("runner-b", log))).toStrictEqual({ is: "failed", reason: "could not save the ID" });
        unwritable = false;
        await expect(start({ ...step("runner-b"), aside: "Start it again." })).rejects.toThrow(/can't be an aside/);
        writeFileSync(log, "all failed\n", { flag: "a" });
        expect<unknown>(await projects.start("b", pair(log, "b"))).toStrictEqual(both("b"));
      },
      {
        onProjectFailure: () => expect.unreachable("asked about a project that never served"),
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
  });

  // Why: setup has to end before the project's file is saved, so it runs alone and leaves the project free to start.
  it("one project ends and starts again beside another, also after a start of steps only", async () => {
    let restart: () => void;
    const { result, noted } = await serving(
      async (projects, { log }) => {
        expect(await projects.start("b", [step("setup")])).toStrictEqual({ is: "ready", lines: [] });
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
  it("a stop while a project starts ends its programs first, in the opposite order", async () => {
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
  it("a required program that ends while a project starts still ends everything", async () => {
    let api = 0;
    const { result, noted } = await serving(
      async (projects, { log, said }) => {
        const started = projects.start("b", [never("runner-b", log)]);
        await said("[runner-b] ready");
        kill(api);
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

  // Why: a second start would run a project's worker twice. An owner who ends a project must not wait for its start,
  // and a start that hangs must not hold up the other projects.
  it("a project that hangs in its start can be ended, and another one starts meanwhile", async () => {
    const { result, reported } = await serving(async (projects, { log, said }) => {
      const started = projects.start("b", [lasting("worker-b", log), never("runner-b", log)]);
      expect(await projects.start("b", pair(log, "b"))).toStrictEqual({ is: "refused", because: "running" });
      await said("[runner-b] ready");
      expect<unknown>(await projects.start("c", pair(log, "c"))).toStrictEqual(both("c"));
      expect(await projects.end("b")).toBe(true);
      expect(await started).toStrictEqual({ is: "failed", reason: "The project was ended." });
      expect(await projects.start("c", pair(log, "c"))).toStrictEqual({ is: "refused", because: "running" });
    });
    if (result !== "stopped") expect.unreachable();
    if (reported.filter((line) => line === "Starting worker-c").length !== 1) expect.unreachable();
  });

  // Why: a factory of which one part is gone looks alive and does nothing, so it must stop and say which part it was.
  it("a program that fails or ends by itself stops the others and is named", async () => {
    const broken = await run((log) => [lasting("api", log), step("migration", (child) => child.exit(3))]);
    if (broken.result !== "migration ended with exit code 3") expect.unreachable();
    expect(broken.noted).toStrictEqual(["start api", "stop api"]);

    const started = join(home(), "started");
    const lost = await run((log) => [lasting("api", log), lasting("worker", log, failsOnce(started))], {
      onReady: () => trigger(started),
    });
    if (lost.result !== "worker ended with exit code 4: lost") expect.unreachable();
    expect(lost.noted).toStrictEqual(["start api", "start worker", "stop api"]);

    const absent = await run(() => [{ ...step("proxy"), command: [join(tmpdir(), "no-such-program")] }]);
    expect(absent.result).toMatch(/^proxy could not start: /);
    const slow = await run((log) => [{ ...lasting("api", log), ready: /^never$/, withinMs: 300 }]);
    if (slow.result !== "api was not ready in 0.3 s") expect.unreachable();
  });

  // Why: a page that only shows things may never end a ticket. The owner has to hear that it is gone, once and with the
  // way to get it back, and a stop still has to find all that runs.
  it("a program that the others don't need can fail or end, and the others go on", async () => {
    const back = "Start all of it again.";
    const aside = (log: string, more?: Behavior): Program => ({ ...lasting("board", log, more), aside: back });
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
        trigger(started);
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
    await run((log) => [aside(log, (child) => setImmediate(() => child.exit(null, "SIGKILL")))], killed.more);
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
        (log) => [{ ...aside(log), ...change }, lasting("worker", log)],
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
    const once: Behavior = (child) => {
      if (!existsSync(mark)) {
        writeFileSync(mark, "");
        child.exit(4);
      }
    };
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
    const ended = await run((log) => [aside(log, (child) => child.exit(4)), lasting("api", log, dies)], {
      ...other.more,
      againAfterMs: [60_000],
    });
    if (ended.result !== "api ended with exit code 4: lost") expect.unreachable();
  });

  // Why: Node prints an error as its message, then the stack and an object. The owner once read only "exit code 1: }".
  it("a program that ends with a printed error is reported with its message", async () => {
    for (const output of ["Error: address in use\n", "Error: address in use\n  at main\n  {\n}\n"]) {
      const { result } = await run(() => [
        step("API", (child) => {
          child.stderr.write(output);
          child.exit(1);
        }),
      ]);
      if (result !== "API ended with exit code 1: Error: address in use") expect.unreachable();
    }
  });

  // Why: a warning after the error, or an empty or indented first line, took the place of the reason.
  it("a warning, an empty line or an indentation doesn't hide why a program ended", async () => {
    for (const output of [
      "no database\n(node:1) Warning: old\n",
      "   \n  no database\n",
      "  at start\nno database\n  at end\n",
    ]) {
      const { result } = await run(() => [
        step("API", (child) => {
          child.stderr.write(output);
          child.exit(1);
        }),
      ]);
      expect(result).toBe("API ended with exit code 1: no database");
    }
  });

  // Why: after a crash in the middle of a start, only this record says what was left running.
  it("a program is recorded before it is ready", async () => {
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
  it("a program whose ID can't be recorded is stopped with the others", async () => {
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

  const download = {
    HTTP_PROXY: "canary",
    HTTPS_PROXY: "canary",
    NO_PROXY: "canary",
    http_proxy: "canary",
    https_proxy: "canary",
    no_proxy: "canary",
    NODE_USE_ENV_PROXY: "1",
    NODE_EXTRA_CA_CERTS: "canary",
    NODE_USE_SYSTEM_CA: "1",
  };

  it("only a lasting launcher replaces its environment, once, keeping stack and download settings", async () => {
    const example = readFileSync(new URL("../.env.example", import.meta.url), "utf8");
    const stack: NodeJS.ProcessEnv = {};
    for (const [, name, value] of example.matchAll(/^(?:# )?([A-Z_]+)=(.*)$/gm)) if (name) stack[name] = value;
    const settings = {
      ...stack,
      ...download,
      GH_CONFIG_DIR: "/gh",
      XDG_CONFIG_HOME: "/config",
      SSH_AUTH_SOCK: "/agent.sock",
      FACTORY_HOME: "/factory",
      FACTORY_PORT: "18090",
      FACTORY_ALLOWED_HOSTS: "example.org",
      FACTORY_BOARD_APP: "/board",
      FACTORY_CODEX_PROGRAM: "/codex",
      FACTORY_AGY_PROGRAM: "/agy",
      FACTORY_LINEAR_PLUGIN: "/plugin",
      FACTORY_SANDBOX_IMAGE: machine.image,
      FACTORY_TELEMETRY: "true",
      DOCKER_CONTEXT: "local",
      LC_ALL: "C",
    };
    const caller = { ...settings, FACTORY_TOKEN: "private", NODE_OPTIONS: "private", OTHER: "private" };
    const unused = async () => expect.unreachable();
    for (const command of ["up", "resume"]) {
      const clean = await restartEnvironment(command, caller, unused);
      expect(clean).toStrictEqual({ ...settings, FACTORY_ENV_FILTERED: String(process.pid) });
      // Whatever the system adds to the new process, it is not restarted again.
      expect(await restartEnvironment(command, { ...clean, __CF_USER_TEXT_ENCODING: "0x1F5" }, unused)).toBeUndefined();
      // A mark that someone else left behind lets nothing through.
      expect(await restartEnvironment(command, { ...caller, FACTORY_ENV_FILTERED: "1" }, unused)).toStrictEqual(clean);
    }
    expect(await restartEnvironment("project", caller, unused)).toBeUndefined();
  });

  it("pins the project that Compose resolves from exported variables before filtering them", async () => {
    const caller = { BRANCH: "blue", FACTORY_TEST_STAND_INS: "private" };
    for (const command of ["up", "resume"]) {
      const clean = await restartEnvironment(command, caller, async (file, args, env) => {
        expect([file, ...args]).toEqual(["docker", "compose", "config", "--format", "json"]);
        expect(env).toEqual(caller);
        return JSON.stringify({ name: env.BRANCH ?? "default" });
      });
      expect(clean).toEqual({
        COMPOSE_PROJECT_NAME: "blue",
        FACTORY_TEST_STAND_INS: "",
        FACTORY_ENV_FILTERED: String(process.pid),
      });
      await expect(restartEnvironment(command, caller, async () => undefined)).rejects.toThrow("Compose project");
    }
  });

  // Why: a password that reaches the runner reaches a program that a model steers, and an address other than loopback
  // opens the factory to the network.
  it("the runner gets no secret, every address is loopback and no port is used twice", () => {
    const caller = {
      HOME: "/home/x",
      PATH: "/bin",
      GITHUB_TOKEN: "canary",
      DOCKER_HOST: "unix:///d",
      LC_TIME: "C",
      COMPOSE_PROJECT_NAME: "blue",
      COMPOSE_FILE: "compose.yaml:overlay.yaml",
      POSTGRES_PASSWORD: "stack-only",
      ...download,
      FACTORY_TOKEN: "canary",
      FACTORY_UNRELATED: "canary",
      COMPOSE_UNRELATED: "canary",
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
      board: findBoard("/", BOARD, contractFile),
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
    expect(programs.flatMap(({ name, maySitOut }) => (maySitOut ? [name] : []))).toStrictEqual(["runner"]);
    for (const { name, env, command } of programs) {
      const local = name === "local stack";
      expect(env.LC_TIME).toBe("C");
      expect(env.DOCKER_HOST).toBe(local || name === "proxy" ? caller.DOCKER_HOST : undefined);
      expect(env.COMPOSE_PROJECT_NAME).toBe(local ? caller.COMPOSE_PROJECT_NAME : undefined);
      expect(env.COMPOSE_FILE).toBe(local ? caller.COMPOSE_FILE : undefined);
      expect(env.POSTGRES_PASSWORD).toBe(local ? caller.POSTGRES_PASSWORD : undefined);
      for (const key of Object.keys(download)) expect(env[key]).toBeUndefined();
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
    expect(board.FACTORY_TOKEN).toBe("board-login");
    const ports = [api.FACTORY_API_PORT, api.FACTORY_MCP_PORT, api.FACTORY_RUNNER_PORT, board.FACTORY_BOARD_PORT];
    expect(new Set([...used, ...ports]).size).toBe(new Set(used).size + 4);
    expect(board.FACTORY_API_URL).toBe(`http://127.0.0.1:${api.FACTORY_API_PORT}`);
    expect(runner.FACTORY_MCP_URL).toBe(`http://127.0.0.1:${api.FACTORY_MCP_PORT}/mcp/v1`);
    expect(runner.FACTORY_RUNNER_URL).toBe(`http://127.0.0.1:${api.FACTORY_RUNNER_PORT}`);
    const worker = programs.find(({ name }) => name === "worker")?.env ?? {};
    expect(worker.FACTORY_RUNNER_URL).toBe(runner.FACTORY_RUNNER_URL);
  });

  // Only the stack chooses the port. An ambient exporter URL must not redirect traces.
  it("runner traces are opt-in and go to the published loopback HTTP port", () => {
    const bin = home();
    writeFileSync(join(bin, "claude"), "");
    const services = JSON.parse(config).services;
    services.jaeger.ports = [
      { target: 4317, published: "14317" },
      { target: 4318, published: "14318" },
    ];
    const stack = readStack(JSON.stringify({ services }));
    expect(stack.published).toEqual(expect.arrayContaining([14317, 14318]));
    // A running stack may have other ports than the settings now say, and a port may be left to the system.
    services.jaeger.ports.push({ target: 16686, published: "0" });
    const publishers = [{ PublishedPort: 0 }, { PublishedPort: 50000 }];
    const { published } = readStack(JSON.stringify({ services }), `${JSON.stringify({ Publishers: publishers })}\n`);
    expect(published).toEqual(expect.arrayContaining([0, 50000]));
    expect(published?.filter((port) => port === 0)).toHaveLength(1);
    // A project whose work runs on this machine is refused for either of them.
    services.jaeger.ports.pop();
    const onMachine = { ...machine, project: { ...machine.project, environment: { run: "machine" as const } } };
    const up = (running = "") =>
      plan(
        places("/home/x/.factory"),
        readStack(JSON.stringify({ services }), running),
        onMachine,
        {},
        {
          stackRuns: true,
          token: "",
          boardToken: "",
        },
      );
    expect(() => up()).not.toThrow();
    expect(() => up(JSON.stringify({ Publishers: [{ PublishedPort: 50000 }] }))).toThrow("below 49152, not 50000");
    services.jaeger.ports.push({ target: 16686, published: "0" });
    expect(() => up()).toThrow("below 49152, not 0");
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
  it("another first port moves every address and gives the machine and the proxy names of their own", () => {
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
          board: findBoard("/", BOARD, contractFile),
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
    for (const FACTORY_PORT of ["", "80", "65533", "8090x"])
      expect(() => made({ FACTORY_PORT })).toThrow(/FACTORY_PORT/);
  });

  it.each([true, false])(
    "startup retries a login writer lock (released: %s)",
    async (release) => {
      const at = places(home());
      mkdirSync(at.logins, { mode: 0o700 });
      const lock = join(at.logins, ".writer");
      mkdirSync(lock, { mode: 0o700 });
      let refused = 0;
      let unlock: ReturnType<typeof setTimeout> | undefined;
      try {
        const start = startLogins(
          at,
          BOARD,
          () => {},
          true,
          async (_, args, env) => {
            let stdout = "";
            try {
              await operator(args.slice(1), { env, write: (line) => (stdout += line) });
              return { kind: "ok" as const, stdout: stdout.trim() };
            } catch (error) {
              if (++refused === 1 && release) unlock = setTimeout(() => rmSync(lock, { recursive: true }), 50);
              return { kind: "refused" as const, stderr: operatorError(error) };
            }
          },
          contractFile,
        );
        if (release) {
          expect((await start).token).toMatch(/^[\w-]{43}$/);
          expect(refused).toBeGreaterThan(0);
          expect(existsSync(join(at.home, "client.json"))).toBe(true);
        } else {
          await expect(start).rejects.toThrow(/Login store locked by another command/);
          expect(refused).toBeGreaterThan(1);
          expect(existsSync(lock)).toBe(true);
          expect(existsSync(join(at.home, "client.json"))).toBe(false);
        }
      } finally {
        clearTimeout(unlock);
      }
    },
    8_000,
  );

  it.each([
    [{ kind: "refused", stderr: "Login store is damaged or missing.\n" }, /Login store is damaged or missing/],
    [
      { kind: "refused", stderr: "Login store is damaged or missing.\nsynthetic-secret" },
      /Check the local API installation/,
    ],
    [{ kind: "timeout" }, /timed out/],
    [{ kind: "ok", stdout: "" }, /empty answer/],
  ] as const)("startup reports login failure safely and immediately %#", async (result, reason) => {
    const run = mock(async () => result);
    const start = startLogins(places(home()), BOARD, () => {}, true, run, contractFile);
    await expect(start).rejects.toThrow(reason);
    await expect(start).rejects.not.toThrow(/synthetic-secret/);
    expect(run).toHaveBeenCalledTimes(1);
  });

  it.each([
    [{ status: 1, stderr: "Login command failed.\n" }, /Login command failed/],
    [
      { status: 1, stderr: "Error [ERR_MODULE_NOT_FOUND]: Cannot find synthetic-secret" },
      /ERR_MODULE_NOT_FOUND.*exit status 1/,
    ],
    [{ status: 7, stderr: "unexpected synthetic-secret" }, /exit status 7.*output was withheld/],
    [{ signal: "SIGTERM", stderr: "unexpected synthetic-secret" }, /signal SIGTERM/],
  ] as const)("startup reports child process failures without secrets %#", async (answer, reason) => {
    const child = mock(() => ({ ...answer, stdout: "synthetic-secret" }));
    standInFor({ "test-start-login": child });
    const start = startLogins(
      places(home()),
      BOARD,
      () => {},
      true,
      (_, args, env) => askResult("test-start-login", args, env),
    );
    await expect(start).rejects.toThrow(reason);
    await expect(start).rejects.not.toThrow(/synthetic-secret/);
    expect(child).toHaveBeenCalledTimes(1);
  });

  it("startup reports an invalid login list without quoting its contents", async () => {
    const run = mock(async () => ({ kind: "ok" as const, stdout: "synthetic-secret" }));
    const start = startLogins(places(home()), BOARD, () => {}, false, run, contractFile);
    await expect(start).rejects.toThrow(/login list returned an invalid answer/);
    await expect(start).rejects.not.toThrow(/synthetic-secret/);
    expect(run).toHaveBeenCalledTimes(1);
  });

  // Older starts used the default channel for the board. A person can now use its old name on a different channel.
  it("startup revokes only the old board login and reports it once", async () => {
    for (const legacy of [true, false]) {
      const at = places(home());
      mkdirSync(at.logins, { mode: 0o700 });
      const login = async (...args: string[]) => {
        let text = "";
        await operator(["login", ...args], {
          env: { FACTORY_LOGIN_ROOT: at.logins },
          write: (line) => {
            text += line;
          },
        });
        return text.trim();
      };
      await login("create", "factory-up");
      await login("create", "web", ...(legacy ? [] : ["--channel", "web"]));
      await login("create", "desk");
      const list = async () =>
        JSON.parse(await login("list")) as { device: string; channel: string; revoked: boolean }[];
      const [, web, desk] = await list();
      expect(web?.channel).toBe(legacy ? "api" : "web");
      const lines: string[] = [];
      const start = () =>
        startLogins(
          at,
          BOARD,
          (line) => lines.push(line),
          true,
          (_, args) => login(...args.slice(2)),
          contractFile,
        );
      await start();
      const [, previous, other, board] = await list();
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
  it("only the setup gets the owner's login, and the programs agree on what the setup records", () => {
    const programs = plan(
      places("/home/x/.factory"),
      readStack(config),
      machine,
      { FACTORY_CODEX_PROGRAM: "/bin/codex", ...BOARD },
      {
        stackRuns: false,
        token: "secret-login",
        boardToken: "board-login",
        board: findBoard("/", BOARD, contractFile),
      },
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

  it("the launcher checks projects with own trackers and gives the API only the own login subtree", async () => {
    const user = home();
    makeSecrets(places(undefined, { HOME: user }));
    const at = places(join(user, ".factory"));
    const root = join(at.home, "own");
    const name = "connector-jira";
    await addOwn(
      root,
      {
        kind: "connector",
        name,
        why: "Install tracker",
        files: [
          { path: "connector.yaml", bytes: "kind: work-source\n" },
          { path: "index.ts", bytes: 'export const connector = { id: "connector-jira", title: "Jira", open() {} };' },
        ],
      },
      ownGit,
    );
    const file = join(at.home, "project.yaml");
    const example = readFileSync(join(repository, "deploy/local/project.example.yaml"), "utf8")
      .replace("<uuid>", PROJECT)
      .replaceAll(/<[^>]+>/g, "value")
      .replace("connector-linear", name);
    writeFileSync(file, example, { mode: 0o600 });
    const up = async () => (await factory("up", user, "/bin:/usr/bin", { FACTORY_OWN_ROOT: "/unrelated" })).stderr;
    expect(await up()).toMatch(/factory\.ts own accept connector-jira/);
    const found = await findOwnConnector(root, name, undefined, ownGit);
    if (!found) expect.unreachable();
    if (!(await acceptOwn(root, name, found.digest, "connector", ownGit))) expect.unreachable();
    const stderr = await up();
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
    expect<unknown>(
      readdirSync(api.FACTORY_OWN_SECRETS_ROOT ?? expect.unreachable(), { recursive: true }).sort(),
    ).toStrictEqual([name, `${name}/token`]);
    expect(api.FACTORY_SECRETS_ROOT).toBe(join(at.home, "api-secrets"));
    expect<unknown>(
      readdirSync(api.FACTORY_SECRETS_ROOT ?? expect.unreachable(), { recursive: true }).sort(),
    ).toStrictEqual(["postgres", "postgres/factory_app", "runner", "runner/key"]);
  });

  it("the launcher checks projects with own code hosts, gives the worker own logins and keeps them out of the runner", async () => {
    const user = home();
    makeSecrets(places(undefined, { HOME: user }));
    const at = places(join(user, ".factory"));
    const root = join(at.home, "own");
    const name = "connector-gitea";
    await addOwn(
      root,
      {
        kind: "connector",
        name,
        why: "Install code host",
        files: [
          { path: "connector.yaml", bytes: `id: ${name}\nkind: code-host\n` },
          { path: "index.ts", bytes: `export const connector = { id: "${name}", title: "Gitea", open() {} };` },
        ],
      },
      ownGit,
    );
    const file = join(at.home, "project.yaml");
    const example = readFileSync(join(repository, "deploy/local/project.example.yaml"), "utf8")
      .replace("<uuid>", PROJECT)
      .replaceAll("github:gh:github.com:<account that gh is logged in with>", "gitea:octo")
      .replace("<owner>:<repository>", "octo:widget")
      .replaceAll(/<[^>]+>/g, "value")
      .replace("connector-github", name);
    writeFileSync(file, example, { mode: 0o600 });
    const up = async () => (await factory("up", user, "/nonexistent", { FACTORY_OWN_ROOT: "/unrelated" })).stderr;
    expect(await up()).toMatch(/factory\.ts own accept connector-gitea/);

    const found = await findOwnConnector(root, name, undefined, ownGit);
    if (!found) expect.unreachable();
    if (!(await acceptOwn(root, name, found.digest, "connector", ownGit))) expect.unreachable();
    const stderr = await up();
    expect(stderr, stderr).not.toMatch(/project\.yaml can't be used|has no code host|GitHub's program gh/);

    writeFileSync(
      join(root, "connectors", name, "index.ts"),
      `export const connector = { id: "${name}", title: "Gitea v2", open() {} };`,
    );
    expect(await up()).toMatch(/factory\.ts own accept connector-gitea/);

    const stack = readStack(config);
    prepare(at, stack);
    const programs = plan(at, stack, machine, {}, { stackRuns: true, token: "", boardToken: "board-login" });
    const worker = programs.find((program) => program.name === "worker")?.env;
    const runner = programs.find((program) => program.name === "runner")?.env;
    expect(worker?.FACTORY_OWN_ROOT).toBe(root);
    expect(worker?.FACTORY_OWN_SECRETS_ROOT).toBe(join(at.secrets, "own"));
    expect(runner?.FACTORY_OWN_SECRETS_ROOT).toBeUndefined();
  });

  // Why: a launcher can hold its lock before it binds a port, and its children can outlive it.
  it("offline work refuses a surviving process, busy port or leftover proxy", async () => {
    const env = { HOME: home() };
    const at = places(undefined, env);
    mkdirSync(at.home, { mode: 0o700 });
    const state = { since: undefined as string | undefined, busy: 0, proxy: "" as string | undefined };
    const left = async (port: number) =>
      (
        await previousStart(at, { ...env, FACTORY_PORT: String(port) }, "stopped", true, {
          startOf: async () => state.since,
          commandStart: async () => undefined,
          exists: () => true,
          portFree: async (port) => port !== state.busy,
          ask: async () => state.proxy,
        })
      ).join("\n");
    const taken = 18092;
    state.since = "earlier";
    writeFileSync(at.running, JSON.stringify([{ name: "worker", pid: process.pid, since: "earlier" }]));
    expect(await left(taken)).toMatch(/earlier start still runs.*worker/);
    state.since = undefined;
    expect(await left(taken)).toMatch(/Cannot identify a process/);
    writeFileSync(at.running, "[]");
    state.busy = taken;
    for (const port of [taken, taken - 1, taken - 2]) expect(await left(port)).toInclude(`uses port ${taken}`);
    state.busy = 0;
    state.proxy = "old";
    expect(await left(taken)).toMatch(/proxy's container/);
    state.proxy = undefined;
    expect(await left(taken)).toMatch(/cannot check.*proxy/);
  });

  // Why: even a project with no work can still be setting up.
  it("a backup sees provisioning and the work of a stopped project in the inventory", () => {
    const lists = { intakes: [], items: [], runs: [], deliveries: [], turns: [], approvals: [], effects: [] };
    const found = (changes: object) =>
      inventoryBlockers(
        JSON.stringify({ state: "complete", projects: [{ projectId: PROJECT, ...lists, ...changes }] }),
        [PROJECT],
      ).found;
    expect(() => found({ lifecycle: "provisioning" })).toThrow(`${PROJECT} provisioning`);
    expect(() => found({ lifecycle: "suspended", deliveries: [{}] })).toThrow(
      new RegExp(`${PROJECT} is stopped.*deliveries: 1. Start it: project start ${PROJECT}`),
    );
    expect(found({ lifecycle: "active", approvals: [{}] })).toStrictEqual([`${PROJECT} approvals: 1`]);
  });

  // Why: someone else may use a stack that already runs. Even an interrupted start of it would take it down.
  it("a healthy stack is left alone, and an unclear one is not taken for a stopped one", () => {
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
  it("a stored password is never replaced, and no link leads a new one away", () => {
    const user = home();
    makeSecrets(places(undefined, { HOME: user }));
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
  it("the local guide explains the problems of project setup", () => {
    const guide = readFileSync(join(repository, "deploy/local/README.md"), "utf8");
    expect(guide).toMatch(/A provider account address appears in this repository.*Take the address out/);
    expect(guide).toMatch(/has invalid profile settings.*project check/);
    expect(guide).toMatch(/Skipped profile .*Codex could not confirm its settings.*The project file/);
  });

  // Why: the owner writes this one file, so the example must have every line that a start reads.
  it("the project file gives the runner's settings, and a missing line is named", () => {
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

  // Why: the runner needs the same profiles as setup, even when YAML quoting or a generated ID matters.
  it("only the runner gets the normalized project profiles and reserves extra time for Antigravity", async () => {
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
    const caller = {
      PATH: `${bin}:${user}`,
      FACTORY_PROFILES: "canary",
      OPENAI_API_KEY: "canary",
      CODEX_HOME: "canary",
    };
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
    expect(programs.find(({ name }) => name === "API")?.env.FACTORY_CODEX_PROGRAM).toBe(chosen);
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
    if (parseHostSettings(helped.find(({ name }) => name === "runner")?.env ?? {}).helpers !== true)
      expect.unreachable();
    const missing = start({ PATH: bin });
    for (const program of ["project setup", "runner"])
      expect(missing.find(({ name }) => name === program)?.env.FACTORY_CODEX_PROGRAM).toBe(join(bin, "codex"));
    // The API discovers configured providers even when the project does not use them.
    const agy = join(user, "agy");
    writeFileSync(agy, "");
    const withDiscovery = start({ ...caller, FACTORY_AGY_PROGRAM: agy });
    expect(withDiscovery.filter(({ env }) => env.FACTORY_AGY_PROGRAM).map(({ name }) => name)).toStrictEqual(["API"]);
    expect(withDiscovery.find(({ name }) => name === "API")?.env.FACTORY_AGY_PROGRAM).toBe(agy);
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
  it("a missing Codex program is left to setup, and no account address is asked for", async () => {
    const user = home();
    makeSecrets(places(undefined, { HOME: user }));
    const at = places(join(user, ".factory"));
    writeFileSync(join(at.home, "project.yaml"), reviewWithCodex(), { mode: 0o600 });
    const { stderr } = await factory("up", user, "/bin:/usr/bin");
    expect(stderr).toMatch(/The factory can't start yet/);
    expect(stderr).not.toMatch(/FACTORY_CODEX_PROGRAM|e-mail|runner\/account/);
  });

  it("only approvalCode: true asks for a code, and the API and worker get the same choice", () => {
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
  it("the project file says whether programs may approve, for the API and the worker alike", () => {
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
  it("the project file's critical paths reach the API and the worker alone, and a wrong line stops the start", () => {
    const user = home();
    const at = { ...places(user), home: user };
    const read = (line: string) => {
      const lines = [
        `projectId: ${PROJECT}`,
        "profileId: main",
        "model: a-model",
        "effort: high",
        "approvalCode: false",
      ];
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
  it("a start asks for the code's setup only where the project file wants a code", async () => {
    const user = home();
    makeSecrets(places(undefined, { HOME: user }));
    const example = readFileSync(join(repository, "deploy/local/project.example.yaml"), "utf8").replace(
      /<[^>]*>/g,
      "x",
    );
    const said = async (text: string) => {
      writeFileSync(join(user, ".factory/project.yaml"), text, { mode: 0o600 });
      return (await factory("up", user, "/bin:/usr/bin")).stderr;
    };
    expect(await said(example)).not.toMatch(/stepup enroll/);
    expect(await said(example.replace("approvalCode: false", "approvalCode: true"))).toMatch(/stepup enroll/);
    expect(await said(example.replace(/^approvalCode: false$/m, ""))).not.toMatch(/stepup enroll/);
  });

  // Why: whoever has this key can ask about every live run, so an old one must stop working and no other user may read it.
  it("each start makes a new key for the runner, in two files that only this user can read", () => {
    const user = home();
    makeSecrets(places(undefined, { HOME: user }));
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

  it("the candidate checks the same Compose project that startup resolves from exported variables", async () => {
    const { env, system } = startMachine();
    const caller = { ...env, BRANCH: "blue" };
    const run = system.run ?? expect.unreachable();
    const inspected: Record<string, NodeJS.ProcessEnv> = {};
    await startCommand(["check"], caller, {
      ...system,
      async run(file, args, settings, raw) {
        if (args[0] === "compose" && args[1]) inspected[args[1]] = settings;
        return run(file, args, settings, raw);
      },
    });
    expect(inspected).toMatchObject({ config: caller, ps: caller });
  });

  it.each([true, false])(
    "the update check waits for the login writer (released: %s)",
    async (release) => {
      const { at, calls, config, env, healthy, setRunning, system } = startMachine();
      prepare(at, readStack(config));
      setRunning(healthy);
      const lock = join(at.logins, ".writer");
      mkdirSync(lock, { mode: 0o700 });
      const run = system.run ?? expect.unreachable();
      const unlock = release ? setTimeout(() => rmSync(lock, { recursive: true }), 100) : undefined;
      try {
        const result = await startCommand(["check"], env, {
          ...system,
          async run(file, args, settings, raw) {
            if (args.includes("pull")) expect(existsSync(lock)).toBe(false);
            if (args[0]?.endsWith("/apps/migrate/src/main.ts")) return "";
            return run(file, args, settings, raw);
          },
        });
        if (release) {
          expect(result.status, result.stderr).toBe(0);
          expect(calls.some((call) => call.startsWith("compose pull"))).toBe(true);
        } else {
          expect(result.status).toBe(1);
          expect(result.stderr).toMatch(/Login store locked by another command/);
          expect(existsSync(lock)).toBe(true);
          expect(calls.some((call) => call.includes("pull"))).toBe(false);
        }
      } finally {
        clearTimeout(unlock);
      }
    },
    8_000,
  );

  // The old build still owns the port. The candidate must check the project and tools without starting anything.
  it("the update check reports missing prerequisites while the installed factory runs", async () => {
    const user = home();
    makeSecrets(places(undefined, { HOME: user }));
    const at = places(join(user, ".factory"));
    const project = readFileSync(join(repository, "deploy/local/project.example.yaml"), "utf8")
      .replace(/^# (provider|profileId|model|effort): /gm, "$1: ")
      .replace("<uuid>", PROJECT)
      .replace(/<[^>]*>/g, "value")
      .replace("effort: high", "effort: bogus");
    writeFileSync(join(at.home, "project.yaml"), project, { mode: 0o600 });
    const { status, stdout, stderr } = await factory(
      "check",
      user,
      "/bin:/usr/bin",
      { FACTORY_PORT: "18090" },
      {
        ...testSystem,
        previousStart: (at, env, mode) =>
          previousStart(at, env, mode, false, {
            startOf: async () => undefined,
            commandStart: async () => undefined,
            exists: () => false,
            portFree: async () => false,
            ask: async () => undefined,
          }),
      },
    );
    if (status !== 1) expect.unreachable();
    if (stdout !== "") expect.unreachable();
    expect(stderr).toMatch(/effort isn't valid/);
    expect(stderr).toMatch(/Docker does not answer/);
    expect(stderr).not.toMatch(/Another program uses port/);
    expect(existsSync(join(at.home, "start.lock"))).toBe(false);
    expect(existsSync(join(at.runner, "key"))).toBe(false);
  });

  it("a Codex-only project can start with a tracker that has no machine requirements", async () => {
    const site = startMachine();
    rmSync(join(site.root, "bin/claude"));
    Reflect.deleteProperty(site.env, "FACTORY_LINEAR_PLUGIN");
    site.projectFile(1, (text) =>
      text
        .replace("provider: claude", "provider: codex")
        .replace("connector: connector-linear", "connector: connector-other"),
    );
    const { seen, status, stderr } = await launchMachine(site);
    expect(status, stderr).toBe(0);
    for (const name of ["API", "project setup"]) {
      const settings = seen.find((program) => program.name === name)?.env ?? expect.unreachable();
      expect(Object.hasOwn(settings, "FACTORY_CLAUDE_PROGRAM")).toBe(false);
      expect(Object.hasOwn(settings, "FACTORY_LINEAR_PLUGIN")).toBe(false);
    }
  });

  // Why: a first project names no model, and setup runs before any start has written down what Claude offers.
  it("a project that names no model gives setup the installed Claude, whatever its tracker", async () => {
    const site = startMachine();
    const { at, root, projectFile } = site;
    projectFile(1, (text) =>
      text
        .replace(/^(provider|profileId|model|effort): .*\n/gm, "")
        .replace("connector: connector-linear", "connector: connector-tickets-folder")
        .replace(/linear:agent:[^\s,}]+/, "folder:TASK"),
    );
    const setup = async () => {
      const { seen, status, stderr } = await launchMachine(site);
      expect(status, stderr).toBe(0);
      return seen.find(({ name }) => name === "project setup")?.env.FACTORY_CLAUDE_PROGRAM;
    };
    expect(await setup()).toBe(join(root, "bin/claude"));
    const latest = { main: { provider: "codex", model: "gpt-6", effort: "high", modelClass: "coding" } };
    writeFileSync(join(at.home, "models.json"), JSON.stringify({ latest, kept: {} }), { mode: 0o600 });
    expect(await setup()).toBe(join(root, "bin/claude"));
  });

  it("a Codex-only project using Linear still needs Claude and its plugin", async () => {
    const { root, env, projectFile, system } = startMachine();
    rmSync(join(root, "bin/claude"));
    Reflect.deleteProperty(env, "FACTORY_LINEAR_PLUGIN");
    projectFile(1, (text) => text.replace("provider: claude", "provider: codex"));
    const { status, stderr } = await startCommand(["up"], env, system);
    if (status !== 1) expect.unreachable();
    expect(stderr).toMatch(/The Claude program is not installed\. Install Claude Code, run claude and enter \/login/);
    expect(stderr).toMatch(/No Claude plugin brings Linear\. Install one with Linear's server in Claude Code\./);
  });

  // Why: the owner should learn everything that is missing at once, and nothing may be started before it is there.
  it("a start that can't work says everything that is missing and starts nothing", async () => {
    const user = home();
    const calls = new Set<string>();
    const { status, stdout, stderr } = await factory(
      "up",
      user,
      "/bin:/usr/bin",
      {
        FACTORY_CLAUDE_PROGRAM: "/stand-in",
        FACTORY_TEST_STAND_INS: "allowed",
      },
      {
        ...testSystem,
        run: async (name, args) => {
          if (name === "docker" && args[0]) calls.add(args[0]);
          return undefined;
        },
      },
    );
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
    expect(calls).toStrictEqual(new Set(["info", "context"]));
    if (!statSync(join(user, ".factory/secrets")).isDirectory()) expect.unreachable();
  });

  // Why: the programs refuse a password or a login that others can read, but only after the whole stack has started, or
  // at the first approval.
  it("a start names every folder and file that others can read, with the command that closes it", async () => {
    const user = home();
    makeSecrets(places(undefined, { HOME: user }));
    const at = places(join(user, ".factory"));
    prepare(at, { passwords: { factory_app: "a", factory_migrator: "b" } });
    mkdirSync(join(at.secrets, "stepup"), { mode: 0o700 });
    const files = [join(at.secrets, "stepup/owner"), join(at.logins, "logins")];
    for (const file of files) writeFileSync(file, "x", { mode: 0o600 });
    // A Mac puts this into every folder that its owner opens. No store reads it.
    for (const folder of [at.logins, at.secrets]) writeFileSync(join(folder, ".DS_Store"), "", { mode: 0o644 });
    const problems = async () => (await factory("up", user, "/bin:/usr/bin")).stderr.match(/chmod \d+ '[^']+'/g) ?? [];
    expect(await problems()).toStrictEqual([]);
    // Startup leaves lock contention to the login command.
    mkdirSync(join(at.logins, ".writer"));
    expect((await factory("up", user, "/bin:/usr/bin")).stderr).not.toMatch(/\.writer/);
    const open = [...files, join(at.secrets, "postgres/factory_migrator")];
    const ofApi = join(at.home, "api-secrets/postgres");
    for (const file of open) chmodSync(file, 0o644);
    for (const folder of [join(at.secrets, "stepup"), ofApi, at.home]) chmodSync(folder, 0o755);
    expect((await problems()).toSorted()).toStrictEqual(
      [
        ...open.map((file) => `chmod 600 '${file}'`),
        `chmod 700 '${join(at.secrets, "stepup")}'`,
        `chmod 700 '${ofApi}'`,
        `chmod 700 '${at.home}'`,
      ].toSorted(),
    );
    expect((await factory("secrets", user)).stderr).toMatch(/other users can open .*chmod 700/);
  });

  // Why: the board only shows things. A port that it can't have is a reason to go without it, not to start nothing.
  it("a start goes on when another program uses the board's port, and only then", async () => {
    const first = 18090;
    const busy = new Set([first + 3]);
    const user = home();
    makeSecrets(places(undefined, { HOME: user }));
    const problems = async () =>
      (
        await factory(
          "up",
          user,
          "/bin:/usr/bin",
          { FACTORY_PORT: String(first) },
          {
            ...testSystem,
            previousStart: (at, env, mode) =>
              previousStart(at, env, mode, false, {
                startOf: async () => undefined,
                commandStart: async () => undefined,
                exists: () => false,
                portFree: async (port) => !busy.has(port),
                ask: async () => undefined,
              }),
          },
        )
      ).stderr;
    const without = await problems();
    expect(without).toMatch(/can't start yet/);
    expect(without).not.toMatch(/Another program uses port/);
    busy.add(first);
    expect(await problems()).toMatch(new RegExp(`Another program uses port ${first}`));
  });

  it.each(["matching", "different", "missing"] as const)("startup checks a %s proxy ID record", async (record) => {
    const site = startMachine();
    const { at, env, system } = site;
    const proxy = `factory-proxy-${env.FACTORY_PORT}`;
    const run = system.run ?? expect.unreachable();
    writeFileSync(at.running, JSON.stringify([{ name: "factory:up", pid: 101, since: "earlier" }]));
    system.processes = {
      startOf: async () => undefined,
      commandStart: async () => undefined,
      exists: () => false,
      stop: () => expect.unreachable("No processes survived"),
    };
    const id = "a".repeat(64);
    const idFile = join(at.home, "proxy.id");
    const recorded = record === "matching" ? id : `${id.slice(0, -1)}b`;
    if (record !== "missing") writeFileSync(idFile, recorded);
    let container = id;
    delete system.previousStart;
    system.portFree = async () => true;
    system.run = async (file, args, settings, raw) => {
      if (file === "docker" && args[0] === "ps") {
        expect(args).toStrictEqual(["ps", "-aq", "--no-trunc", "--filter", `name=^${proxy}$`]);
        return container;
      }
      if (file === "docker" && args[0] === "rm") {
        expect(() => {
          using _lock = onlyStart(at);
        }).toThrow(/Another start/);
        expect(args).toStrictEqual(["rm", "-f", container]);
        const removed = container;
        container = "";
        return removed;
      }
      return run(file, args, settings, raw);
    };
    const { status, stderr, stdout, seen } = await launchMachine(site);
    if (record !== "matching") {
      expect(status).toBe(1);
      expect(stderr).toMatch(/proxy's container of an earlier start is still there/);
      expect(container).toBe(id);
      expect(stdout).not.toContain("Removed the proxy");
      expect(seen).toStrictEqual([]);
      if (record === "missing") expect(existsSync(idFile)).toBe(false);
      else expect(readFileSync(idFile, "utf8")).toBe(recorded);
      return;
    }
    expect(status, stderr).toBe(0);
    expect(container).toBe("");
    expect(existsSync(idFile)).toBe(false);
    expect(stdout.split("\n").filter((line) => line.includes("Removed the proxy"))).toStrictEqual([
      `Removed the proxy container of an earlier start (${proxy}).`,
    ]);
    expect(seen.some(({ name }) => name === "API")).toBe(true);
  });

  it("a start stops only the verified surviving programs and checks their ports before starting", async () => {
    const site = startMachine();
    const { at, env, system } = site;
    const [launcher, api, board, proxy, worker, runner, reused, foreign] = [101, 102, 103, 104, 105, 106, 107, 108];
    const record = [
      { name: "factory:up", pid: launcher },
      { name: "API", pid: api },
      { name: "board", pid: board },
      { name: "proxy", pid: proxy },
      { name: "worker", pid: worker },
      { name: "runner", pid: runner },
      { name: "worker", pid: reused },
    ];
    writeFileSync(at.running, JSON.stringify(record.map((entry) => ({ ...entry, since: "earlier" }))));
    const times = new Map<number, string>([api, board, proxy, worker, runner].map((pid) => [pid, "earlier"]));
    times.set(reused, "later");
    times.set(foreign, "earlier");
    const stopped: [number, NodeJS.Signals][] = [];
    const checked: number[] = [];
    delete system.previousStart;
    system.processes = {
      startOf: async (pid) => {
        const since = times.get(pid);
        if (pid === runner && stopped.length === 1) times.delete(pid);
        return since;
      },
      commandStart: async () => undefined,
      exists: (pid) => times.has(pid),
      stop(pid, signal) {
        expect(() => {
          using _lock = onlyStart(at);
        }).toThrow(/Another start/);
        if (pid !== runner) {
          expect(times.has(runner)).toBe(false);
          times.delete(pid);
        }
        stopped.push([pid, signal]);
      },
    };
    system.portFree = async (port) => {
      expect([...times.keys()]).toStrictEqual([reused, foreign]);
      checked.push(port);
      return true;
    };
    const { status, stderr, stdout, seen } = await launchMachine(site);
    expect(status, stderr).toBe(0);
    expect(stopped).toStrictEqual([runner, worker, proxy, board, api].map((pid) => [pid, "SIGTERM"]));
    expect(checked).toStrictEqual([0, 1, 2].map((offset) => Number(env.FACTORY_PORT) + offset));
    expect(stdout.split("\n").filter((line) => line.includes("Stopped programs of an earlier start"))).toStrictEqual([
      "Stopped programs of an earlier start: API (102), board (103), proxy (104), worker (105), runner (106).",
    ]);
    expect(seen.some(({ name }) => name === "API")).toBe(true);
  });

  it("a start refuses a living launcher and leaves its programs and proxy alone", async () => {
    const site = startMachine();
    const { at, system } = site;
    const record = JSON.stringify([
      { name: "factory:up", pid: 101, since: "earlier" },
      { name: "API", pid: 102, since: "earlier" },
    ]);
    writeFileSync(at.running, record);
    const run = system.run ?? expect.unreachable();
    delete system.previousStart;
    system.processes = {
      startOf: async () => "earlier",
      commandStart: async () => undefined,
      exists: () => true,
      stop: () => expect.unreachable("A living launcher owns its programs"),
    };
    system.portFree = async () => expect.unreachable("The earlier launcher owns its ports");
    system.run = async (file, args, settings, raw) => {
      if (file === "docker" && args[0] === "ps") return "old-proxy-id";
      expect(args[0]).not.toBe("rm");
      return run(file, args, settings, raw);
    };
    const { status, stderr, stdout, seen } = await launchMachine(site);
    expect(status).toBe(1);
    expect(stderr).toMatch(
      /An earlier start still runs: factory:up \(process 101\), API \(process 102\)\. Stop it with: kill 101/,
    );
    expect(stdout).not.toMatch(/Stopped programs|Removed the proxy/);
    expect(seen).toStrictEqual([]);
    expect(readFileSync(at.running, "utf8")).toBe(record);
  });

  it("a start with the newest board installs a newer release and uses it", async () => {
    const folder = home();
    const { web, archive, newest } = releases(folder, contractFile);
    // Also with no board at all.
    newest("1.9.0", archive("1.9.0"));
    expect(await installNewestBoard(folder, {}, contractFile)).toBe("Board 1.9.0 is installed.");
    // Versions are compared as numbers, not as text.
    newest("1.10.0", archive("1.10.0"));
    expect(await installNewestBoard(folder, {}, contractFile)).toBe("Board 1.10.0 is installed.");
    expect(startedProgram(folder)).toBe(join(web, "1.10.0/main.js"));
  });

  it("a start downloads no board that is the same or older than the installed one, or overridden", async () => {
    const folder = home();
    const { archive, current, publish, newest } = releases(folder, contractFile);
    await publish("1.10.0", archive("1.10.0"));
    for (const version of ["1.10.0", "1.9.0"]) {
      const asked = newest(version, archive(version));
      expect(await installNewestBoard(folder, {}, contractFile)).toBe(undefined);
      expect(asked).toStrictEqual(["https://api.github.com/repos/acharapakha/factory-web/releases/latest"]);
      expect(current()).toBe("1.10.0");
    }
    const asked = newest("2.0.0", archive("2.0.0"));
    expect(await installNewestBoard(folder, BOARD, contractFile)).toBe(undefined);
    expect(asked).toStrictEqual([]);
  });

  it("a start keeps the old board and says why in one line when the newest one can't be installed", async () => {
    const folder = home();
    const { web, archive, publish, newest } = releases(folder, contractFile);
    await publish("1.0.0", archive("1.0.0"));
    const kept = async (why: RegExp) => {
      const line = (await installNewestBoard(folder, {}, contractFile)) ?? "";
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
    spyOn(webRequests, "fetch").mockImplementation(async () => {
      throw new TypeError("fetch failed");
    });
    await kept(/fetch failed/);
    // A GitHub that never answers is left at the time limit, which all requests share.
    const limit = new AbortController();
    const timeout = spyOn(AbortSignal, "timeout").mockImplementation(() => limit.signal);
    spyOn(webRequests, "fetch").mockImplementation((_, init) => {
      const signal = init?.signal ?? expect.unreachable();
      const answer = new Promise<Response>((_, reject) =>
        signal.addEventListener("abort", () => reject(signal.reason)),
      );
      limit.abort(new Error("Timed out."));
      return answer;
    });
    await kept(/Timed out\.$/);
    expect(timeout.mock.calls.map((call) => call)).toStrictEqual([[30_000]]);
  });

  it("a newer board that is installed during the download of a start stays", async () => {
    const folder = home();
    const { archive, current, publish, newest } = releases(folder, contractFile);
    await publish("1.0.0", archive("1.0.0"));
    newest("1.1.0", archive("1.1.0"), true, async () => {
      await publish("1.2.0", archive("1.2.0"));
    });
    expect(await installNewestBoard(folder, {}, contractFile)).toBe(undefined);
    expect(current()).toBe("1.2.0");
  });

  it("factory:up with the newest board option runs the newer board, or the old one after a failed download", async () => {
    const site = startMachine();
    const { at, env } = site;
    Reflect.deleteProperty(env, "FACTORY_BOARD_APP");
    const { archive, current, publish } = releases(at.home, contractFile);
    await publish("1.0.0", archive("1.0.0"));
    const bytes = gzipSync(archive("1.1.0"));
    const release = {
      tag_name: "v1.1.0",
      assets: [{ name: "factory-web-1.1.0.tgz", digest: `sha256:${createHash("sha256").update(bytes).digest("hex")}` }],
    };
    const up = async (downloadStatus: number) => {
      spyOn(webRequests, "fetch").mockImplementation(async (url) =>
        String(url).endsWith("/latest") ? Response.json(release) : new Response(bytes, { status: downloadStatus }),
      );
      const { status, stderr, stdout, seen } = await launchMachine(site, ["--newest-board"], "board");
      expect(status, stderr).toBe(0);
      const program = seen.find(({ name }) => name === "board")?.command[1] ?? expect.unreachable();
      return {
        said: stdout.split("\n").filter((line) => /newest board|Board [\d.]+ is installed/.test(line)),
        runs: readFileSync(program, "utf8"),
      };
    };
    expect(await up(500)).toStrictEqual({
      said: ["The newest board was not installed: The board download failed (HTTP 500)."],
      runs: "1.0.0",
    });
    expect(await up(200)).toStrictEqual({ said: ["Board 1.1.0 is installed."], runs: "1.1.0" });
    expect(current()).toBe("1.1.0");
  });

  it("factory:up takes the newest board option once", async () => {
    const user = home();
    const up = async (...options: string[]) =>
      (await startCommand(["up", ...options], { HOME: user, PATH: user }, testSystem)).stderr;
    expect(await up("--newest-board")).toMatch(/can't start yet/);
    expect(await up("--newest-board", "--newest-board")).toMatch(/^Usage: /);
    expect(await up("--newest-board", "--other")).toMatch(/^Usage: /);
  });

  // A failed update must leave the working version selected and no partial install to pick up later.
  it("a broken download or incompatible release keeps the previous board", async () => {
    const folder = home();
    const { web, archive, current, publish } = releases(folder, contractFile);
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
  it("installing again repairs a damaged board", async () => {
    const folder = home();
    const { web, archive, publish } = releases(folder, contractFile);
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
      expect(JSON.stringify(findBoard(folder, {}, contractFile))).toMatch(/cannot check the installed board, so run/);
      await publish("1.0.0", release);
      expect(startedProgram(folder)).toBe(join(installed, "main.js"));
      expect(readdirSync(web).sort()).toStrictEqual(["1.0.0", "current"]);
    }
  });

  it("a board for an earlier factory asks for a newer one, and an odd answer from GitHub is said plainly", async () => {
    const folder = home();
    const { archive, publish } = releases(folder, contractFile);
    await expect(publish("1.0.0", archive("1.0.0", { contract: "0.9.0" }))).rejects.toThrow(
      /so run pnpm factory:board install\.$/,
    );
    await expect(publish("1.0.0", archive("1.0.0", { contract: "2.0.0" }))).rejects.toThrow(
      /with an earlier version\.$/,
    );
    for (const answer of [null, {}, { tag_name: "v1.0.0" }]) {
      spyOn(webRequests, "fetch").mockImplementation(async () => Response.json(answer));
      await expect(installBoard(folder, undefined, undefined, contractFile)).rejects.toThrow(/names no board release/);
    }
  });

  // Even a release matching GitHub's checksum must not write through links or outside its folder.
  it("the installer refuses links and paths outside the release", async () => {
    const { archive, publish, web } = releases(home(), contractFile);
    const version = "1.0.0";
    const tar = archive(version);
    await expect(publish(version, archive(version, {}, { name: "page/link", target: "../main.js" }))).rejects.toThrow(
      /unsafe/,
    );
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
  it("a code comes with a warning as long as the board doesn't run", async () => {
    const user = home();
    const at = places(undefined, { HOME: user });
    makeSecrets(at);
    const code = () =>
      boardCommand(
        at,
        BOARD,
        [],
        undefined,
        async (_, args) => {
          expect(args).toStrictEqual([join(BOARD.FACTORY_BOARD_APP, "main.js"), "code"]);
          return "A stand-in code";
        },
        { startOf: async () => "earlier", commandStart: async () => undefined, exists: () => true },
        contractFile,
      );
    const warning = /The board doesn't run now\. Enter the code only once pnpm factory:up has named/;
    expect(await code()).toMatch(warning);
    const runs = (name: string) =>
      writeFileSync(at.running, JSON.stringify([{ name, pid: process.pid, since: "earlier" }]));
    runs("board");
    const without = await code();
    expect(without).toBe("A stand-in code");
    expect(without).not.toMatch(warning);
    runs("API");
    expect(await code()).toMatch(warning);
  });

  // Why: the approval secret will lie here, so no other user may read it and the owner has to know the place. The command
  // must only name the enrolment: its output is for the owner's eyes alone.
  it("the secrets command makes a private folder, prints its place and enrols nothing", async () => {
    const user = home();
    const { secrets, logins, runner, data } = places(join(user, ".factory"));
    for (let round = 0; round < 2; round += 1) {
      const { status, stdout } = await factory("secrets", user);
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
    const open = await factory("secrets", user);
    if (open.status !== 1) expect.unreachable();
    expect(open.stderr).toMatch(/other users can open .*chmod 700/);
    rmSync(secrets, { recursive: true });
    symlinkSync(logins, secrets);
    expect((await factory("secrets", user)).stderr).toMatch(/not a link/);

    // A link further up moves the folder just as well.
    const other = home();
    symlinkSync(join(user, ".factory"), join(other, ".factory"));
    rmSync(secrets);
    expect((await factory("secrets", other)).stderr).toMatch(/not a link/);
  });

  // Why: an open ticket stays with the build it started on. A new file is new code, so it must not pass for the same build.
  it("the build's name changes with every file that Git doesn't ignore, and only then", async () => {
    const folder = home();
    const write = (name: string, text: string) => writeFileSync(join(folder, name), text);
    write(".gitignore", "*.log\n");
    write("code.ts", "1");
    const build = async () =>
      (
        await readBuild({}, folder, async (_file, args) => {
          switch (args[2]) {
            case "rev-parse":
              return "a".repeat(40);
            case "diff": {
              const code = readFileSync(join(folder, "code.ts"), "utf8");
              return code === "1" ? "" : `-1\n+${code}`;
            }
            case "ls-files": {
              const ignored = readFileSync(join(folder, ".gitignore"), "utf8").trim().slice(1);
              return readdirSync(folder)
                .filter((file) => ![".gitignore", "code.ts"].includes(file) && !file.endsWith(ignored))
                .join("\0");
            }
            default:
              throw new Error(`Unexpected Git arguments: ${args}`);
          }
        })
      )?.build;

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

  // Reading stored projects must work even when the services or sandbox cannot start.
  it("the project launcher needs only the database and login settings", async () => {
    const { user, env: caller, call } = projectLauncher();
    Object.assign(caller, { FACTORY_PORT: "invalid" });
    const result = await call("inventory");
    expect(result.status).toBe(0);
    const { env, args: received } = result;
    if (!env) expect.unreachable();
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
  it("the readiness can still change, and also grow, when no new file can be written", () => {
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
      expect(() => writeReadiness(file, JSON.stringify("x".repeat(9000)))).toThrow(
        expect.objectContaining({ code: "EACCES" }),
      );
      expect(read()).toStrictEqual({ served: [], ready: [] });
    } finally {
      chmodSync(folder, 0o700);
    }
  });

  // Why: an unfinished setup without its file holds up updates, and the log sends the owner to this command.
  it("the owner can give up an unfinished setup from the launcher", async () => {
    const { call } = projectLauncher();
    const { status, args, env } = await call("abandon", "a-project");
    expect(status).toBe(0);
    expect({ args, instance: env?.FACTORY_INSTANCE_ID }).toStrictEqual({
      args: ["project", "abandon", "a-project"],
      instance: "local",
    });
  });

  // Why: a setting added after the backup of an update would silently go with a rollback.
  it("a setting is added only under the start lock or while the factory runs", async () => {
    const { at, call, setLaunch } = projectLauncher();
    const held: boolean[] = [];
    setLaunch(() => {
      try {
        using _lock = onlyStart(at);
        held.push(false);
      } catch {
        held.push(true);
      }
      return { status: 0 };
    });
    const settings = (verb: string, ...more: string[]) =>
      call("settings", verb, crypto.randomUUID(), "policy.protected_paths", ...more);
    await settings("add", "tools/**");
    await settings("history");
    expect(held).toStrictEqual([true, false]);
    using _lock = onlyStart(at);
    await expect(settings("add", "tools/**")).rejects.toThrow(/started, updated or backed up\. Nothing was changed/);
    expect(held).toStrictEqual([true, false]);
    writeFileSync(at.running, JSON.stringify([{ name: "API", pid: process.pid, since: "earlier" }]));
    await settings("add", "tools/**");
    expect(held).toStrictEqual([true, false, true]);
  });

  it("the owner allows questions with the project and the revision alone", async () => {
    const { user, call } = projectLauncher();
    const file = join(user, "project.yaml");
    writeFileSync(file, reviewWithCodex(), { mode: 0o600 });
    const projectId = /^projectId: (.+)$/m.exec(reviewWithCodex())?.[1] ?? expect.unreachable();
    await expect(call("settings", "allow-questions", crypto.randomUUID(), "7")).rejects.toThrow(
      /No project file names/,
    );
    const digest = `sha256:${"a".repeat(64)}`;
    for (const command of [
      ["allow-questions", projectId, "7", "--yes", digest],
      ["add", projectId, "policy.protected_paths", "tools/**", "--command-id", "retry", "--yes", digest],
      ["explain", projectId, "policy.hard_deny"],
    ]) {
      const received = await call("settings", ...command);
      expect(received.status).toBe(0);
      expect(received.args).toStrictEqual(["project", "settings", ...command]);
      if (received.env?.FACTORY_PROJECT_FILE !== file) expect.unreachable();
      expect(received.env.FACTORY_DATA_ROOT).toBe(join(user, "data"));
    }
  });

  // Explain needs the exact defaults used at setup. A missing image must never hide project history.
  it("settings explain and add receive the setup image and data root", async () => {
    const { user, call } = projectLauncher();
    for (const verb of ["history", "explain", "add"]) {
      const command = ["settings", verb, crypto.randomUUID(), "policy.protected_paths"];
      if (verb === "add") command.push("tools/**", "--command-id", "retry");
      const received = await call(...command);
      expect(received.status).toBe(0);
      expect(received.args).toStrictEqual(["project", ...command]);
      expect(existsSync(join(user, "inspected"))).toBe(verb !== "history");
      expect(received.env?.FACTORY_DATA_ROOT).toBe(verb !== "history" ? join(user, "data") : undefined);
      expect(received.env?.FACTORY_SANDBOX_IMAGE).toBe(
        verb !== "history" ? `sandbox-base@sha256:${"a".repeat(64)}` : undefined,
      );
    }
  });
});

afterEach(async () => {
  const errors: unknown[] = [];
  for (const cleanup of testCleanups.splice(0).reverse()) {
    try {
      await cleanup();
    } catch (error) {
      errors.push(error);
    }
  }
  if (errors.length) throw new AggregateError(errors, "Test cleanup failed");
});
