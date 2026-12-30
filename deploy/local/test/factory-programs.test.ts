import { afterEach, describe, expect, it, spyOn } from "bun:test";
import { EventEmitter } from "node:events";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { PassThrough } from "node:stream";
import { standInFor } from "@acharapakha/factory-testkit-processes";
import { createProcessTerminal } from "../../../apps/api/src/bindings/step-up.ts";
import { onlyStart, places, runProject } from "../factory.ts";
import { type Program, type SupervisorSystem, supervise } from "../supervisor.ts";
import { cleanHomes, home } from "./home.ts";
import { startCommand } from "./start-command.ts";

function program(name: string): Program {
  return { name, cwd: home(), env: {}, command: [name] };
}

class Child extends EventEmitter {
  readonly pid = 123;
  readonly stdin = new PassThrough();
  readonly stdout = new PassThrough();
  readonly stderr = new PassThrough();
  exitCode: number | null = null;
  exited = false;

  exit(code: number | null, signal?: NodeJS.Signals) {
    this.exitCode = code;
    this.exited = true;
    this.emit("exit", code, signal);
  }
}

function simulatedGroup(child: Child, grace?: number) {
  const members = new Map<number, "group" | "detached">([[124, "group"]]);
  const signals: NodeJS.Signals[] = [];
  const system: SupervisorSystem = {
    start: () => child,
    send(handle, signal) {
      expect(handle.pid).toBe(child.pid);
      signals.push(signal);
      if (signal !== "SIGKILL") return;
      for (const [pid, membership] of members) {
        if (membership === "group") members.delete(pid);
      }
      if (!child.exited) child.exit(null, signal);
      if (!members.size) child.emit("close");
    },
    timer(ms) {
      return {
        done: ms === grace || ms === 2_000 ? Promise.resolve("late") : new Promise(() => {}),
        clear() {},
      };
    },
  };
  return { members, signals, system };
}

