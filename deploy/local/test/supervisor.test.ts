import { describe, expect, it } from "bun:test";
import { EventEmitter } from "node:events";
import { PassThrough } from "node:stream";
import { type Program, type Projects, type Supervision, type SupervisorSystem, supervise } from "../supervisor.ts";

const service = (name: string, extra: Partial<Program> = {}): Program => ({
  name,
  command: [name],
  cwd: ".",
  env: {},
  ...(name === "step" ? {} : { ready: /ready/ }),
  ...extra,
});
class Handle extends EventEmitter {
  stdin = new PassThrough();
  stdout = new PassThrough();
  stderr = new PassThrough();
  exitCode: number | null = null;
  readonly pid: number;
  readonly name: string;
  constructor(pid: number, name: string) {
    super();
    this.pid = pid;
    this.name = name;
  }
  exit(code: number) {
    if (this.exitCode !== null) return;
    this.exitCode = code;
    this.emit("exit", code);
    this.emit("close");
  }
}

function machine() {
  const stop = new AbortController();
  const events: string[] = [];
  const handles: Handle[] = [];
  const ready = Promise.withResolvers<Projects>();
  const system: SupervisorSystem = {
    start(program) {
      const h = new Handle(handles.length + 1, program.command[0]);
      handles.push(h);
      h.stdin.on("data", () => {
        events.push(`run ${h.name}`);
        switch (h.name) {
          case "silent":
            break;
          case "step":
          case "undo":
            h.exit(0);
            break;
          case "skip":
            h.exit(75);
            break;
          case "broken":
            h.stderr.write("bad configuration\n  at line 1\n\n");
            h.exit(1);
            break;
          case "late":
            h.exit(75);
            h.stdout.write("ready\n");
            break;
          default:
            h.stdout.write("ready\n");
        }
      });
      return h;
    },
    send(child, signal) {
      const h = handles.find((h) => h === child);
      if (!h || h.exitCode !== null) return;
      events.push(`${signal} ${h.name}`);
      if (h.name !== "silent" || signal === "SIGKILL") h.exit(75);
    },
    timer(ms) {
      const clock = Promise.withResolvers<"late">();
      if (ms === 1) queueMicrotask(() => queueMicrotask(() => queueMicrotask(() => clock.resolve("late"))));
      return { done: clock.promise, clear() {} };
    },
  };
  const run = (programs: Supervision["programs"], options: Partial<Supervision> = {}) =>
    supervise(
      {
        signal: stop.signal,
        programs,
        report: () => {},
        stopWithinMs: 1,
        againAfterMs: [],
        onReady: (_, __, projects) => ready.resolve(projects),
        ...options,
      },
      system,
    );
  return { run, events, handles, stop, ready: ready.promise };
}

