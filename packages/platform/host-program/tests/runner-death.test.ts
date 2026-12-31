import { afterEach, describe, expect, it, mock, spyOn } from "bun:test";
// biome-ignore lint/style/noRestrictedImports: Extend the testkit mock with the gate control descriptor.
import * as childProcess from "node:child_process";
import { once } from "node:events";
import { Socket } from "node:net";
import timers from "node:timers/promises";
import { launch, openTurn } from "@acharapakha/factory-platform/host-program";
import { type Answer, standInFor } from "@acharapakha/factory-testkit-processes";

const command = { path: "/bin/cat", args: [], env: {}, cwd: "/", input: null };
const input = { sequence: 1, batch: "", objective: { text: "work" }, messages: [], possiblySeen: false };

class GateControl extends Socket {
  readonly release = Promise.withResolvers<string>();

  override _write(chunk: Buffer, _encoding: BufferEncoding, done: (error?: Error | null) => void) {
    this.release.resolve(chunk.toString());
    done();
  }
}

function pid(child: childProcess.ChildProcess) {
  if (child.pid === undefined) throw new Error("Missing stand-in PID");
  return child.pid;
}

function processGroup(name = "default", { manual = false, holdGroup = false } = {}) {
  const control = new GateControl();
  const gateAnswer = Promise.withResolvers<Answer>();
  const watcherAnswer = Promise.withResolvers<Answer>();
  const watching = Promise.withResolvers<void>();
  const timeout = new AbortController();
  const calls: Array<{ args: readonly string[]; options: childProcess.SpawnOptions }> = [];
  let gate: childProcess.ChildProcessWithoutNullStreams;
  let watcher: childProcess.ChildProcessWithoutNullStreams;
  let present = true;

  return {
    name,
    calls,
    control,
    gateAnswer,
    watcherAnswer,
    watching: watching.promise,
    timeout,
    command: { ...command, env: { TEST_GROUP: name } },
    get gate() {
      return gate;
    },
    get watcher() {
      return watcher;
    },
    attach(child: childProcess.ChildProcessWithoutNullStreams, isGate: boolean) {
      // A signal sent during startup reports the child's exit after launch handles the timeout.
      if (manual) {
        const kill = child.kill.bind(child);
        child.kill = (signal) => {
          queueMicrotask(() => kill(signal));
          return true;
        };
      }
      if (isGate) {
        gate = child;
        Object.assign(gate, { stdio: [gate.stdin, gate.stdout, gate.stderr, control] });
      } else {
        watcher = child;
        let message = "";
        watcher.stdin.on("data", (chunk: Buffer) => (message += chunk.toString()));
        watcher.stdin.once("finish", () => {
          if (message === "done\n") watcherAnswer.resolve({ status: 0 });
        });
      }
    },
    acknowledge() {
      setImmediate(() => {
        watching.resolve();
        if (!manual) {
          control.emit("data", Buffer.from("+"));
          watcher.stdout.emit("data", Buffer.from("+"));
        }
      });
    },
    signal(signal: string | number) {
      if (!present) throw Object.assign(new Error("No such group"), { code: "ESRCH" });
      if (signal === "SIGKILL" && !holdGroup) {
        present = false;
        gateAnswer.resolve({ signal });
      }
    },
    disappear() {
      present = false;
    },
    finish(answer: Answer, childRemains = holdGroup) {
      present = childRemains;
      gateAnswer.resolve(answer);
    },
  };
}