describe("factory programs", () => {
  afterEach(cleanHomes);

  it("a program that isn't on record yet ends when its supervisor is killed", async () => {
    const worker = { ...program("worker"), env: { PATH: "/bin", FACTORY_PROJECTS: "assigned" } };
    const stop = new AbortController();
    const closed = Promise.withResolvers<{ signal: NodeJS.Signals }>();
    const recorded = Promise.withResolvers<number>();
    const finishRecording = Promise.withResolvers<void>();
    let received: (() => string) | undefined;
    standInFor({
      sh: (call) => {
        expect(call.args).toEqual(["-c", 'read -r go && exec "$@" </dev/null', "held", "worker"]);
        expect(call.cwd).toBe(worker.cwd);
        expect(call.env).toEqual(worker.env);
        received = () => call.input;
        return closed.promise;
      },
    });
    const targets: number[] = [];
    const kill = spyOn(process, "kill").mockImplementation((pid, signal) => {
      targets.push(pid);
      if (signal === "SIGTERM") closed.resolve({ signal });
      return true;
    });
    try {
      const running = supervise({
        programs: [worker],
        signal: stop.signal,
        report: () => {},
        running: ([entry]) => {
          recorded.resolve(entry?.pid ?? expect.unreachable());
          return finishRecording.promise;
        },
      });
      const pid = await recorded.promise;
      expect(received?.()).toBe("");
      stop.abort();
      finishRecording.resolve();
      await running;
      expect(received?.()).toBe("");
      expect(targets.length).toBeGreaterThan(0);
      expect(new Set(targets)).toEqual(new Set([-pid]));
    } finally {
      kill.mockRestore();
    }
  });

  it("a program that ends is noticed although something it started keeps its output open", async () => {
    const child = new Child();
    const { members, signals, system } = simulatedGroup(child);
    members.set(125, "detached");
    child.stdin.once("data", () => child.exit(3));
    await expect(
      supervise(
        {
          programs: [program("migration")],
          signal: new AbortController().signal,
          report: () => {},
        },
        system,
      ),
    ).rejects.toThrow(/^migration ended with exit code 3/);
    expect(signals).toContain("SIGKILL");
    expect(members.has(124)).toBe(false);
    expect(members.get(125)).toBe("detached");
    expect(child.stdout.destroyed).toBe(true);
  });

  it("a program that does not stop is killed, with what it started", async () => {
    const child = new Child();
    const { members, signals, system } = simulatedGroup(child, 200);
    const stop = new AbortController();
    const reported: string[] = [];
    child.stdin.once("data", () => child.stdout.write("child 124\nready\n"));
    await supervise(
      {
        programs: [{ ...program("runner"), ready: /^ready$/ }],
        signal: stop.signal,
        report: (line) => reported.push(line),
        onReady: () => stop.abort(),
        stopWithinMs: 200,
      },
      system,
    );
    expect(reported).toContain("runner did not stop in 0.2 s and is killed");
    expect(reported).toContain("[runner] child 124");
    expect(signals.slice(0, 2)).toEqual(["SIGTERM", "SIGKILL"]);
    expect(child.exited).toBe(true);
    expect(members.has(124)).toBe(false);
  });

  it("while one start runs, a second one in the same home is refused whatever its ports, and a crash frees the home", async () => {
    const user = home();
    const env = { HOME: user, PATH: user };
    expect((await startCommand(["secrets"], env)).status).toBe(0);
    const second = () => startCommand(["up"], { ...env, FACTORY_PORT: "18090" });
    {
      using _holder = onlyStart(places(undefined, env));
      const exec = DatabaseSync.prototype.exec;
      const withoutWaiting = spyOn(DatabaseSync.prototype, "exec").mockImplementation(function (
        this: DatabaseSync,
        sql: string,
      ) {
        exec.call(this, `PRAGMA busy_timeout=0; ${sql}`);
      });
      try {
        const refused = await second();
        expect(refused.status).toBe(1);
        expect(refused.stderr).toMatch(/Another start of the factory runs/);
        expect(refused.stderr).not.toMatch(/can't start yet/);
      } finally {
        withoutWaiting.mockRestore();
      }
    }
    expect((await second()).stderr).toMatch(/can't start yet/);
  });

  it("the project launcher forwards the terminal and exit status", async () => {
    const user = home();
    const operator = join(user, "operator.mjs");
    const env = { HOME: user, PATH: user, FACTORY_TOKEN: "synthetic", OTHER: "unrelated" };
    const rawModes: boolean[] = [];
    const input = Object.assign(new PassThrough(), {
      isTTY: true,
      setRawMode: (mode: boolean) => rawModes.push(mode),
    });
    const output: string[] = [];
    let approval: Promise<string> | undefined;
    standInFor({
      docker: (call) => {
        expect(call.args).toEqual(["compose", "config", "--format", "json"]);
        expect(call.env.FACTORY_TOKEN).toBeUndefined();
        return {
          stdout: JSON.stringify({
            services: {
              postgres: { environment: { POSTGRES_DB: "demo" }, ports: [{ published: 5543 }] },
              temporal: { ports: [{ published: 7233 }] },
              "postgres-bootstrap": { environment: {} },
            },
          }),
        };
      },
    });
    const status = await runProject(["idle"], places(user), env, operator, undefined, {
      launch(file, args, options) {
        expect(file).toBe(process.execPath);
        expect(args).toEqual([operator, "project", "idle"]);
        expect(options.stdio).toBe("inherit");
        const terminal = createProcessTerminal(input, { isTTY: true, write: (text) => output.push(text) });
        approval = terminal.readHidden("One-time approval code: ");
        input.end("937581\n");
        return { status: 2 };
      },
    });
    expect(status).toBe(2);
    expect(await approval).toBe("937581");
    expect(output.join("")).toBe("One-time approval code: \n");
    expect(rawModes).toEqual([true, false]);
  });
});
