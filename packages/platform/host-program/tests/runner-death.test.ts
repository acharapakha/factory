import { afterEach, expect, jest, mock, onTestFinished, spyOn, test } from "bun:test";
import { type ChildProcess, spawn } from "node:child_process";
import { subscribe, unsubscribe } from "node:diagnostics_channel";
import { once } from "node:events";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { launch, openTurn } from "@acharapakha/factory-platform/host-program";

afterEach(() => {
  mock.restore();
  jest.useRealTimers();
});

function alive(id: number) {
  try {
    process.kill(id, 0);
    return true;
  } catch {
    return false;
  }
}

async function until(holds: () => boolean, what: string) {
  const deadline = Date.now() + 5_000;
  while (!holds()) {
    if (Date.now() >= deadline) expect.unreachable(what);
    await delay(5);
  }
}

// The runner writes whole lines synchronously. Its first two children are the group leader and its watcher.
async function run(
  mode: string,
  during?: (see: (line: string) => boolean, kill: () => void, children: () => number[]) => Promise<void>,
) {
  const runner = spawn(process.execPath, ["doomed-runner.ts", mode], {
    cwd: import.meta.dirname,
    stdio: ["ignore", "pipe", "inherit"],
  });
  const closed = once(runner, "close");
  const children = () => Array.from(lines.matchAll(/^child (\d+)\n/gm), (match) => Number(match[1]));
  let lines = "";
  runner.stdout.setEncoding("utf8").on("data", (chunk: string) => {
    lines += chunk;
  });
  const see = (line: string) => lines.includes(line);
  const kill = () => runner.kill("SIGKILL");
  const left = () => {
    const [leader, watcher] = children();
    const child = Number(/^running \d+ (\d+)$/m.exec(lines)?.[1]);
    return [leader, watcher, child, leader && -leader].filter((id): id is number => !!id && alive(id));
  };
  try {
    await during?.(see, kill, children);
    await until(() => runner.exitCode !== null || runner.signalCode !== null, "runner stayed");
    const [code, signal] = await closed;
    if (["exit", "turn", "seven", "zero", "signal"].includes(mode)) expect(code, lines).toBe(0);
    else expect(signal, lines).toBe("SIGKILL");
    await until(() => !left().length, `left ${left()} after ${mode}\n${lines}`);
    if (mode === "other") {
      const other = children()[2];
      if (!(other && alive(other))) expect.unreachable();
    }
    return lines;
  } finally {
    kill();
    await closed;
    const other = mode === "other" ? children()[2] : undefined;
    const remaining = left();
    if (other && alive(other)) remaining.push(other);
    for (const id of remaining) {
      try {
        process.kill(id, "SIGKILL");
      } catch {
        // Already gone.
      }
    }
    await until(() => !remaining.some(alive), "cleanup failed");
  }
}

for (const mode of ["kill", "exit", "other"]) {
  test(`the program and its child end with the runner (${mode})`, async () => {
    await run(mode, async (see, kill) => {
      await until(() => see(mode === "other" ? "another" : "running "), "program never started");
      if (mode !== "exit") kill();
    });
  });
}

// Cover both sides of the gate. The last round waits for proof that the program got through.
test("death throughout startup leaves no gate, program or watcher", async () => {
  let started = 0;
  for (let round = 0; round < 40; round++) {
    const lines = await run("kill", async (see, kill) => {
      await until(() => see("starting"), "runner never started");
      const deadline = Date.now() + round;
      await until(() => see("running ") || (round < 39 && Date.now() >= deadline), "start");
      kill();
    });
    if (lines.includes("running ")) started++;
  }
  if (!(started > 0)) expect.unreachable();
});

// A group signal can miss a child in the middle of a fork.
test("the runner dies immediately after interrupting a program that keeps forking", async () => {
  for (let round = 0; round < 40; round++)
    await run("interrupt", async (see) => until(() => see("running "), "no interrupt"));
});

test("a lost watcher stops the turn and reports a transient failure", async () => {
  const lines = await run("turn", async (see, _, children) => {
    await until(() => see("running "), "program never started");
    const watcher = children()[1];
    if (!watcher) expect.unreachable();
    process.kill(watcher, "SIGKILL");
  });
  expect(lines).toMatch(/"errorClass":"transient","detail":"watcher_lost"/);
});