function installPrograms(...fixtures: ReturnType<typeof processGroup>[]) {
  const byName = new Map(fixtures.map((fixture) => [fixture.name, fixture]));
  const groups = new Map<number, ReturnType<typeof processGroup>>();
  const signals: Array<[number, string | number]> = [];
  const originalTimeout = AbortSignal.timeout;
  const [first] = fixtures;
  if (first && fixtures.length === 1) {
    spyOn(AbortSignal, "timeout").mockImplementation((ms) =>
      ms === 2_000 ? first.timeout.signal : originalTimeout(ms),
    );
  }

  function fixtureFor(args: readonly string[], group: string | undefined) {
    const fixture = args[2] === "gate" ? byName.get(group ?? "default") : groups.get(Number(args[3]));
    if (!fixture || (args[2] !== "gate" && args[2] !== "watch")) {
      throw new Error(`Unexpected shell arguments: ${args.join(" ")}`);
    }
    return fixture;
  }

  standInFor({
    sh: ({ args, env }) => {
      const fixture = fixtureFor(args, env.TEST_GROUP);
      if (args[2] === "gate") return fixture.gateAnswer.promise;
      fixture.acknowledge();
      return fixture.watcherAnswer.promise;
    },
  });
  const spawn = childProcess.spawn;
  const mockedProcess: {
    spawn(
      path: string,
      args: readonly string[],
      options: childProcess.SpawnOptions,
    ): childProcess.ChildProcessWithoutNullStreams;
  } = childProcess;
  spyOn(mockedProcess, "spawn").mockImplementation((path, args, options) => {
    const fixture = fixtureFor(args, options.env?.TEST_GROUP);
    fixture.calls.push({ args, options });
    const child = spawn(path, args, { ...options, stdio: "pipe" });
    const isGate = args[2] === "gate";
    fixture.attach(child, isGate);
    if (isGate) groups.set(pid(child), fixture);
    return child;
  });

  spyOn(process, "kill").mockImplementation((id, signal = 0) => {
    signals.push([id, signal]);
    const fixture = groups.get(-id);
    if (!fixture) throw Object.assign(new Error("No such group"), { code: "ESRCH" });
    fixture.signal(signal);
    return true;
  });
  return { groups, signals };
}

function programs(options?: Parameters<typeof processGroup>[1]) {
  const fixture = processGroup("default", options);
  return Object.assign(fixture, installPrograms(fixture));
}

function checkWatcherSetup(fake: ReturnType<typeof processGroup>) {
  const [gate, watcher] = fake.calls;
  expect(fake.calls).toHaveLength(2);
  expect(gate?.options).toMatchObject({ detached: true, stdio: ["pipe", "pipe", "ignore", "pipe"] });
  expect(gate?.args.slice(2)).toEqual(["gate", command.path]);
  expect(gate?.args[1]).toContain('read -r go <&3 && [ "$go" = go ] || exit 1');
  expect(gate?.args[1]).toContain('exec "$@"');
  expect(watcher?.options).toMatchObject({ detached: true, stdio: ["pipe", "pipe", "ignore"] });
  expect(watcher?.args.slice(2)).toEqual(["watch", String(fake.gate.pid)]);
  expect(watcher?.args[1]).toContain('read -r end && [ "$end" = done ] && exit 0');
  expect(watcher?.args[1]).toContain('kill -s KILL -- "-$1"');
}

function passGroupDeadline() {
  let now = Date.now();
  return spyOn(Date, "now").mockImplementation(() => (now += 6000));
}

