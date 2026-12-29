// Exercise the wrapper in a disposable checkout. The Docker substitute changes
// container and volume state so even a failed command can reveal an unsafe write.
import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import { randomUUID } from "node:crypto";
import { EventEmitter } from "node:events";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PassThrough } from "node:stream";
import { detection } from "../../../apps/api/src/bindings/incident-case.ts";
import { natsSmoke } from "../nats-smoke.ts";
import { runStack, type StackSystem } from "../stack.ts";
import { type Program, type SupervisorSystem, supervise } from "../supervisor.ts";
import { compose } from "./compose.ts";

function stack(dir: string) {
  const path = (file: string) => join(dir, file);
  const put = (file: string, value = "") => writeFileSync(path(file), value);
  const read = (file: string) => readFileSync(path(file), "utf8");
  const has = (file: string) => existsSync(path(file));
  const remove = (file: string) => rmSync(path(file), { force: true });
  mkdirSync(path(".runtime/blue"), { recursive: true });
  put("blue_db", "blue");
  put("running");
  const env: NodeJS.ProcessEnv = { HOME: dir };
  const starting = Promise.withResolvers<void>();
  let available = true;
  const docker: StackSystem["run"] = async (file, args, { signal } = {}) => {
    const [action, ...more] = args[0] === "compose" ? args.slice(1) : args;
    const ok = (stdout = "") => ({ status: 0, stdout });
    const fail = { status: 42, stdout: "" };
    if (file !== "docker" || has(`fail-${action}`)) return fail;
    switch (action) {
      case "-f": {
        const input = env.COMPOSE_ENV_FILES ?? ".env";
        return has(input) && read(input).split("\n").includes("COMPOSE_PROJECT_NAME=") ? fail : ok();
      }
      case "config":
        return ok(read("config.json"));
      case "info":
        return ok("29.0.0");
      case "port":
        return ok("127.0.0.1:12345");
      case "inspect":
        return fail;
      case "up":
        put("running");
        if (has("incident")) renameSync(path("incident"), path(".factory/incident.json"));
        starting.resolve();
        if (has("block") && signal && !signal.aborted)
          await new Promise<void>((done) => signal.addEventListener("abort", () => done(), { once: true }));
        return signal?.aborted || has("unhealthy") ? fail : ok();
      case "ps":
        if (has("unhealthy")) return ok("temporal|running|0|unhealthy");
        if (more.some((arg) => arg.includes("Health"))) return ok("healthy");
        if (more.some((arg) => arg.includes("ExitCode"))) return ok("0 exited");
        return ok(has("running") ? "container" : "");
      case "down":
        remove("running");
        if (more.includes("--volumes")) {
          remove("blue_db");
          remove("beta_db");
        }
        return ok();
      case "volume":
        if (more[0] === "inspect") return ok(read(more.at(-1) ?? ""));
        return ok(["blue_db", "blue_other", "beta_db"].filter(has).join("\n"));
      case "network":
        return ok(has("attached") ? "blue_data" : "");
      default:
        return fail;
    }
  };
  const render = (services: object, volumes: object = { db: { name: "blue_db" } }) =>
    put("config.json", JSON.stringify({ name: "blue", services, volumes }));
  render({ postgres: {} });
  async function run(command: string, signal?: AbortSignal) {
    let stdout = "";
    let stderr = "";
    const status = await runStack(
      [command],
      {
        cwd: dir,
        env,
        hasDocker: () => available,
        run: docker,
        out: (line) => {
          stdout += `${line}\n`;
        },
        error: (line) => {
          stderr += `${line}\n`;
        },
      },
      signal,
    );
    return { status, stdout, stderr };
  }
  return {
    env,
    run,
    put,
    has,
    render,
    starting: starting.promise,
    removeDocker: () => {
      available = false;
    },
  };
}

