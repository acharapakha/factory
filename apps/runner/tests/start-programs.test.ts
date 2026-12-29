import { afterEach, describe, expect, it, spyOn } from "bun:test";
import { once } from "node:events";
import { Socket } from "node:net";
import { join } from "node:path";
import { PassThrough } from "node:stream";
import { setImmediate as flush } from "node:timers/promises";
import { ok } from "@acharapakha/factory-contracts/kernel";
import { type Answer, standInFor } from "@acharapakha/factory-testkit-processes";
import { startRunner } from "../src/bindings/runner.ts";
import { closeMachineFiles, machineFiles, observeSpawn, type RunnerChild } from "./machine-programs.ts";

describe("start programs", () => {
  afterEach(closeMachineFiles);
  // A session listener or a worker can hold the process open when startup fails.
  it("a runner that failed ends, though something is still open", async () => {
    const open = new PassThrough();
    const report = (line: string) => expect(line).toMatch(/^Runner stopped: /);
    const exits: number[] = [];
    try {
      await startRunner(
        {},
        {
          report,
          ready: expect.unreachable,
          exit(code) {
            expect(open.destroyed).toBe(false);
            exits.push(code);
          },
        },
      );
      expect(exits).toStrictEqual([1]);
    } finally {
      open.destroy();
    }
  });

  // The first version question precedes the connection. Its watcher owns the group before it starts.
  it("killing the runner ends a stuck version question", async () => {
    const { env, home } = machineFiles();
    const started = Promise.withResolvers<void>();
    const version = Promise.withResolvers<Answer>();
    const allowed = Promise.withResolvers<string>();
    let versionChild: RunnerChild | undefined;
    const watcher = Promise.withResolvers<Answer>();
    let watcherInput: NonNullable<RunnerChild["stdin"]> | undefined;
    let workersStarted = false;
    let watcherReady = false;

    standInFor({
      sh: async (call) => {
        const { args } = call;
        if (args[2] === "gate") {
          expect(args.slice(3)).toEqual([join(home, "claude"), "--version"]);
          expect(await allowed.promise).toBe("go\n");
          started.resolve();
          return version.promise;
        }
        expect(args.slice(2)).toEqual(["watch", String(versionChild?.pid)]);
        if (!watcherInput) throw new Error("Missing watcher pipe");
        await once(watcherInput, "finish");
        if (call.input !== "done\n") version.resolve({ signal: "SIGKILL" });
        return watcher.promise;
      },
    });
    const spawning = observeSpawn((child, args) => {
      if (args[2] === "gate") {
        versionChild = child;
        const control = new Socket();
        Object.assign(control, {
          end(data: string, done: () => void) {
            expect(watcherReady).toBe(true);
            allowed.resolve(data);
            done();
            return control;
          },
        });
        Object.assign(child, { stdio: [child.stdin, child.stdout, child.stderr, control] });
        void flush().then(() => control.emit("data", Buffer.from("+")));
      } else {
        watcherInput = child.stdin ?? undefined;
        void flush().then(() => {
          watcherReady = true;
          child.stdout?.emit("data", Buffer.from("+"));
        });
      }
    });
    const signals = spyOn(process, "kill").mockImplementation((pid, signal) => {
      expect(pid).toBe(-(versionChild?.pid ?? 0));
      expect(signal).toBe("SIGKILL");
      throw Object.assign(new Error("Group has ended"), { code: "ESRCH" });
    });
    const http = spyOn(globalThis, "fetch").mockImplementation(
      Object.assign(
        async (url: Parameters<typeof fetch>[0]) => Response.json({ answer: String(url).endsWith("/checked") }),
        { preconnect: fetch.preconnect },
      ),
    );

    const runner = startRunner(
      env,
      {
        ready: expect.unreachable,
        report() {},
        exit() {},
      },
      {
        workers: async () => {
          workersStarted = true;
        },
        session: {
          scanner: async () => ok({ scan: async () => ok([]), extractSecret: async () => expect.unreachable() }),
          observer: () => {
            throw new Error("No observer for this startup");
          },
        },
      },
    );
    try {
      await Promise.race([started.promise, runner.then(() => expect.unreachable("Version question never started"))]);
      if (!versionChild || !watcherInput) expect.unreachable("Missing watched program");
      expect(workersStarted).toBe(false);
      expect(versionChild.exitCode).toBeNull();
      expect(versionChild.signalCode).toBeNull();
      expect(watcherInput.writableEnded).toBe(false);
      const ended = once(versionChild, "exit");
      // EOF on the watcher pipe models the kernel closing the runner's only end on death.
      watcherInput.end();
      expect(await ended).toEqual([null, "SIGKILL"]);
      await runner;
      expect(workersStarted).toBe(false);
    } finally {
      allowed.resolve("go\n");
      version.resolve({ signal: "SIGKILL" });
      watcher.resolve({});
      await runner;
      spawning.mockRestore();
      signals.mockRestore();
      http.mockRestore();
    }
  });
});
