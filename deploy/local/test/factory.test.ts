// The factory's start and stop, with small programs in place of the real ones and private folders in a temporary home.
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
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { type TestContext, test } from "node:test";
import { setTimeout as pause } from "node:timers/promises";
import { parseHostSettings, parseRunnerConfig } from "../../../apps/runner/src/bindings/runner.ts";
import { machineDefaults, parseProjectFile } from "../../../packages/features/projects/src/api/index.ts";
import { loadPacks } from "../../../packages/platform/packs/src/index.ts";
import {
  accountProblem,
  type Machine,
  places,
  plan,
  prepare,
  readBuild,
  readProject,
  readStack,
  stackState,
  startLogins,
} from "../factory.ts";
import { type Program, type Supervision, supervise } from "../supervisor.ts";

const repository = realpathSync(join(import.meta.dirname, "../../.."));
const PROJECT = "11111111-aaaa-4111-8111-111111111111";
const machine: Machine = {
  project: {
    file: "/project.yaml",
    projectId: PROJECT,
    profileId: "main",
    model: "a-model",
    effort: "high",
    extraProfiles: {},
    approvalCode: false,
    criticalPaths: [],
    passthrough: false,
  },
  build: "build-1",
  linearPlugin: "/plugin",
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

async function waitForExit(pid: number): Promise<void> {
  const deadline = AbortSignal.timeout(2_000);
  while (alive(pid)) await pause(5, undefined, { signal: deadline });
  await pause(10);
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
async function run(
  t: TestContext,
  programs: (log: string) => Supervision["programs"],
  more: Partial<Supervision> = {},
) {
  const log = join(home(t), "log");
  const reported: string[] = [];
  const pids = new Set<number>();
  const stop = new AbortController();
  const { running: onRunning, ...rest } = more;
  const result = await supervise({
    programs: programs(log),
    signal: stop.signal,
    report: (line) => reported.push(line),
    running: async (all) => {
      for (const { pid } of all) pids.add(pid);
      await onRunning?.(all);
    },
    onReady: () => stop.abort(),
    ...rest,
  }).then(
    () => "stopped",
    (error: Error) => error.message,
  );
  assert.deepEqual([...pids].filter(alive), [], "a program is still running");
  return {
    result,
    reported,
    pids: [...pids],
    noted: existsSync(log) ? readFileSync(log, "utf8").trim().split("\n") : [],
  };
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

// Why: without the worker the owner can still see and cancel tickets. Ending everything would take that away, too.
test("a program that has nothing to serve sits out, and only one that may do so", async (t) => {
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
  const { result, noted } = await run(t, programs(true), { onReady, signal: stop.signal });
  assert.deepEqual([result, without], ["stopped", "worker"]);
  assert.deepEqual(noted, ["start api", "start worker", "stop api"]);
  assert.equal((await run(t, programs(false))).result, "worker ended with exit code 75");
});

// Why: workers that sit out must be left out of the runner's plan, while other workers can still serve.
test("startup continues past opt-outs and later stages receive the readiness lines", async (t) => {
  let log: string;
  const { result, noted, reported } = await run(
    t,
    (file) => {
      log = file;
      const optOut = (name: string): Program => ({ ...lasting(name, log, "process.exit(75)"), maySitOut: "continue" });
      return [
        lasting("api", log),
        optOut("worker-a"),
        lasting("worker-b", log),
        optOut("worker-c"),
        ({ ready, satOut }) => {
          assert.deepEqual(satOut, ["worker-a", "worker-c"]);
          assert.deepEqual(ready, [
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
          assert.deepEqual(ready.at(-1), { name: "runner", line: "ready for worker-b" });
          writeFileSync(log, "publish readiness\n", { flag: "a" });
          return [];
        },
      ];
    },
    { onStopping: () => writeFileSync(log, "clear readiness\n", { flag: "a" }) },
  );
  assert.equal(result, "stopped");
  assert.ok(reported.includes("worker-a ended with exit code 75. Startup continues."));
  assert.deepEqual(noted, [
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
test("exit 75 after readiness fails supervision even during a slow PID record", async (t) => {
  const { result, noted, reported } = await run(
    t,
    (log) => [
      lasting("api", log),
      { ...lasting("worker", log, "setImmediate(() => process.exit(75))"), maySitOut: "continue" },
      () => assert.fail("planned a runner after the worker died"),
    ],
    {
      running: async (all) => {
        const worker = all.find(({ name }) => name === "worker");
        if (worker) await waitForExit(worker.pid);
      },
    },
  );
  assert.equal(result, "worker ended with exit code 75");
  assert.ok(reported.includes("[worker] ready"));
  assert.deepEqual(noted, ["start api", "start worker", "stop api"]);
});

// Why: the exit code during teardown cannot turn a readiness deadline into an opt-out.
test("a timeout still fails startup when the stopped worker exits 75", async (t) => {
  const { result, noted } = await run(t, (log) => [
    {
      ...lasting("worker", log, 'process.removeAllListeners("SIGTERM"); process.on("SIGTERM", () => process.exit(75))'),
      maySitOut: "continue",
      ready: /^never$/,
      withinMs: 300,
    },
    lasting("runner", log),
  ]);
  assert.equal(result, "worker was not ready in 0.3 s");
  assert.deepEqual(noted, ["start worker"]);
});

// Why: a planner that fails still has to clear readiness and stop the programs it relied on.
test("a throwing stage runs the stopping hook and tears down earlier programs", async (t) => {
  let log: string;
  const { result, noted } = await run(
    t,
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
  assert.equal(result, "could not plan runner");
  assert.deepEqual(noted, ["start api", "clear readiness", "stop api"]);
});

// Why: cleanup can fail too, but the owner still needs the reason startup failed.
test("a throwing stopping hook preserves the startup failure", async (t) => {
  const { result, noted, reported } = await run(t, (log) => [lasting("api", log), step("worker", "process.exit(2)")], {
    onStopping: () => {
      throw new Error("could not clear readiness");
    },
  });
  assert.equal(result, "worker ended with exit code 2");
  assert.ok(reported.includes("onStopping failed: could not clear readiness"));
  assert.deepEqual(noted, ["start api", "stop api"]);
});

// Why: clearing readiness can take time, and programs must still be up until it finishes.
test("teardown waits for an asynchronous stopping hook", async (t) => {
  const events: string[] = [];
  const { result } = await run(t, (log) => [lasting("api", log)], {
    report: (line) => {
      if (line === "Stopping api") events.push(line);
    },
    onStopping: async () => {
      await pause(0);
      events.push("cleared readiness");
    },
  });
  assert.equal(result, "stopped");
  assert.deepEqual(events, ["cleared readiness", "Stopping api"]);
});

// Why: a stop received while recording a PID takes precedence over a startup result waiting to be handled.
test("stopping during a slow PID record wins over the program's exit", async (t) => {
  const stop = new AbortController();
  const { result } = await run(t, () => [step("worker", "process.exit(2)")], {
    signal: stop.signal,
    running: async ([worker]) => {
      assert.ok(worker);
      await waitForExit(worker.pid);
      stop.abort();
    },
    onReady: () => assert.fail("published readiness after stopping"),
  });
  assert.equal(result, "stopped");
});

// Why: a stop during planning must prevent the programs the stage just returned from starting.
test("stopping inside a stage skips its returned programs", async (t) => {
  const stop = new AbortController();
  const { result, reported, noted } = await run(
    t,
    (log) => [
      lasting("api", log),
      () => {
        stop.abort();
        return [lasting("runner", log)];
      },
    ],
    { signal: stop.signal, onReady: () => assert.fail("published readiness after stopping") },
  );
  assert.equal(result, "stopped");
  assert.ok(!reported.includes("Starting runner"));
  assert.deepEqual(noted, ["start api", "stop api"]);
});

// Why: a failed startup must cancel pending retries even when the failed program takes time to stop.
for (const failure of ["readiness timeout", "PID record failure"]) {
  test(`an aside does not start again during teardown after a ${failure}`, async (t) => {
    t.mock.timers.enable({ apis: ["setTimeout"] });
    const workerStarted = Promise.withResolvers<void>();
    const reported: string[] = [];
    const { result } = await run(
      t,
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
        running: async (all) => {
          if (failure !== "PID record failure" || !all.some(({ name }) => name === "worker")) return;
          await workerStarted.promise;
          throw new Error("could not save worker PID");
        },
        report: (line) => {
          reported.push(line);
          if (line === "[worker] ready") {
            workerStarted.resolve();
            if (failure === "readiness timeout") t.mock.timers.tick(1);
          }
          if (line === "[worker] stopping") {
            t.mock.timers.tick(10);
            setImmediate(() => t.mock.timers.tick(100));
          }
        },
      },
    );
    assert.equal(
      result,
      failure === "readiness timeout" ? "worker was not ready in 0.001 s" : "could not save worker PID",
    );
    assert.ok(reported.includes("[worker] stopping"));
    assert.ok(!reported.includes("Starting board again"));
  });
}

// Why: a program that is gone while its child holds the output open would count as running for as long as that child lives.
test("a program that ends is noticed although something it started keeps its output open", {
  timeout: 20_000,
}, async (t) => {
  const pidFile = join(home(t), "pids");
  // One child in the program's group, and one that left it, which nobody but its parent could find again.
  const leaves = `const { spawn } = require("node:child_process");
    const pids = [false, true].map((detached) => {
      const child = spawn("sleep", ["60"], { stdio: "inherit", detached });
      child.unref();
      return child.pid;
    });
    require("node:fs").writeFileSync(${JSON.stringify(pidFile)}, pids.join(" "));
    process.exit(3);`;
  const { result } = await run(t, () => [step("migration", leaves)]);
  const [inGroup, outside] = readFileSync(pidFile, "utf8").split(" ").map(Number);
  assert.ok(inGroup && outside);
  t.after(() => process.kill(outside, "SIGKILL"));
  assert.match(result, /^migration ended with exit code 3/);
  assert.equal(alive(inGroup), false);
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

// Why: a page that only shows things may never end a ticket. The owner has to hear that it is gone, once and with the
// way to get it back, and a stop still has to find all that runs.
test("a program that the others don't need can fail or end, and the others go on", async (t) => {
  const back = "Start all of it again.";
  const aside = (log: string, more: string): Program => ({ ...lasting("board", log, more), aside: back });
  // It waits until all have started, however slow the computer is.
  const started = join(home(t), "started");
  const dies = `setInterval(() => {
    if (!require("node:fs").existsSync(${JSON.stringify(started)})) return;
    console.error('lost');
    process.exit(4);
  }, 5)`;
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
  const lost = await run(t, (log) => [lasting("api", log), aside(log, dies), lasting("worker", log)], gone.more);
  assert.equal(lost.result, "stopped");
  assert.equal(lost.noted.filter((line) => line === "start board").length, 3);
  assert.deepEqual(lost.noted.slice(-2), ["stop worker", "stop api"]);
  const why = "board ended with exit code 4: lost.";
  assert.deepEqual(
    gone.reported.filter((line) => line.startsWith("board ")),
    [
      ...Array(2).fill(`${why} Everything else goes on. It is started again in 0.01 s`),
      `${why} It stays off, and everything else goes on. ${back}`,
    ],
  );
  assert.deepEqual(gone.offs, [[]]);

  // Killed from outside, it says no reason. What it said when it was ready is none.
  const killed = until(/^board was stopped/);
  await run(t, (log) => [aside(log, 'setTimeout(() => process.kill(process.pid, "SIGKILL"), 50)')], killed.more);
  const last = "board was stopped by SIGKILL. Everything else goes on. It is started again in 0.01 s";
  assert.equal(killed.reported.at(-1), last);

  // It never gets ready, or there is no such program. The next one starts nevertheless.
  const broken = [
    [{ ready: /^never$/, withinMs: 300 }, "was not ready in 0.3 s"],
    [{ command: [join(tmpdir(), "no-such-program")] as const }, "could not start: "],
  ] as const;
  for (const [change, reason] of broken) {
    const never = until(/^\[worker\] ready$/);
    const { result, noted } = await run(
      t,
      (log) => [{ ...aside(log, ""), ...change }, lasting("worker", log)],
      // No second start, which could fall into the stop and be noted after it.
      { ...never.more, againAfterMs: [60_000] },
    );
    assert.equal(result, "stopped");
    assert.ok(noted.includes("start worker") && noted.at(-1) === "stop worker");
    assert.ok(
      never.reported.some((line) => line.startsWith(`board ${reason}`)),
      reason,
    );
  }

  // It runs again after a first failure, and is then stopped with the others.
  const again = until(/^\[board\] ready$/);
  const mark = join(home(t), "mark");
  const once = `const fs = require("node:fs");
    if (!fs.existsSync(${JSON.stringify(mark)})) { fs.writeFileSync(${JSON.stringify(mark)}, ""); process.exit(4); }`;
  const second = await run(t, (log) => [lasting("api", log), aside(log, once)], again.more);
  assert.equal(second.result, "stopped");
  assert.deepEqual(second.noted.toSorted(), ["start api", "start board", "start board", "stop api", "stop board"]);
  assert.deepEqual(again.offs, [["board"]]);

  // Another program that ends still ends everything, also while this one waits for its next start.
  const other = until(/^nothing$/);
  const ended = await run(t, (log) => [aside(log, "process.exit(4)"), lasting("api", log, dies)], {
    ...other.more,
    againAfterMs: [60_000],
  });
  assert.equal(ended.result, "api ended with exit code 4: lost");
});

// Why: Node prints an error as its message, then the stack and an object. The owner once read only "exit code 1: }".
test("a program that ends with a printed error is reported with its message", async (t) => {
  const failure = 'Object.assign(new Error("address in use"), { code: "EADDRINUSE", at: { port: 1 } })';
  for (const code of [`console.error(${failure}); process.exit(1)`, `throw ${failure}`]) {
    const { result } = await run(t, () => [step("API", code)]);
    assert.equal(result, "API ended with exit code 1: Error: address in use");
  }
});

// Why: a warning after the error, or an empty or indented first line, took the place of the reason.
test("a warning, an empty line or an indentation doesn't hide why a program ended", async (t) => {
  const warned = 'console.error("no database"); process.emitWarning("old"); setImmediate(() => process.exit(1))';
  const cases = [
    [warned, "no database"],
    ['console.error("   \\n  no database\\n"); process.exit(1)', "no database"],
    ['console.error("  at start\\nno database\\n  at end"); process.exit(1)', "no database"],
  ] as const;
  for (const [code, reason] of cases) {
    const { result } = await run(t, () => [step("API", code)]);
    assert.equal(result, `API ended with exit code 1: ${reason}`);
  }
});

// Why: after a crash in the middle of a start, only this record says what was left running.
test("a program is recorded before it is ready", async (t) => {
  const recorded: { name: string; pid: number }[] = [];
  const { result, pids } = await run(t, (log) => [{ ...lasting("api", log), ready: /^never$/, withinMs: 300 }], {
    running: (all) => {
      recorded.push(...all);
    },
  });
  assert.equal(result, "api was not ready in 0.3 s");
  assert.deepEqual(
    recorded.map(({ name }) => name),
    ["api"],
  );
  assert.deepEqual(
    pids,
    recorded.map(({ pid }) => pid),
  );
});

// Why: without its record nobody finds a started program again, so it may not outlive the start that failed to write it.
test("a program whose ID can't be recorded is stopped with the others", async (t) => {
  const pids: number[] = [];
  const { result, noted } = await run(t, (log) => [lasting("api", log), lasting("worker", log)], {
    running: (all) => {
      pids.push(...all.map(({ pid }) => pid));
      if (all.length > 1) throw new Error("the disk is full");
    },
  });
  assert.equal(result, "the disk is full");
  assert.ok(noted.includes("stop api"));
  assert.equal(pids.length, 3);
  assert.deepEqual(pids.filter(alive), []);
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
  const programs = plan(places("/home/x/.factory"), stack, machine, caller, {
    stackRuns: false,
    token: "the-login",
    boardToken: "board-login",
  });
  assert.deepEqual(
    programs.map(({ name }) => name),
    ["local stack", "database migration", "project setup", "API", "board", "proxy", "worker", "runner"],
  );
  // Only the board may be gone while the others go on.
  assert.deepEqual(
    programs.flatMap(({ name, aside }) => (aside === undefined ? [] : [name])),
    ["board"],
  );
  // Without these two the API still shows and cancels open tickets. Without anything else nothing works.
  assert.deepEqual(
    programs.flatMap(({ name, maySitOut }) => (maySitOut ? [name] : [])),
    ["worker", "runner"],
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
  const board = programs.find(({ name }) => name === "board")?.env ?? {};
  const ports = [api.FACTORY_API_PORT, api.FACTORY_MCP_PORT, api.FACTORY_RUNNER_PORT, board.FACTORY_BOARD_PORT];
  assert.equal(new Set([...used, ...ports]).size, new Set(used).size + 4);
  assert.equal(board.FACTORY_API_URL, `http://127.0.0.1:${api.FACTORY_API_PORT}`);
  assert.equal(runner.FACTORY_MCP_URL, `http://127.0.0.1:${api.FACTORY_MCP_PORT}/mcp/v1`);
  assert.equal(runner.FACTORY_RUNNER_URL, `http://127.0.0.1:${api.FACTORY_RUNNER_PORT}`);
});

// Why: two factories on one machine with the same names would remove each other's containers.
test("another first port moves every address and gives the machine and the proxy names of their own", () => {
  const made = (env: Record<string, string>) =>
    plan(places("/home/x/.factory"), readStack(config), machine, env, {
      stackRuns: false,
      token: "",
      boardToken: "board-login",
    });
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
  assert.deepEqual(moved.slice(0, 3), ["18090", "18091", "18092"]);
  assert.ok(usual.every((value, index) => value !== undefined && value !== moved[index]));
  for (const FACTORY_PORT of ["", "80", "65533", "8090x"]) assert.throws(() => made({ FACTORY_PORT }), /FACTORY_PORT/);
});

// Older starts used the default channel for the board. A person can now use its old name on a different channel.
test("startup revokes only the old board login and reports it once", async (t) => {
  for (const legacy of [true, false]) {
    const at = places(home(t));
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
    assert.equal(web?.channel, legacy ? "api" : "web");
    const lines: string[] = [];
    const start = () => startLogins(at, {}, (line) => lines.push(line));
    await start();
    const [, previous, other, board] = list();
    assert.deepEqual(previous, { ...web, revoked: legacy });
    assert.deepEqual(other, desk);
    assert.deepEqual([board?.device, board?.channel, board?.revoked], ["factory-board", "web", false]);
    assert.deepEqual(lines, legacy ? ["Revoked the old board login web on channel api."] : []);
    lines.length = 0;
    await start();
    assert.deepEqual(lines, []);
  }
});

// Why: the login decides what is set up in the owner's name, and a worker, a setup and a runner that name the machine,
// the build or the image differently leave every run waiting.
test("only the setup gets the owner's login, and the programs agree on what the setup records", () => {
  const programs = plan(
    places("/home/x/.factory"),
    readStack(config),
    machine,
    { FACTORY_CODEX_PROGRAM: "/bin/codex" },
    { stackRuns: false, token: "secret-login", boardToken: "board-login" },
  );
  const holders = programs.filter(({ env, command }) => JSON.stringify([env, command]).includes("secret-login"));
  assert.deepEqual(
    holders.map(({ name }) => name),
    ["project setup"],
  );
  // The board has another one, so that the owner can end it alone.
  const withBoard = programs.filter(({ env, command }) => JSON.stringify([env, command]).includes("board-login"));
  assert.deepEqual(
    withBoard.map(({ name }) => name),
    ["board"],
  );
  const env = (name: string) => programs.find((program) => program.name === name)?.env ?? {};
  for (const name of ["FACTORY_HOST_ID", "FACTORY_SANDBOX_IMAGE", "FACTORY_DATA_ROOT"])
    assert.equal(new Set(["project setup", "worker", "runner"].map((program) => env(program)[name])).size, 1, name);
  // Without it the worker does not start: it checks a change again that it joined with a branch that moved.
  assert.equal(env("worker").FACTORY_SCANNER, env("runner").FACTORY_SCANNER);
  // The runner stores there what the API shows before an approval.
  assert.equal(env("API").FACTORY_DATA_ROOT, env("runner").FACTORY_DATA_ROOT);
  assert.equal(env("worker").FACTORY_WORKFLOW_BUILD, "build-1");
  assert.equal(env("project setup").FACTORY_WORKFLOW_BUILD, "build-1");
  assert.equal(env("project setup").FACTORY_CODEX_PROGRAM, "/bin/codex");
  assert.equal(env("runner").FACTORY_CODEX_PROGRAM, undefined);
  assert.equal(env("runner").FACTORY_CLAUDE_MODEL, "a-model");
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
  assert.equal(programs[0]?.name, "database migration");

  const services: Record<string, { healthcheck?: unknown }> = JSON.parse(config).services;
  const lines = Object.keys(services)
    .filter((name) => services[name]?.healthcheck)
    .map((Service) => JSON.stringify({ Service, Health: "healthy" }));
  assert.equal(stackState(config, lines.join("\n")), "up");
  assert.equal(stackState(config, ""), "down");
  assert.equal(stackState(config, lines.slice(1).join("\n")), "unclear");
  assert.equal(stackState(config, undefined), "unclear");
});

// Why: a changed setting would replace the password that the database really has, and a planted link would lead a
// secret to another place.
test("a stored password is never replaced, and no link leads a new one away", (t) => {
  const user = home(t);
  assert.equal(factory("secrets", user).status, 0);
  const at = places(join(user, ".factory"));
  const stored = join(at.secrets, "postgres/factory_app");
  prepare(at, { passwords: { factory_app: "first" } });
  prepare(at, { passwords: { factory_app: "first" } });
  assert.throws(() => prepare(at, { passwords: { factory_app: "second" } }), /factory_app differs/);
  assert.equal(readFileSync(stored, "utf8"), "first");

  const away = join(user, "away");
  symlinkSync(away, join(at.secrets, "runner/key.new"));
  prepare(at, { passwords: {} });
  assert.equal(existsSync(away), false);

  // The proxy's folder is opened for every user, so a link must not choose which one that is.
  rmSync(at.proxy, { recursive: true });
  mkdirSync(away, { mode: 0o700 });
  symlinkSync(away, at.proxy);
  assert.throws(() => prepare(at, { passwords: {} }), /real folder/);
  assert.equal(statSync(away).mode & 0o7777, 0o700);
});

// Why: no output may contain the address. One that differs by a single byte from the real one would never be found.
test("the private account file accepts one plain address per provider", (t) => {
  const user = home(t);
  assert.equal(factory("secrets", user).status, 0);
  const at = places(join(user, ".factory"));
  const file = join(at.runner, "account");
  const problem = (content: string, mode = 0o600) => {
    writeFileSync(file, content);
    chmodSync(file, mode);
    return accountProblem(at);
  };
  assert.equal(problem("someone@example.com\n"), undefined);
  assert.match(problem("a@b.co\n") ?? "", /at least 8 bytes/);
  const first = "claude: someone@example.com";
  const second = "codex: other@example.com";
  assert.equal(problem(`${first}\n${second}\n`), undefined);
  assert.equal(problem(`${second}\n${first}`), undefined);
  for (const content of [
    second,
    `${first}\n${first}`,
    `${first}\n${second}\n\n`,
    `${first}\nunknown: other@example.com`,
    `${first}\nother@example.com`,
    `${first}\ncodex: a@b.co`,
    `${first}\ncodex: "other@example.com"`,
    `${first}\ncodex: 'other@example.com'`,
    `${first}\ncodex: <other@example.com>`,
    `${first}\n${second},`,
    `${first}\n${second};`,
    "codex=other@example.com",
    "codex:other@example.com",
    "a@b.co",
  ]) {
    const message = problem(content) ?? "";
    assert.match(message, /must hold one e-mail address per provider/, content);
    assert.doesNotMatch(message, /@/, content);
  }
  for (const content of ["", "someone", "someone@example.com\0", " someone@example.com", "a@b.c\nd@e.f\n", "é@b.c"])
    assert.match(problem(content) ?? "", /one e-mail address/, JSON.stringify(content));
  for (const mode of [0o700, 0o644]) assert.match(problem("a@b.c", mode) ?? "", /chmod 600/);
});

// Why: the owner searches for the message printed at startup or during project setup.
test("the local guide explains account address and profile problems", () => {
  const guide = readFileSync(join(repository, "deploy/local/README.md"), "utf8");
  assert.match(guide, /A provider account address appears in this repository.*Use another account/);
  assert.match(guide, /must hold one e-mail address per provider.*Step 1/);
  assert.match(guide, /has invalid profile settings.*project check/);
  assert.match(guide, /Skipped profile .*Codex could not confirm its settings.*step 2/);
});

// Why: the owner writes this one file, so the example must have every line that a start reads.
test("the project file gives the runner's settings, and a missing line is named", (t) => {
  const user = home(t);
  const at = { ...places(user), home: user };
  const example = readFileSync(join(repository, "deploy/local/project.example.yaml"), "utf8");
  const write = (text: string) => writeFileSync(join(user, "project.yaml"), text);
  write(example);
  assert.match(String(readProject(at)), /angle brackets, in line 5, 10, 30, /);
  write(
    example
      .replace("<uuid>", PROJECT)
      .replace(/<a model[^>]*>/, "a-model")
      .replace(/<[^>]*>/g, "x"),
  );
  assert.deepEqual(readProject(at), { ...machine.project, file: join(user, "project.yaml") });
  write("projectId: x\n");
  assert.match(String(readProject(at)), /needs the lines/);
});

const reviewWithCodex = () =>
  readFileSync(join(repository, "deploy/local/project.example.yaml"), "utf8")
    .replace("<uuid>", PROJECT)
    .replace(/<[^>]*>/g, "example")
    .replace("profileId: main", `"profileId": ${"a".repeat(64)}`)
    .replace("ticket_without_validation", "ticket_with_review")
    .concat("\nprofiles:\n  second: { provider: codex, model: test, effort: low, modelClass: review }\n");

// Why: the runner needs the same profiles as setup, even when YAML quoting or a generated ID matters.
test("only the runner gets the normalized project profiles and its startup limit stays at five minutes", async (t) => {
  const user = home(t);
  const at = places(user);
  const text = reviewWithCodex();
  writeFileSync(join(user, "project.yaml"), text);
  const parsed = parseProjectFile(
    text,
    machineDefaults({ image: machine.image, dataRoot: at.data }, await loadPacks()),
  );
  assert.ok(parsed.ok);
  const project = readProject(at);
  assert.ok(!Array.isArray(project), String(project));
  const bin = home(t);
  const caller = { PATH: `${bin}:${user}`, FACTORY_PROFILES: "canary", OPENAI_API_KEY: "canary", CODEX_HOME: "canary" };
  writeFileSync(join(user, "codex"), "");
  const local = { ...machine, project, claudeProgram: join(bin, "claude") };
  writeFileSync(local.claudeProgram, "");
  const start = (env: NodeJS.ProcessEnv) =>
    plan(at, readStack(config), local, env, {
      stackRuns: true,
      token: "secret",
      boardToken: "board",
    });
  const chosen = join(user, "chosen");
  const programs = start({ ...caller, FACTORY_CODEX_PROGRAM: chosen });
  const runner = programs.find(({ name }) => name === "runner");
  assert.ok(runner);
  assert.deepEqual(
    programs.filter(({ env }) => env.FACTORY_PROFILES).map(({ name }) => name),
    ["runner"],
  );
  assert.ok(!JSON.stringify(runner.env).includes("canary"));
  parseRunnerConfig(runner.env);
  const host = parseHostSettings(runner.env);
  assert.deepEqual(host.profiles, parsed.value.profiles);
  assert.equal(host.profileId, parsed.value.profileId);
  assert.equal(host.codexProgram, chosen);
  assert.equal(programs.find(({ name }) => name === "project setup")?.env.FACTORY_CODEX_PROGRAM, host.codexProgram);
  assert.equal(start(caller).find(({ name }) => name === "runner")?.env.FACTORY_CODEX_PROGRAM, join(user, "codex"));
  assert.equal(runner.withinMs, 300_000);
  const missing = start({ PATH: bin });
  for (const program of ["project setup", "runner"])
    assert.equal(missing.find(({ name }) => name === program)?.env.FACTORY_CODEX_PROGRAM, join(bin, "codex"));
});

// Why: setup must be able to keep an open ticket's pins even after Codex disappears from PATH.
test("a missing Codex program is left to setup but the second account address is still required", (t) => {
  const user = home(t);
  assert.equal(factory("secrets", user).status, 0);
  const at = places(join(user, ".factory"));
  writeFileSync(join(at.runner, "account"), "owner@example.com", { mode: 0o600 });
  writeFileSync(join(at.home, "project.yaml"), reviewWithCodex());
  const { stderr } = factory("up", user, "/bin:/usr/bin");
  assert.match(stderr, /one e-mail address per provider/);
  assert.doesNotMatch(stderr, /FACTORY_CODEX_PROGRAM/);
  assert.ok(!stderr.includes("owner@example.com"));
});

// Why: an owner who never wrote the line has a code, and an update must not take it away. A misspelt value must not
// decide anything.
test("only the owner's own line switches the approval code off, and the API and the worker get what it says", (t) => {
  const user = home(t);
  const at = { ...places(user), home: user };
  const read = (line: string) => {
    writeFileSync(
      join(user, "project.yaml"),
      `projectId: ${PROJECT}\nprofileId: main\nmodel: a-model\neffort: high\n${line}\n`,
    );
    return readProject(at);
  };
  for (const [line, approvalCode] of [
    ["", true],
    ["# approvalCode: false", true],
    ["approvalCode: true", true],
    ["approvalCode: false # a plain yes", false],
  ] as const) {
    const project = read(line);
    assert.ok(!Array.isArray(project), line);
    assert.equal(project.approvalCode, approvalCode, line);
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
    assert.deepEqual(told.sort(), [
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
    assert.match(String(read(line)), /approvalCode: true or approvalCode: false/, line);
});

// Why: with this line a program approves in the owner's place. It must be off unless it is written out, never replace a
// code, and reach both programs, because the worker ends what the API allowed.
test("the project file says whether programs may approve, for the API and the worker alike", (t) => {
  const user = home(t);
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
    assert.ok(!Array.isArray(project), line);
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
    assert.deepEqual(told.sort(), [
      ["API", expected],
      ["worker", expected],
    ]);
  }
  for (const line of ["passthrough:", "passthrough: yes", 'passthrough: "true"'])
    assert.match(String(read(false, line)), /passthrough: true or passthrough: false/, line);
  assert.match(String(read(true, "passthrough: true")), /only you can approve/);
});

// Why: a line that is read wrongly would protect nothing, and nobody would notice.
test("the project file's critical paths reach the worker only, and a wrong line stops the start", (t) => {
  const user = home(t);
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
    assert.ok(!Array.isArray(project), line);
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
    assert.deepEqual(told, [["worker", paths]]);
  }
  for (const line of ["criticalPaths:", "criticalPaths: infra", "criticalPaths: [1]", 'criticalPaths: [""]'])
    assert.match(String(read(line)), /criticalPaths as a list/, line);
  for (const line of ['criticalPaths:["infra"]', "criticalPaths: []\ncriticalPaths: [a]"])
    assert.match(String(read(line)), /can't be read: see line/, line);
});

// Why: whoever wants no code must get through without an authenticator, and whoever wants one must hear at once that it
// isn't set up, however its file was lost.
test("a start asks for the code's setup only where the project file wants a code", (t) => {
  const user = home(t);
  assert.equal(factory("secrets", user).status, 0);
  const example = readFileSync(join(repository, "deploy/local/project.example.yaml"), "utf8").replace(/<[^>]*>/g, "x");
  const said = (text: string) => {
    writeFileSync(join(user, ".factory/project.yaml"), text);
    return factory("up", user, "/bin:/usr/bin").stderr;
  };
  assert.doesNotMatch(said(example), /stepup enroll/);
  assert.match(said(example.replace("approvalCode: false", "approvalCode: true")), /stepup enroll/);
  assert.match(said(example.replace(/^approvalCode: false$/m, "")), /stepup enroll.*\n?.*approvalCode: false/);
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

// The old build still owns the port. The candidate must check the project and tools without starting anything.
test("the update check reports missing prerequisites while the installed factory runs", async (t) => {
  const user = home(t);
  assert.equal(factory("secrets", user).status, 0);
  const at = places(join(user, ".factory"));
  const project = readFileSync(join(repository, "deploy/local/project.example.yaml"), "utf8")
    .replace("<uuid>", PROJECT)
    .replace(/<[^>]*>/g, "value")
    .replace("effort: high", "effort: bogus");
  writeFileSync(join(at.home, "project.yaml"), project);
  const tools = join(user, "tools");
  mkdirSync(tools);
  writeFileSync(join(tools, "docker"), "#!/bin/sh\nexit 1\n", { mode: 0o755 });
  const server = createServer();
  t.after(() => void server.close());
  await once(server.listen(18_790, "127.0.0.1"), "listening");
  const { status, stdout, stderr } = spawnSync(process.execPath, ["deploy/local/check.ts"], {
    cwd: repository,
    env: { HOME: user, PATH: `${tools}:/bin:/usr/bin`, FACTORY_PORT: "18790" },
    encoding: "utf8",
  });
  assert.equal(status, 1);
  assert.equal(stdout, "");
  assert.match(stderr, /effort isn't valid/);
  assert.match(stderr, /Docker does not answer/);
  assert.doesNotMatch(stderr, /Another program uses port/);
  assert.equal(existsSync(join(at.home, "start.lock")), false);
  assert.equal(existsSync(join(at.runner, "key")), false);
});

// Why: the owner should learn everything that is missing at once, and nothing may be started before it is there.
test("a start that can't work says everything that is missing and starts nothing", (t) => {
  const user = home(t);
  const tools = join(user, "tools");
  mkdirSync(tools);
  writeFileSync(join(tools, "docker"), `#!/bin/sh\necho "$1" >> '${user}/calls'\nexit 1\n`);
  chmodSync(join(tools, "docker"), 0o755);
  const { status, stdout, stderr } = factory("up", user, `${tools}:/bin:/usr/bin`, {
    FACTORY_CLAUDE_PROGRAM: "/stand-in",
    FACTORY_TEST_STAND_INS: "allowed",
  });
  // A stand-in in place of the real program would do no work and report it as done.
  assert.match(stderr, /Unset FACTORY_CLAUDE_PROGRAM/);
  assert.match(stderr, /Unset FACTORY_TEST_STAND_INS/);
  assert.equal(status, 1);
  assert.equal(stdout, "");
  assert.match(stderr, /Docker does not answer/);
  assert.match(stderr, /there is no folder .*secrets\. Run: pnpm factory:secrets/);
  // What only the owner can do. Whether there is a code to set up is said in the file that is still missing.
  for (const own of [/runner\/account/, /project\.yaml/]) assert.match(stderr, own);
  assert.doesNotMatch(stderr, /stepup enroll/);
  assert.match(stderr, /Claude program is not installed/);
  assert.match(stderr, /No Claude plugin brings Linear/);
  // It asked and changed nothing.
  assert.deepEqual(new Set(readFileSync(join(user, "calls"), "utf8").trim().split("\n")), new Set(["info", "context"]));
  assert.equal(existsSync(join(user, ".factory")), false);
});

// Why: two starts at once would both find nothing running, and the second would replace the first one's key. The ports
// don't tell: each of the two can have its own.
test("while one start runs, a second one in the same home is refused whatever its ports, and a crash frees the home", async (t) => {
  const user = home(t);
  assert.equal(factory("secrets", user).status, 0);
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
  t.after(() => holder.kill("SIGKILL"));
  await once(holder.stdout, "data");
  const second = () => factory("up", user, "/bin:/usr/bin", { FACTORY_PORT: "18090" });
  const refused = second();
  assert.equal(refused.status, 1);
  assert.match(refused.stderr, /Another start of the factory runs/);
  assert.doesNotMatch(refused.stderr, /can't start yet/);
  holder.kill("SIGKILL");
  await once(holder, "exit");
  assert.match(second().stderr, /can't start yet/);
});

// Why: the programs refuse a password or a login that others can read, but only after the whole stack has started, or
// at the first approval.
test("a start names every folder and file that others can read, with the command that closes it", (t) => {
  const user = home(t);
  assert.equal(factory("secrets", user).status, 0);
  const at = places(join(user, ".factory"));
  prepare(at, { passwords: { factory_app: "a", factory_migrator: "b" } });
  mkdirSync(join(at.secrets, "stepup"), { mode: 0o700 });
  const files = [join(at.secrets, "stepup/owner"), join(at.logins, "logins")];
  for (const file of files) writeFileSync(file, "x", { mode: 0o600 });
  // A Mac puts this into every folder that its owner opens. No store reads it.
  for (const folder of [at.logins, at.secrets]) writeFileSync(join(folder, ".DS_Store"), "", { mode: 0o644 });
  const problems = () => factory("up", user, "/bin:/usr/bin").stderr.match(/chmod \d+ '[^']+'/g) ?? [];
  assert.deepEqual(problems(), []);
  mkdirSync(join(at.logins, ".writer"));
  assert.match(factory("up", user, "/bin:/usr/bin").stderr, /login command .* rmdir '.*\/logins\/\.writer'/);
  const open = [...files, join(at.secrets, "postgres/factory_migrator")];
  for (const file of open) chmodSync(file, 0o644);
  chmodSync(join(at.secrets, "stepup"), 0o755);
  chmodSync(at.home, 0o755);
  assert.deepEqual(
    problems().toSorted(),
    [
      ...open.map((file) => `chmod 600 '${file}'`),
      `chmod 700 '${join(at.secrets, "stepup")}'`,
      `chmod 700 '${at.home}'`,
    ].toSorted(),
  );
  assert.match(factory("secrets", user).stderr, /other users can open .*chmod 700/);
});

// Why: the board only shows things. A port that it can't have is a reason to go without it, not to start nothing.
test("a start goes on when another program uses the board's port, and only then", async (t) => {
  const [board, api] = [createServer(), createServer()];
  t.after(() => [board, api].map((other) => other.close()));
  await once(board.listen(18_793, "127.0.0.1"), "listening");
  const user = home(t);
  assert.equal(factory("secrets", user).status, 0);
  const problems = () => factory("up", user, "/bin:/usr/bin", { FACTORY_PORT: "18790" }).stderr;
  const without = problems();
  assert.match(without, /can't start yet/);
  assert.doesNotMatch(without, /Another program uses port/);
  await once(api.listen(18_790, "127.0.0.1"), "listening");
  assert.match(problems(), /Another program uses port 18790/);
});

// Why: a code opens the board. Entered while another program holds the board's address, it is given away.
test("a code comes with a warning as long as the board doesn't run", (t) => {
  const user = home(t);
  assert.equal(factory("secrets", user).status, 0);
  const code = () => factory("board", user).stdout;
  const warning = /The board doesn't run now\. Enter the code only once pnpm factory:up has named/;
  assert.match(code(), warning);
  const since = execFileSync("ps", ["-o", "lstart=", "-p", String(process.pid)], { encoding: "utf8" }).trim();
  const runs = (name: string) =>
    writeFileSync(join(user, ".factory/running.json"), JSON.stringify([{ name, pid: process.pid, since }]));
  runs("board");
  const without = code();
  assert.match(without, /enter this code: [A-Z0-9]{4}-[A-Z0-9]{4}\n/);
  assert.doesNotMatch(without, warning);
  runs("API");
  assert.match(code(), warning);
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

// Why: an open ticket stays with the build it started on. A new file is new code, so it must not pass for the same build.
test("the build's name changes with every file that Git doesn't ignore, and only then", async (t) => {
  const folder = home(t);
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
  assert.match(clean ?? "", /^[0-9a-f]{12}$/);
  write("run.log", "ignored");
  assert.equal(await build(), clean);

  const seen = [clean];
  const isNew = async () => {
    const now = await build();
    assert.match(now ?? "", /^[0-9a-f]{12}-[0-9a-f]{12}$/);
    assert.ok(!seen.includes(now));
    assert.equal(await build(), now);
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
  assert.equal(await build(), clean);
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

function projectLauncher(t: TestContext) {
  const user = home(t);
  writeFileSync(
    join(user, "docker"),
    `#!/bin/sh
test -z "$FACTORY_TOKEN" || exit 1
case "$1" in
  compose) echo '{"services":{"postgres":{"environment":{"POSTGRES_DB":"demo"},"ports":[{"published":5543}]},"temporal":{"ports":[{"published":7233}]},"postgres-bootstrap":{"environment":{}}}}' ;;
  image) touch "$HOME/inspected" ;;
  *) exit 1 ;;
esac`,
    { mode: 0o700 },
  );
  const run = `
    import { places, runProject } from "./deploy/local/factory.ts";
    process.exitCode = await runProject([process.argv[2]], places(process.env.HOME), process.env, process.argv[1]);
  `;
  const env = { HOME: user, PATH: `${user}:${process.env.PATH}`, FACTORY_TOKEN: "synthetic", OTHER: "unrelated" };
  const operator = join(user, "operator.mjs");
  return { user, operator, env, args: ["--input-type=module", "--eval", run, operator] };
}

// Reading stored projects must work even when the services or sandbox cannot start.
test("the project launcher needs only the database and login settings", (t) => {
  const { user, operator, env: caller, args } = projectLauncher(t);
  writeFileSync(operator, `console.log(JSON.stringify({args: process.argv.slice(2), env: process.env}));`);
  const result = spawnSync(process.execPath, [...args, "inventory"], {
    cwd: repository,
    env: { ...caller, FACTORY_PORT: "invalid" },
    encoding: "utf8",
    timeout: 15_000,
  });
  assert.equal(result.status, 0, result.stderr);
  const { env, args: received } = JSON.parse(result.stdout);
  assert.deepEqual(received, ["project", "inventory"]);
  assert.equal(env.OTHER, undefined);
  assert.equal(env.FACTORY_TOKEN, "synthetic");
  assert.equal(existsSync(join(user, "inspected")), false);
  assert.equal(env.FACTORY_LOGIN_ROOT, join(user, "logins"));
  assert.equal(env.FACTORY_SECRETS_ROOT, join(user, "secrets"));
  assert.deepEqual(
    Object.keys(env)
      .filter((name) => name.startsWith("FACTORY_"))
      .sort(),
    ["FACTORY_LOGIN_ROOT", "FACTORY_SECRETS_ROOT", "FACTORY_TOKEN"],
  );
  assert.equal(env.TEMPORAL_ADDRESS, undefined);
  assert.deepEqual([env.PGHOST, env.PGPORT, env.PGDATABASE], ["127.0.0.1", "5543", "demo"]);
});

// The child must be able to hide input at the terminal. The stand-in asks for a code even though these reads never do.
test("the project launcher forwards the terminal and exit status", (t) => {
  const { operator, env, args } = projectLauncher(t);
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
  assert.equal(result.status, 2, result.stderr || result.stdout);
});

// A disposable checkout runs the real launcher and supervisor. Only the programs they call are stand-ins.
function recoveryHome(t: TestContext) {
  const user = home(t);
  const at = places(join(user, ".factory"));
  const root = join(user, "checkout");
  const file = (name: string) => {
    const path = join(root, name);
    mkdirSync(dirname(path), { recursive: true });
    return path;
  };
  const put = (name: string, text: string) => writeFileSync(file(name), text, { mode: 0o700 });
  const putJson = (name: string, value: unknown) => put(name, JSON.stringify(value));
  for (const name of ["factory.ts", "recovery.ts", "supervisor.ts"])
    copyFileSync(join(import.meta.dirname, "..", name), file(`deploy/local/${name}`));
  for (const path of [
    "packages/features",
    "packages/contracts",
    "packages/domain",
    "packages/platform/temporal/src/routes.ts",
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
    import { appendFileSync } from "node:fs";
    const [, , command, verb] = process.argv;
    if (command) {
      appendFileSync(process.env.HOME + "/checkout/calls", command + " " + verb + "\\n");
      console.log(verb === "list" ? "[]" : "ok");
    } else { ${ready("Listening on loopback")} }`,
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
    FACTORY_SANDBOX_IMAGE: machine.image,
    FACTORY_LINEAR_PLUGIN: "/plugin",
    FACTORY_PORT: "29560",
  };
  const command = (verb: string) => [file("deploy/local/factory.ts"), verb];
  const run = (verb: string) =>
    spawnSync(process.execPath, command(verb), { cwd: root, env, encoding: "utf8", timeout: 15_000 });
  assert.equal(run("secrets").status, 0);
  writeFileSync(join(at.runner, "account"), "owner@example.com", { mode: 0o600 });
  writeFileSync(
    join(at.home, "project.yaml"),
    `projectId: ${PROJECT}\nprofileId: main\nmodel: model\neffort: high\napprovalCode: false\n`,
  );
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
  async function start(verb: string) {
    put("calls", "");
    const child = spawn(process.execPath, command(verb), { cwd: root, env, timeout: 15_000 });
    let text = "";
    child.stderr.on("data", (chunk) => {
      text += chunk;
    });
    child.stdout.on("data", (chunk) => {
      text += chunk;
      if (String(chunk).includes("The factory runs")) child.kill("SIGINT");
    });
    const [code] = await once(child, "close");
    assert.equal(code, 0, text);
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
  return { at, run, start, check, put, putJson, snapshot, volumes, containers, healthy, compose };
}

// Why: an ordinary start can change open work. A recovery must wait for Postgres, skip setup and let the
// relay deliver owner commands even if the runner has no agent.
test("resume checks the saved installation and starts only the existing services in order", async (t) => {
  const { at, start, put, putJson, run, volumes } = recoveryHome(t);
  assert.match(run("resume").stderr, /No readable record/);
  const setup = await start("up");
  assert.match(setup.calls, /migrate\nproject setup/);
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
  const { start, put, putJson } = recoveryHome(t);
  await start("up");
  put("mounted", "");
  put("fail", "Database inventory stopped. The database schema is newer than this build.");
  const { text } = await start("resume");
  assert.match(text, /Waiting: .*schema is newer.*Recovery check: incomplete.*Starting API.*Starting board/s);
  assert.match(text, /The factory runs without its proxy, runner and worker/);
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
  drift({ Config: { ...temporal.Config, Image: machine.image } });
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