describe("stack", () => {
  let dir: string;
  let fixture: ReturnType<typeof stack>;
  const extraDirectories: string[] = [];
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "stack-"));
    fixture = stack(dir);
  });
  afterEach(() => {
    const errors: unknown[] = [];
    for (const path of [dir, ...extraDirectories.splice(0)].reverse()) {
      try {
        rmSync(path, { recursive: true, force: true });
      } catch (error) {
        errors.push(error);
      }
    }
    if (errors.length) throw new AggregateError(errors, "Stack cleanup failed");
  });

  function stackForCase(index: number) {
    if (index === 0) return fixture;
    const path = mkdtempSync(join(tmpdir(), "stack-"));
    extraDirectories.push(path);
    return stack(path);
  }

  // Compose removes volumes by name even if another checkout owns them.
  it("reset checks every resolved name and existing owner before tearing anything down", async () => {
    const { run, render, has, put } = fixture;
    for (const [name, owner] of [
      ["beta_db", "blue"],
      ["blue_other", "beta"],
      ["blue_other", ""],
    ] as const) {
      put(name, owner);
      render({ postgres: {} }, { db: { name: "blue_db" }, other: { name } });
      expect((await run("reset")).status).not.toBe(0);
      for (const resource of ["running", "blue_db", name, ".runtime/blue"])
        expect(has(resource), resource).toBeTruthy();
    }
  });

  // An extra publish can expose a service before the first smoke check.
  it("up rejects missing and wildcard host IPs before starting containers", async () => {
    const { run, render, has } = fixture;
    expect((await run("down")).status).toBe(0);
    for (const host_ip of [undefined, "0.0.0.0", "::"]) {
      render({ postgres: { ports: [{ host_ip: "127.0.0.1" }, { host_ip, target: 5432, published: "15432" }] } });
      expect((await run("up")).stderr).toMatch(/127\.0\.0\.1/);
      expect(!has("running")).toBeTruthy();
    }
  });

  it("up rejects host networking even without published ports", async () => {
    const { run, render, has } = fixture;
    expect((await run("down")).status).toBe(0);
    render({ postgres: {}, debug: { network_mode: "host" } });
    expect((await run("up")).status).not.toBe(0);
    expect(!has("running")).toBeTruthy();
  });

  // Healthy containers prove nothing if the stack was rendered without its limits.
  it("check refuses a drifted config before it looks at containers", async () => {
    const { run } = fixture;
    const result = await run("check");
    expect(result.status).not.toBe(0);
    expect(result.stderr).toMatch(/FAIL {2}compose_config/);
  });

  // A missing inspection must not give the stack a clean bill of health.
  it("check stops when it cannot inspect a live port binding", async () => {
    const { run, put } = fixture;
    const config = compose();
    put("config.json", JSON.stringify(config));
    expect((await run("check")).stderr).toMatch(/could not inspect container/);
  });

  // A failed query is not proof of cleanup. A foreign endpoint can keep a network alive.
  it("cleanup fails on listing errors or a surviving project network", async () => {
    for (const [index, fault] of ["attached", "fail-network", "fail-volume", "fail-ps"].entries()) {
      const { run, put, has } = stackForCase(index);
      put(fault);
      expect((await run(fault === "fail-ps" ? "down" : "reset")).status, fault).not.toBe(0);
      expect(has(".runtime/blue"), fault).toBeTruthy();
    }
  });

  // The rendered name can come from an overlay even without a shell override.
  it("down preserves data and reset removes only the rendered project's state", async () => {
    const { run, has, put, render } = fixture;
    render({ postgres: {} }, { db: { name: "blue_db" }, shared: { name: "shared", external: true } });
    put(".runtime/sibling");
    expect((await run("down")).status).toBe(0);
    expect(has("blue_db") && has(".runtime/blue")).toBeTruthy();
    expect((await run("reset")).status).toBe(0);
    expect(!has("blue_db") && !has(".runtime/blue") && has(".runtime/sibling")).toBeTruthy();
  });

  // The smoke test wipes what it made. A variable in a developer's shell must not add a target.
  describe("", () => {
    let dir: string;
    beforeEach(() => {
      dir = mkdtempSync(join(tmpdir(), "smoke-"));
    });
    afterEach(() => rmSync(dir, { recursive: true, force: true }));

    it("the smoke test only ever wipes projects it made itself", async () => {
      const inherited = {
        second: "factory-local",
        stack_mode: "1",
        runtime: dir,
        COMPOSE_PROJECT_NAME: "factory-local",
      };
      for (const args of [[], ["--stack"]]) {
        const targets: (string | undefined)[] = [];
        const status = await natsSmoke(args, inherited, dir, async (_file, _commands, env) => {
          targets.push(env.COMPOSE_PROJECT_NAME);
          return 1;
        });
        expect(status).not.toBe(0);
        expect(targets).toHaveLength(3);
        for (const target of targets) expect(target, args.join()).toMatch(/^nats-test-[0-9a-f]{16}$/);
        expect(existsSync(dir), "the inherited runtime path was removed").toBeTruthy();
      }
    });
  });

  // A parser's crash report would hide Docker's message, which names the fault.
  it("unreadable settings end in one line before anything starts or is removed", async () => {
    // With an env file, the first read of the settings is a different call.
    for (const [index, [command, fault]] of (
      [
        ["up", "fail-config"],
        ["reset", "fail-config"],
        ["up", "fail--f"],
        ["reset", "fail--f"],
      ] as const
    ).entries()) {
      const { run, has, put } = stackForCase(index);
      if (command === "up") expect((await run("down")).status).toBe(0);
      if (fault === "fail--f") put(".env");
      put(fault);
      const result = await run(command);
      expect(result.status, `${command} ${fault}`).toBe(1);
      expect(result.stderr).toBe(
        "FAIL  stack: Docker Compose can't read the stack's settings. Its message is above.\n",
      );
      expect(has("running"), `${command} ${fault}`).toBe(command === "reset");
      expect(has("blue_db") && has(".runtime/blue"), `${command} ${fault}`).toBeTruthy();
    }
  });

  // Compose reads the settings without the running service, so only asking the service shows that it is down.
  it("a Docker that does not answer ends in one line before anything starts or is removed", async () => {
    for (const [index, command] of ["up", "down", "reset"].entries()) {
      const { run, has, put } = stackForCase(index);
      if (command === "up") expect((await run("down")).status).toBe(0);
      put("fail-info");
      const result = await run(command);
      expect(result.status, command).toBe(1);
      expect(result.stdout, command).toBe("");
      expect(result.stderr).toBe("FAIL  stack: Docker does not answer. Start it (on a Mac: OrbStack) and try again.\n");
      expect(has("running"), command).toBe(command !== "up");
      expect(has("blue_db") && has(".runtime/blue"), command).toBeTruthy();
    }
  });

  it("a missing docker program is named", async () => {
    const { run, has, removeDocker } = fixture;
    removeDocker();
    const result = await run("up");
    expect(result.status).toBe(1);
    expect(result.stderr).toBe("FAIL  stack: the docker program is not installed\n");
    expect(has("running")).toBeTruthy();
  });

  // A typo must never wipe the default checkout.
  it("reset refuses an explicitly empty project", async () => {
    const { env, run, has } = fixture;
    env.COMPOSE_PROJECT_NAME = "";
    expect((await run("reset")).status).not.toBe(0);
    expect(has("running") && has("blue_db")).toBeTruthy();
  });

  it("reset refuses an empty project in COMPOSE_ENV_FILES despite a named overlay", async () => {
    const { env, run, has, put } = fixture;
    env.COMPOSE_ENV_FILES = "dev.env";
    put("dev.env", "COMPOSE_PROJECT_NAME=\nCOMPOSE_FILE=compose.yaml:overlay.yaml\n");
    expect((await run("reset")).status).not.toBe(0);
    expect(has("running") && has("blue_db")).toBeTruthy();
  });

  // Operators need the service log that explains a failed wait.
  it("failed startup identifies the unhealthy service", async () => {
    const { run, put } = fixture;
    put("unhealthy");
    expect((await run("up")).stderr).toMatch(/pnpm stack:logs temporal/);
  });

  // Interrupting a wait must leave a stopped, recoverable stack.
  it("cancellation removes partial containers and keeps data", async () => {
    const { run, starting, put, has } = fixture;
    expect((await run("down")).status).toBe(0);
    put("block");
    const stop = new AbortController();
    const finished = run("up", stop.signal);
    await starting;
    stop.abort("SIGINT");
    expect((await finished).status).toBe(130);
    expect(!has("running") && has("blue_db")).toBeTruthy();
  });

  // Docker can stop answering while the factory stops. An undo command that hangs must not keep the factory from ending.
  it("an undo command that never ends is killed, and the others still run", async () => {
    class Handle extends EventEmitter {
      stdin = new PassThrough();
      stdout = new PassThrough();
      stderr = new PassThrough();
      exitCode: number | null = null;
      readonly name: string;
      constructor(name: string) {
        super();
        this.name = name;
      }
      finish(code: number) {
        this.exitCode = code;
        this.emit("exit", code);
        this.emit("close");
      }
    }
    const running = new Set<string>();
    const signals: string[] = [];
    const completed: string[] = [];
    const handles: Handle[] = [];
    const system: SupervisorSystem = {
      start(program) {
        const handle = new Handle(program.command[0]);
        handles.push(handle);
        handle.stdin.on("data", () => {
          if (handle.name === "hang") {
            running.add("undo");
            running.add("its child");
          } else {
            completed.push(handle.name);
            handle.finish(0);
          }
        });
        return handle;
      },
      send(child, signal) {
        const handle = handles.find((candidate) => candidate === child);
        if (handle?.name === "hang" && handle.exitCode === null) {
          signals.push(signal);
          if (signal === "SIGKILL") {
            expect([...running]).toEqual(["undo", "its child"]);
            running.clear();
            handle.finish(1);
          }
        }
      },
      timer(ms) {
        const timer = Promise.withResolvers<"late">();
        if (ms === 1000) queueMicrotask(() => timer.resolve("late"));
        return { done: timer.promise, clear() {} };
      },
    };
    const step = (name: string, undo: string): Program => ({
      name,
      cwd: ".",
      env: {},
      command: ["step"],
      undo: [undo],
    });
    const reported: string[] = [];
    const stop = new AbortController();
    await supervise(
      {
        programs: [step("first", "undone"), step("stack", "hang")],
        signal: stop.signal,
        report: (line) => reported.push(line),
        onReady: () => stop.abort(),
        undoWithinMs: 1000,
      },
      system,
    );
    expect(reported.includes("stack could not be undone: it was not done in 1 s"), reported.join("\n")).toBeTruthy();
    expect(signals).toEqual(["SIGKILL"]);
    expect(completed).toContain("undone");
    expect([...running]).toEqual([]);
  });

  it("a direct stack start also respects an open incident", async () => {
    const { env, run, put, has } = fixture;
    expect((await run("down")).status).toBe(0);
    mkdirSync(join(env.HOME ?? "", ".factory/maintenance"), { recursive: true });
    put(".factory/maintenance/register.json", JSON.stringify({ incident: "open" }));
    expect((await run("up")).stderr).toMatch(/incident register/);
    expect(!has("running")).toBeTruthy();
  });

  it("a direct stack start checks the complete private register", async () => {
    const { env, run, put, has } = fixture;
    expect((await run("down")).status).toBe(0);
    const root = join(env.HOME ?? "", ".factory");
    mkdirSync(root, { mode: 0o700 });
    const path = join(root, "incident.json");
    writeFileSync(path, '{"incident":"clear"}', { mode: 0o600 });
    expect((await run("up")).stderr).toMatch(/incident register/);
    put(".factory/incident.json", JSON.stringify({ installation: randomUUID(), generation: 0, incident: "clear" }));
    chmodSync(path, 0o644);
    expect((await run("up")).stderr).toMatch(/incident register/);
    expect(!has("running")).toBeTruthy();
    chmodSync(path, 0o600);
    expect((await run("up")).status).toBe(0);
  });

  for (const unhealthy of [false, true]) {
    it(`an incident during a ${unhealthy ? "failed" : "successful"} Compose start takes the stack down`, async () => {
      const { env, run, put, has } = fixture;
      mkdirSync(join(env.HOME ?? "", ".factory"), { mode: 0o700 });
      if (unhealthy) put("unhealthy");
      const current = detection([randomUUID(), randomUUID(), "empty"], randomUUID());
      put(
        "incident",
        JSON.stringify({ installation: randomUUID(), generation: 0, incident: "open", cases: [current] }),
      );
      chmodSync(join(env.HOME ?? "", "incident"), 0o600);
      const result = await run("up");
      expect(!has("running") && has("blue_db")).toBeTruthy();
      expect(result.status).toBe(1);
      expect(result.stderr).toMatch(/incident register/);
    });
  }
});