describe("supervisor", () => {
  // The API depends on the stack until all its clients have stopped.
  it("startup records before release and teardown reverses dependencies after the hook", async () => {
    const { run, events, stop } = machine();
    await run([service("step", { undo: ["undo"] }), service("api"), service("runner")], {
      running: (list) => {
        events.push(`record ${list.map((x) => x.name).join(",")}`);
      },
      onReady: () => stop.abort(),
      onStopping: async () => {
        await Promise.resolve();
        events.push("closed");
      },
    });
    expect(events).toEqual([
      "record step",
      "run step",
      "record api",
      "run api",
      "record api,runner",
      "run runner",
      "closed",
      "SIGTERM runner",
      "SIGTERM api",
      "run undo",
    ]);
  });

  // A PID that cannot be recorded must never be allowed to execute.
  it("a stopped or failed recording never releases the held program", async () => {
    for (const aside of [undefined, "optional"]) {
      const { run, events, stop } = machine();
      await run([service("api", aside ? { aside } : {})], { running: () => stop.abort() });
      expect(events).toEqual(["SIGTERM api"]);
    }
    const { run, events } = machine();
    await expect(
      run([service("api")], {
        running: () => {
          throw Error("disk");
        },
      }),
    ).rejects.toThrow("disk");
    expect(events).toEqual(["SIGTERM api"]);
  });

  // An opt-out is valid only before readiness and only for an eligible program.
  it("startup distinguishes opt-outs from failure and carries readiness across stages", async () => {
    const { run, stop } = machine();
    await run(
      [
        service("skip", { maySitOut: "continue" }),
        service("api"),
        (progress) => {
          expect(progress).toEqual({ satOut: ["skip"], ready: [{ name: "api", line: "ready" }] });
          return [service("skip", { maySitOut: true })];
        },
      ],
      {
        onReady: (missing, off) => {
          expect(missing).toBe("skip");
          expect(off).toEqual(["skip"]);
          stop.abort();
        },
      },
    );
    for (const program of [
      service("skip"),
      service("late", { maySitOut: true }),
      service("silent", { withinMs: 1, maySitOut: true }),
      service("broken"),
    ]) {
      await expect(machine().run([program])).rejects.toThrow(
        program.name === "broken" ? /bad configuration/ : program.name === "silent" ? /not ready/ : /75/,
      );
    }
  });

  // An optional board must not take owner access down with it.
  it("optional failure leaves the API up and shutdown cancels retries", async () => {
    const { run, stop, events } = machine();
    await run([service("silent", { aside: "install", withinMs: 1 }), service("api")], {
      againAfterMs: [5],
      onReady: (_, off) => {
        expect(off).toEqual(["silent"]);
        stop.abort();
      },
    });
    expect(events).toEqual(["run silent", "SIGTERM silent", "SIGKILL silent", "run api", "SIGTERM api"]);
  });

  // Failed setup must still close admission and release previously acquired resources.
  it("a throwing stage closes admission before stopping earlier programs", async () => {
    const { run, events } = machine();
    await expect(
      run(
        [
          service("api"),
          () => {
            throw Error("setup");
          },
        ],
        {
          onStopping: () => {
            events.push("closed");
          },
        },
      ),
    ).rejects.toThrow("setup");
    expect(events).toEqual(["run api", "closed", "SIGTERM api"]);
  });

  // A failed project must release both partners before its name can be reused.
  it("a late project fails alone and can restart beside another project", async () => {
    const { run, ready, stop, events, handles } = machine();
    const failed = Promise.withResolvers<string>();
    const done = run([service("api")], {
      onProjectFailure: (id) => {
        failed.resolve(id);
        return true;
      },
    });
    const projects = await ready;
    await expect(projects.start("", [])).rejects.toThrow(/name/);
    await expect(projects.end("")).rejects.toThrow(/name/);
    expect((await projects.start("first", [service("first")])).is).toBe("ready");
    for (const bad of [service("broken"), service("late"), service("silent", { withinMs: 1 })]) {
      expect((await projects.start("second", [service("worker"), bad])).is).toBe("failed");
      expect(events.at(-1)).toBe("SIGTERM worker");
    }
    expect((await projects.start("second", [service("step", {})])).is).toBe("ready");
    const pair = [service("worker"), service("runner")];
    expect((await projects.start("second", pair)).is).toBe("ready");
    handles.at(-1)?.exit(1);
    expect(await failed.promise).toBe("second");
    expect((await projects.start("second", pair)).is).toBe("ready");
    expect(events.slice(-3)).toEqual(["SIGTERM worker", "run worker", "run runner"]);
    expect(await projects.end("second")).toBe(true);
    expect(events.slice(-2)).toEqual(["SIGTERM runner", "SIGTERM worker"]);
    expect(events).not.toContain("SIGTERM first");
    stop.abort();
    await done;
  });

  // A stop during registration must not deadlock or allow two starts of one project.
  it("a pending project excludes a second start of itself and can be cancelled outside recording", async () => {
    const { run, ready, events, stop } = machine();
    const recorded = Promise.withResolvers<void>();
    const release = Promise.withResolvers<void>();
    const done = run([], {
      running: async () => {
        const p = await ready;
        await expect(p.end("one")).rejects.toThrow(/running callback/);
        recorded.resolve();
        await release.promise;
      },
    });
    const p = await ready;
    const starting = p.start("one", [service("worker")]);
    await recorded.promise;
    expect(await p.start("one", [])).toEqual({ is: "refused", because: "running" });
    const ending = p.end("one");
    release.resolve();
    expect(await ending).toBe(true);
    expect((await starting).is).toBe("failed");
    expect(events).toEqual(["SIGTERM worker"]);
    stop.abort();
    await done;
  });
});