describe("runner death", () => {
  afterEach(() => mock.restore());

  for (const mode of ["kill", "exit", "other"]) {
    it(`the program and its child end with the runner (${mode})`, async () => {
      const fake = programs();
      const running = await launch(command);
      checkWatcherSetup(fake);
      expect(await fake.control.release.promise).toBe("go\n");
      const wait = timers.setTimeout;
      spyOn(timers, "setTimeout").mockImplementation(
        <T>(ms?: number, value?: T, options?: Parameters<typeof wait>[2]) =>
          ms === 5 ? Promise.resolve(value as T) : wait(ms, value, options),
      );
      const other = processGroup("unrelated");
      if (mode === "other") fake.groups.set(pid(fake.watcher) + 1, other);
      if (mode === "exit") {
        fake.finish({ status: 0 }, true);
        expect(await running.ended).toBe(0);
        await running.stop();
      } else {
        const dismissal = once(fake.watcher.stdin, "finish");
        const stopped = running.stop();
        // The watcher still owns the group while the interrupt is in flight.
        expect(fake.watcher.stdin.writableEnded).toBe(false);
        fake.finish({ signal: "SIGKILL" }, true);
        await stopped;
        await dismissal;
      }
      if (mode === "other") expect(() => other.signal(0)).not.toThrow();
      expect(fake.signals).toContainEqual([-pid(fake.gate), "SIGKILL"]);
      expect(fake.signals.every(([id]) => id === -pid(fake.gate))).toBe(true);
    });
  }

  it("death throughout startup leaves no gate, program or watcher", async () => {
    for (let round = 0; round < 40; round++) {
      const fake = programs({ manual: true });
      const launching = launch(command);
      const failed = launching.catch((error: unknown) => error);
      await fake.watching;
      checkWatcherSetup(fake);
      const phase = round === 39 ? 3 : round % 4;
      if (phase === 1 || phase === 3) fake.control.emit("data", Buffer.from("+"));
      if (phase === 2) fake.watcher.stdout.emit("data", Buffer.from("+"));
      if (phase === 3) {
        expect(fake.control.writableEnded).toBe(false);
        fake.watcher.stdout.emit("data", Buffer.from("+"));
        const running = await launching;
        expect(await fake.control.release.promise).toBe("go\n");
        fake.finish({ status: 0 });
        await running.ended;
        await running.stop();
      } else {
        await new Promise<void>((resolve) => setImmediate(resolve));
        expect(fake.control.writableEnded).toBe(false);
        fake.timeout.abort();
        expect(await failed).toMatchObject({ reason: "watcher_lost" });
        expect(fake.gate.signalCode).toBe("SIGKILL");
        expect(fake.watcher.signalCode).toBe("SIGKILL");
      }
      mock.restore();
    }
  });

  it("the runner dies immediately after interrupting a program that keeps forking", async () => {
    const fake = programs();
    const running = await launch(command);
    const stopped = running.stop();
    expect(fake.signals).toEqual([[-pid(fake.gate), "SIGINT"]]);
    expect(fake.watcher.stdin.writableEnded).toBe(false);
    expect(fake.calls[1]?.args[1]).toContain('while [ "$tries" -gt 0 ] && kill -s KILL -- "-$1"');
    expect(fake.calls[1]?.args[1]).toContain("tries=$((tries - 1))");
    fake.finish({ signal: "SIGKILL" });
    await stopped;
  });

  it("a lost watcher stops the turn and reports a transient failure", async () => {
    const fake = programs();
    const handle = openTurn({
      prepare: async () => ({ command, program: null }),
      format: () => "",
      async *read({ running }) {
        for await (const chunk of running.output) yield Buffer.from(chunk).toString();
        return { type: "turn.completed", stopReason: "end" };
      },
    });
    const events = handle.turn(input);
    const started = events.next();
    await fake.watching;
    fake.gate.stdout.push(Buffer.from("running"));
    expect((await started).value).toBe("running");
    fake.watcher.kill("SIGKILL");
    expect((await events.next()).value).toEqual({ type: "error", errorClass: "transient", detail: "watcher_lost" });
    await handle.close();
    expect(fake.signals).toContainEqual([-pid(fake.gate), "SIGKILL"]);
  });

  // Why: a stop closes the pipe. What was still in it was never searched, so nobody may go on from the files.
  for (const late of [true, false])
    it(`a stop ${late ? "before" : "after"} the whole output was read ${late ? "leaves it" : "doesn't leave it"} unread`, async () => {
      const fake = programs();
      const handle = openTurn({
        prepare: async () => ({ command, program: null }),
        format: () => "",
        async *read({ running }) {
          for await (const chunk of running.output) yield Buffer.from(chunk).toString();
          return { type: "turn.completed", stopReason: "end" };
        },
      });
      const events = handle.turn(input);
      const started = events.next();
      await fake.watching;
      fake.gate.stdout.push(Buffer.from("running"));
      expect((await started).value).toBe("running");
      const rest = late ? undefined : events.next();
      const stopped = handle.interrupt("stop");
      if (late) fake.gate.stdout.push(Buffer.from("never read"));
      fake.finish({ signal: "SIGINT" });
      await stopped;
      const last = await (rest ?? events.next());
      expect(last.value).toEqual({ type: "error", errorClass: "transient", detail: "interrupted_stop" });
      expect(handle.unread()).toBe(late);
    });

  // Why: a reader that has its verdict early leaves lines behind that nobody searched.
  it("a reader that leaves before the end leaves the output unread", async () => {
    const fake = programs();
    const handle = openTurn({
      prepare: async () => ({ command, program: null }),
      format: () => "",
      async *read({ running }) {
        for await (const chunk of running.output) {
          yield Buffer.from(chunk).toString();
          break;
        }
        return { type: "error", errorClass: "transient", detail: "session_unknown" };
      },
    });
    const events = handle.turn(input);
    const first = events.next();
    await fake.watching;
    fake.gate.stdout.push(Buffer.from("refused\nmore"));
    expect((await first).value).toBe("refused\nmore");
    const last = events.next();
    fake.finish({ status: 1 });
    expect((await last).value).toMatchObject({ detail: "session_unknown" });
    expect(handle.unread()).toBe(true);
  });

  it("independent watchers retire on exit and on a signal", async () => {
    const runs = [
      { fake: processGroup("zero"), answer: { status: 0 }, code: 0 },
      { fake: processGroup("seven"), answer: { status: 7 }, code: 7 },
      { fake: processGroup("signal"), answer: { signal: "SIGTERM" }, code: null },
    ] as const;
    installPrograms(...runs.map(({ fake }) => fake));
    await Promise.all(
      runs.map(async ({ fake, answer, code }) => {
        const running = await launch(fake.command);
        checkWatcherSetup(fake);
        const dismissed: string[] = [];
        fake.watcher.stdin.on("data", (chunk: Buffer) => dismissed.push(chunk.toString()));
        const retired = once(fake.watcher, "exit");
        fake.finish(answer);
        expect(await running.ended).toBe(code);
        expect(await retired).toEqual([0, null]);
        expect(dismissed).toEqual(["done\n"]);
        await running.stop();
      }),
    );
  });

  it("a silent watcher times out without letting the program start", async () => {
    const fake = programs({ manual: true });
    const launched = expect(launch(command)).rejects.toMatchObject({ errorClass: "transient", reason: "watcher_lost" });
    await fake.watching;
    fake.control.emit("data", Buffer.from("+"));
    fake.timeout.abort();
    await launched;
    expect(fake.calls).toHaveLength(2);
    expect(fake.gate.signalCode).toBe("SIGKILL");
    expect(fake.watcher.signalCode).toBe("SIGKILL");
    expect(fake.control.writableEnded).toBe(false);
  });

  it("a stop that timed out can confirm the program's later exit", async () => {
    const fake = programs({ holdGroup: true });
    const running = await launch(command);
    const deadlines = spyOn(timers, "setTimeout").mockImplementation(async <T>(_ms?: number, value?: T) => value as T);
    await expect(running.stop()).rejects.toMatchObject({ reason: "process_left_behind" });
    expect(deadlines.mock.calls.map(([ms]) => ms)).toEqual([1000, 10_000]);
    expect(fake.signals).toEqual([
      [-pid(fake.gate), "SIGINT"],
      [-pid(fake.gate), "SIGKILL"],
    ]);
    deadlines.mockRestore();
    fake.finish({ signal: "SIGKILL" }, false);
    expect(await running.ended).toBeNull();
    await running.stop();
  });

  it("a later stop can confirm the group disappeared after the leader exited", async () => {
    const fake = programs({ holdGroup: true });
    const running = await launch(command);
    const clock = passGroupDeadline();
    running.send("go\n");
    running.send(null);
    fake.finish({ status: 0 });
    await expect(running.ended).rejects.toMatchObject({ reason: "process_left_behind" });
    expect(fake.watcher.stdin.destroyed).toBe(true);
    expect(fake.watcher.stdin.writableEnded).toBe(false);
    clock.mockRestore();
    fake.disappear();
    await running.stop();
    expect(fake.signals.slice(-2)).toEqual([
      [-pid(fake.gate), "SIGKILL"],
      [-pid(fake.gate), 0],
    ]);
  });

  it("a slow group holding output can still be closed after the watcher takes over", async () => {
    const fake = programs({ holdGroup: true });
    const handle = openTurn({
      prepare: async () => ({ command, program: null }),
      format: () => "",
      async *read({ running }) {
        const clock = passGroupDeadline();
        const deadlines = spyOn(timers, "setTimeout").mockImplementation(
          async <T>(_ms?: number, value?: T) => value as T,
        );
        // The leader exits while a member of its group still holds stdout.
        Object.assign(fake.gate, { exitCode: 0 });
        fake.gate.emit("exit", 0, null);
        await expect(running.ended).rejects.toMatchObject({ reason: "process_left_behind" });
        clock.mockRestore();
        yield* running.output;
        expect(deadlines.mock.calls.filter(([ms]) => ms === 100)).toHaveLength(50);
        expect(fake.gate.stdout.destroyed).toBe(true);
        return { type: "turn.completed", stopReason: "end" };
      },
    });
    const events = handle.turn(input);
    expect((await events.next()).value).toStrictEqual({
      type: "error",
      errorClass: "fatal",
      detail: "process_left_behind",
    });
    expect(fake.watcher.stdin.destroyed).toBe(true);
    await expect(handle.close()).rejects.toMatchObject({ reason: "process_left_behind" });
    fake.disappear();
    await handle.close();
  });
});