// A normal end needs no forced exit of the runner, and the gate must preserve the program's status.
test("independent watchers retire on exit and on a signal", async () => {
  await Promise.all(
    ["zero", "seven", "signal"].map(async (mode) => {
      const lines = await run(mode);
      if (lines.match(/^child /gm)?.length !== 2) expect.unreachable();
      if (!lines.endsWith(`ended ${{ zero: 0, seven: 7, signal: null }[mode]}\n`)) expect.unreachable(lines);
    }),
  );
});

// A successful spawn alone says nothing about whether the watcher ran its script.
test("a silent watcher times out without letting the program start", async () => {
  const cwd = mkdtempSync(join(tmpdir(), "gate-"));
  const children: ChildProcess[] = [];
  function intercept(message: unknown) {
    const { process: child, options } = message as { process: ChildProcess; options: { args: string[] } };
    children.push(child);
    if (children.length === 2) options.args[2] = "read -r end";
  }
  const channel = "tracing:child_process.spawn:start";
  subscribe(channel, intercept);
  onTestFinished(() => {
    unsubscribe(channel, intercept);
    for (const child of children) child.kill("SIGKILL");
    rmSync(cwd, { force: true, recursive: true });
  });
  const command = { path: "/bin/sh", args: ["-c", ": > started"], env: {}, cwd, input: "" };
  await expect(launch(command)).rejects.toMatchObject({ errorClass: "transient", reason: "watcher_lost" });
  if (children.length !== 2) expect.unreachable();
  await until(() => children.every((child) => child.signalCode || child.exitCode !== null), "process stayed at gate");
  if (existsSync(join(cwd, "started"))) expect.unreachable();
}, 5_000);

// Reach both deadlines before Node can deliver the real child's exit.
test("a stop that timed out can confirm the program's later exit", async () => {
  const running = await launch({ path: "/bin/cat", args: [], env: {}, cwd: "/", input: null });
  jest.useFakeTimers();
  try {
    const stopped = expect(running.stop()).rejects.toMatchObject({ reason: "process_left_behind" });
    jest.advanceTimersByTime(1000);
    await new Promise<void>((resolve) => process.nextTick(resolve));
    jest.advanceTimersByTime(10_000);
    await stopped;
  } finally {
    jest.useRealTimers();
  }
  await running.ended;
  await running.stop();
});

// When the leader exits first, the watcher may finish clearing its group after the runner's deadline.
test("a later stop can confirm the group disappeared after the leader exited", async () => {
  const running = await launch({
    path: "/bin/sh",
    args: ["-c", "read go; /bin/sleep 2 &"],
    env: {},
    cwd: "/",
    input: null,
  });
  let now = Date.now();
  const clock = spyOn(Date, "now").mockImplementation(() => (now += 6000));
  running.send("go\n");
  running.send(null);
  try {
    await expect(running.ended).rejects.toMatchObject({ reason: "process_left_behind" });
  } finally {
    clock.mockRestore();
  }
  await delay(100);
  await running.stop();
});

// Let both the group deadline and the output deadline pass before Node sees the pipe close.
test("a slow group holding output can still be closed after the watcher takes over", async () => {
  const command = { path: "/bin/sh", args: ["-c", "/bin/sleep 2 &"], env: {}, cwd: "/" };
  // Deliver real signals, but keep reporting the group present through the first close.
  const { kill } = process;
  const group = spyOn(process, "kill").mockImplementation(
    (id: number, signal?: NodeJS.Signals | number) => signal === 0 || kill(id, signal),
  );
  let now = Date.now();
  const clock = spyOn(Date, "now").mockImplementation(() => (now += 6000));
  const handle = openTurn({
    prepare: async () => ({ command, program: null }),
    format: () => "",
    async *read({ running }) {
      jest.useFakeTimers();
      await expect(running.ended).rejects.toMatchObject({ reason: "process_left_behind" });
      clock.mockRestore();
      for (let i = 0; i < 100; i++) {
        jest.advanceTimersByTime(100);
        await Promise.resolve();
      }
      jest.useRealTimers();
      yield* running.output;
      return { type: "turn.completed", stopReason: "end" } as const;
    },
  });
  const events = handle.turn({ sequence: 1, batch: "", objective: { text: "go" }, messages: [], possiblySeen: false });
  expect((await events.next()).value).toStrictEqual({
    type: "error",
    errorClass: "fatal",
    detail: "process_left_behind",
  });
  await expect(handle.close()).rejects.toMatchObject({ reason: "process_left_behind" });
  group.mockRestore();
  await delay(100);
  await handle.close();
});
