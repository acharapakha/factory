import { afterEach, describe, expect, it, spyOn } from "bun:test";
import { EventEmitter } from "node:events";
import {
  chmodSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { setImmediate } from "node:timers/promises";
import { standInFor } from "@acharapakha/factory-testkit-processes";
import { closeFixtures } from "../apps/api/tests/fixtures/folder.ts";
import { service } from "../apps/api/tests/fixtures/http.ts";
import { admissionVerb } from "../apps/cli/src/admission.ts";
import { createCommands } from "../apps/cli/src/commands.ts";
import { ask } from "../deploy/local/command.ts";
import { addresses, factoryCommand, onlyStart } from "../deploy/local/factory.ts";
import { startTickets } from "../deploy/local/setup.ts";
import { cleanHomes, PROJECT, recoveryHome, repository } from "../deploy/local/test/home.ts";
import { startCommand } from "../deploy/local/test/start-command.ts";
import { startMachine } from "../deploy/local/test/start-machine.ts";
import { withStartLock } from "./factory-up-lock.ts";

async function checkAutomaticAdmission(fixture: ReturnType<typeof recoveryHome>, note: string) {
  let mode: "manual" | "auto" = "manual";
  standInFor({
    bun: ({ args, env }) => {
      expect(args).toEqual([
        join(repository, "apps/cli/src/main.ts"),
        "--project",
        PROJECT,
        "admission",
        "auto",
        "--max-open",
        "1",
      ]);
      expect(env.FACTORY_HOME).toBe(fixture.at.home);
      mode = "auto";
      return {};
    },
  });
  expect(
    await startTickets(fixture.at, fixture.env, repository, (_file, args, env) => ask("bun", args, env)),
  ).toBeUndefined();
  expect(existsSync(note)).toBe(false);
  const send = service({}, []);
  const versions = await send("/versions");
  expect(versions.status).toBe(200);
  const versionBody: unknown = await versions.json();
  const fetch = spyOn(globalThis, "fetch").mockImplementation(
    Object.assign(
      async (input: RequestInfo | URL) => {
        const path = new URL(input instanceof Request ? input.url : String(input)).pathname;
        switch (path) {
          case "/versions":
            return Response.json(versionBody);
          case "/v1/capabilities":
            return Response.json({ versions: versionBody, authorizedChoices: [PROJECT], operations: [] });
          case `/v1/projects/${PROJECT}/capabilities`:
            return Response.json({
              versions: versionBody,
              projectId: PROJECT,
              name: "one",
              operations: ["GetAdmission"],
              channels: [],
            });
          case `/v1/projects/${PROJECT}/admission`:
            return Response.json({
              projectId: PROJECT,
              mode,
              maxOpen: 1,
              revision: 1,
              activeItemIds: [],
              draining: false,
            });
          default:
            return expect.unreachable(path);
        }
      },
      { preconnect: globalThis.fetch.preconnect },
    ),
  );
  try {
    const commands = createCommands(() => ({
      baseUrl: "http://127.0.0.1:8080",
      token: "synthetic",
      stateDir: fixture.at.home,
    }));
    const status = await admissionVerb(commands).run({
      args: [],
      options: {},
      project: PROJECT,
      terminal: false,
      ask: async () => expect.unreachable(),
      requireHiddenInput: () => expect.unreachable(),
      askHidden: async () => expect.unreachable(),
      show() {},
    });
    expect(status).toMatchObject({ status: "ok", text: expect.stringContaining("Mode: auto. Open items: 0 of 1") });
  } finally {
    fetch.mockRestore();
  }
}

async function boardCommand(fixture: ReturnType<typeof recoveryHome>, code: string) {
  const path = join(fixture.root, "board", "main.js");
  standInFor({
    "board-code": ({ args, env }) => {
      expect(args).toEqual([path, "code"]);
      expect(env.FACTORY_TOKEN).toBeUndefined();
      expect(env.FACTORY_BOARD_PORT).toBe(String(addresses(fixture.env).board));
      return { stdout: code };
    },
  });
  const lines: string[] = [];
  const status = await factoryCommand(["board"], fixture.env, {
    boardContractFile: fixture.boardContractFile,
    processes: { startOf: async () => "today", commandStart: async () => "today", exists: () => true },
    run: (_file, args, env) => ask("board-code", args, env),
    output: { log: (line) => lines.push(line), error: (line) => lines.push(line) },
  });
  expect(status, lines.join("\n")).toBe(0);
  expect(lines).toHaveLength(1);
  return lines[0];
}

describe("factory up", () => {
  afterEach(async () => {
    try {
      await closeFixtures();
    } finally {
      await cleanHomes();
    }
  });
  function chosen(updaterChannel = true) {
    const calls: string[][] = [];
    const signals: NodeJS.Signals[] = [];
    const replacements: { pid: number; args: string[]; env: NodeJS.ProcessEnv; children: number }[] = [];
    let children = 0;
    let stop: () => void = () => expect.unreachable();
    let finish = (_code: number, _said = "") => {};
    const ipc = Object.assign(new EventEmitter(), { connected: true });
    const fixture = recoveryHome(undefined, standInFor, {
      ...(updaterChannel && { ipc, progress() {} }), // A manual update can also be the parent.
      startUpdate(args, _cwd, _env, requestStop) {
        calls.push([...args]);
        children++;
        stop = requestStop;
        const ended = Promise.withResolvers<{ code: number; said: string }>();
        finish = (code, said = "") => ended.resolve({ code, said });
        return { ended: ended.promise.finally(() => children--), kill: (signal) => signals.push(signal) };
      },
      execve(_file, args, env) {
        replacements.push({ pid: process.pid, args, env, children });
      },
    });
    const file = join(fixture.at.data, "new-version.json");
    const due = { state: "due", available: "b".repeat(40), choice: "once-idle", changes: [] };
    const read = () => JSON.parse(readFileSync(file, "utf8"));
    return {
      fixture,
      ipc,
      file,
      read,
      due,
      calls,
      signals,
      replacements,
      get children() {
        return children;
      },
      stop: () => stop(),
      finish: (code: number, said?: string) => finish(code, said),
    };
  }

  it("a hand-back trial leaves a new choice for the returning launcher", async () =>
    withStartLock(async () => {
      const { fixture, file, read, due, calls, finish } = chosen();
      const marks: [string, string | undefined][] = [];
      for (const name of ["API", "proxy", "worker", "runner"]) {
        fixture.onProgram(name, (env) => {
          marks.push([name, env.FACTORY_HAND_BACK_TRIAL]);
          return name === "runner" ? { line: `Runner ready for ${PROJECT} on host ${env.FACTORY_HOST_ID}` } : {};
        });
      }
      const trial = { ...fixture.env, FACTORY_HAND_BACK_TRIAL: "1" };
      const result = await fixture.runCommand(
        ["up"],
        async () => {
          writeFileSync(file, JSON.stringify(due));
          fixture.notify();
          finish(0);
          await setImmediate();
          expect(calls).toHaveLength(0);
          expect(read()).toEqual(due);
          expect(JSON.parse(fixture.get("admission")).ready).toEqual([]);
        },
        trial,
      );
      expect(result.status, result.stderr).toBe(0);
      expect(marks).toEqual([
        ["API", undefined],
        ["proxy", undefined],
        ["worker", "1"],
        ["runner", "1"],
      ]);
      marks.length = 0;
      await fixture.start("up", async () => {
        expect(JSON.parse(fixture.get("admission")).ready).toEqual([PROJECT]);
        expect(marks).toEqual([
          ["API", undefined],
          ["proxy", undefined],
          ["worker", undefined],
          ["runner", undefined],
        ]);
        expect(calls).toHaveLength(1);
        finish(0);
        await setImmediate();
      });
    }));

  it("a trial stops if the update disconnected before startup", async () =>
    withStartLock(async () => {
      const { fixture, ipc } = chosen();
      fixture.env.FACTORY_HAND_BACK_TRIAL = "1";
      ipc.connected = false;
      const result = await fixture.run("up");
      expect(result.stdout).not.toContain("Starting local stack");
      expect(result.status, result.stderr).toBe(0);
      using _free = onlyStart(fixture.at);
    }));

  it("a ready trial releases the start lock when the update disconnects", async () =>
    withStartLock(async () => {
      const { fixture, ipc } = chosen();
      fixture.env.FACTORY_HAND_BACK_TRIAL = "1";
      fixture.onProgram("runner", (env) => ({ line: `Runner ready for ${PROJECT} on host ${env.FACTORY_HOST_ID}` }));
      await fixture.start("up", async () => {
        ipc.connected = false;
        ipc.emit("disconnect");
        await setImmediate();
        using _free = onlyStart(fixture.at);
      });
    }));

  it("rollback stays held when a worker fails and another project's runner sits out", async () =>
    withStartLock(async () => {
      const { fixture } = chosen();
      fixture.env.FACTORY_HAND_BACK_TRIAL = "rollback";
      fixture.projectFile(2);
      const marks: (string | undefined)[] = [];
      fixture.onProgram("worker", (env) => {
        marks.push(env.FACTORY_HAND_BACK_TRIAL);
        return env.FACTORY_PROJECTS === PROJECT ? { code: 1 } : {};
      });
      fixture.onProgram("runner", (env) => {
        marks.push(env.FACTORY_HAND_BACK_TRIAL);
        return { code: 75 };
      });
      await fixture.start("up");
      expect(fixture.read("admission").ready).toEqual([]);
      expect(marks).toEqual(["1", "1", "1"]);
    }));

  it("a hand-back trial fails if a worker fails or a runner sits out", async () =>
    withStartLock(async () => {
      for (const name of ["worker", "runner"]) {
        const { fixture } = chosen();
        fixture.env.FACTORY_HAND_BACK_TRIAL = "1";
        fixture.onProgram(name, () => ({ code: name === "runner" ? 75 : 1 }));
        const result = await fixture.run("up");
        expect(result.status, result.stdout).toBe(1);
      }
    }));

  it("retries saving a refusal while the same choice is still updating", async () =>
    withStartLock(async () => {
      const { fixture, file, read, due, calls, finish } = chosen();
      await fixture.start("up", async () => {
        for (const changed of [false, true]) {
          writeFileSync(file, JSON.stringify(due));
          fixture.notify();
          writeFileSync(`${file}.writing`, "");
          finish(1, "Checks failed.");
          await setImmediate();
          fixture.notify();
          expect(read().state).toBe("updating");
          rmSync(`${file}.writing`);
          const other = { ...due, state: "waiting", available: "c".repeat(40) };
          if (changed) writeFileSync(file, JSON.stringify(other));
          fixture.notify();
          expect(read()).toEqual(changed ? other : { state: "failed", reason: "Checks failed." });
        }
        expect(calls).toHaveLength(2);
      });
    }));

  it("starts the chosen update once and releases the pause with the refusal or an already included version", async () =>
    withStartLock(async () => {
      const { fixture, file, read, due, calls, finish } = chosen();
      await fixture.start("up", async () => {
        writeFileSync(file, JSON.stringify(due));
        fixture.notify();
        fixture.notify();
        expect(calls).toEqual([["deploy/local/factory.ts", "update", due.available, "--hand-back"]]);
        expect(read()).toEqual({ ...due, state: "updating" });
        finish(1, "The checks are not green.");
        await setImmediate();
        expect(read()).toEqual({ state: "failed", reason: "The checks are not green." });
        fixture.notify();
        expect(calls).toHaveLength(1);
        writeFileSync(file, JSON.stringify(due));
        fixture.notify();
        finish(0);
        await setImmediate();
        expect(read()).toEqual({ state: "updated" });
        // The command gave the choice back, and it became due again before the command ended.
        writeFileSync(file, JSON.stringify(due));
        fixture.notify();
        writeFileSync(file, JSON.stringify(due));
        finish(0);
        await setImmediate();
        expect(calls).toHaveLength(4);
        expect(read().state).toBe("updating");
        finish(0);
        await setImmediate();
      });
    }));

  it("hands back twice to the same launcher with no child left, then Ctrl-C ends it", async () =>
    withStartLock(async () => {
      const test = chosen(false);
      const { fixture, file, due, calls, signals, replacements } = test;
      // Even a stale mark on a normal start must not hold it or survive execve.
      fixture.env.FACTORY_HAND_BACK_TRIAL = "1";
      const marks: (string | undefined)[] = [];
      for (const role of ["worker", "runner"]) {
        fixture.onProgram(role, (env) => {
          marks.push(env.FACTORY_HAND_BACK_TRIAL);
          return {};
        });
      }
      fixture.env.FACTORY_ENV_FILTERED = String(process.pid);
      fixture.env.NODE_CHANNEL_FD = "3";
      writeFileSync(`${file}.writing`, "interrupted write");
      for (const available of [due.available, "c".repeat(40)]) {
        writeFileSync(file, JSON.stringify({ ...due, available, choice: "now" }));
        const result = await fixture.runCommand(["up"], async () => {
          expect(calls.at(-1)?.[2]).toBe(available);
          test.stop();
          try {
            while (readFileSync(fixture.at.running, "utf8") !== "[]") await setImmediate();
            expect(test.children).toBe(1);
            using _held = onlyStart(fixture.at);
            expect(replacements).toHaveLength(calls.length - 1);
            writeFileSync(file, JSON.stringify({ state: "updated" }));
          } finally {
            test.finish(0);
          }
          return "wait" as const;
        });
        expect(result.status, result.stderr).toBe(0);
        expect(existsSync(`${file}.writing`)).toBe(false);
        expect(replacements).toHaveLength(calls.length);
        expect(replacements.at(-1)).toMatchObject({
          pid: process.pid,
          children: 0,
          args: [process.execPath, join(fixture.root, "deploy/local/factory.ts"), "up"],
        });
        expect(replacements.at(-1)?.env).not.toHaveProperty("FACTORY_HAND_BACK_TRIAL");
        expect(replacements.at(-1)?.env).not.toHaveProperty("FACTORY_ENV_FILTERED");
        expect(replacements.at(-1)?.env).not.toHaveProperty("NODE_CHANNEL_FD");
        expect(marks.splice(0)).toEqual([undefined, undefined]);
      }
      await fixture.start("up", () => {
        fixture.stop();
        return undefined;
      });
      expect(signals).toEqual([]);
      expect(replacements).toHaveLength(2);
      expect(test.children).toBe(0);
      expect(readFileSync(fixture.at.running, "utf8")).toBe("[]");
    }));

  it("passes Ctrl-C to the command before or after giving up the lock and never restarts", async () =>
    withStartLock(async () => {
      for (const stopped of [false, true]) {
        const test = chosen();
        const { fixture, file, due, signals, replacements } = test;
        writeFileSync(file, JSON.stringify(due));
        const result = await fixture.runCommand(["up"], async () => {
          if (stopped) test.stop();
          await setImmediate();
          fixture.stop();
          test.finish(stopped ? 0 : 7);
        });
        expect(result.status).toBe(stopped ? 1 : 7);
        expect(signals).toEqual(["SIGINT"]);
        expect(replacements).toHaveLength(0);
        expect(test.children).toBe(0);
        expect(readFileSync(fixture.at.running, "utf8")).toBe("[]");
      }
    }));

  it("an empty home is told everything it lacks, and once it has it the factory starts, stops and starts again", async () =>
    withStartLock(async () => {
      const fixture = recoveryHome(undefined, standInFor);
      const { at, env, projectFile } = fixture;
      delete env.FACTORY_LINEAR_PLUGIN;
      delete env.FACTORY_CODEX_PROGRAM;
      const project = join(at.home, "project.yaml");
      const account = join(at.runner, "account");
      rmSync(project);
      const refused = async (...expected: RegExp[]) => {
        const result = existsSync(project)
          ? await fixture.run("up")
          : await startCommand(["up"], env, startMachine().system);
        expect(result.status, result.stderr).toBe(1);
        const [first, ...missing] = result.stderr.trimEnd().split("\n  - ");
        expect(first).toBe("The factory can't start yet:");
        expect(missing).toHaveLength(expected.length);
        for (const pattern of expected)
          expect(
            missing.some((line) => pattern.test(line)),
            result.stderr,
          ).toBe(true);
      };
      await refused(/There is no project file/);
      const secretAccount = "claude: hidden-account@example.org\n";
      writeFileSync(account, secretAccount, { mode: 0o644 });
      writeFileSync(project, readFileSync(join(repository, "deploy/local/project.example.yaml")), { mode: 0o600 });
      await refused(/chmod 600/, /angle brackets/);
      chmodSync(account, 0o600);
      projectFile(1);
      await refused(/No Claude plugin brings Linear/);
      const plugin = join(env.HOME ?? expect.unreachable(), ".claude/plugins/synced/one/tracker");
      mkdirSync(join(plugin, ".claude-plugin"), { recursive: true });
      writeFileSync(join(plugin, ".claude-plugin/plugin.json"), '{"name":"tracker"}');
      writeFileSync(
        join(plugin, ".mcp.json"),
        '{"mcpServers":{"linear":{"type":"http","url":"https://mcp.linear.app/mcp"}}}',
      );

      const port = addresses(fixture.env).board;
      fixture.put("mounted", "");
      fixture.onProgram("runner", ({ FACTORY_HOST_ID }) => ({
        line: `Runner ready for ${PROJECT} on host ${FACTORY_HOST_ID}\nAPI confirmed program checks for ${PROJECT}: ready`,
      }));
      fixture.onProgram("board", (env) => {
        expect(env.FACTORY_BOARD_PORT).toBe(String(port));
        expect(env.FACTORY_API_URL).toBe(`http://127.0.0.1:${addresses(fixture.env).api}`);
        expect(env.FACTORY_TOKEN).toBeTruthy();
        fixture.put(`board-code:${env.FACTORY_BOARD_ROOT}`, String(port));
        return undefined;
      });
      const note = join(fixture.at.home, ".starts-tickets");
      copyFileSync(join(fixture.at.home, "project.yaml"), note);
      const start = await fixture.start("up", async () => {
        const second = await fixture.run("up");
        expect(second.status).toBe(1);
        expect(second.stderr).toMatch(/Another start of the factory runs/);
        const board = await boardCommand(fixture, `Stand-in code for port ${port}`);
        expect(board).toBe(`Stand-in code for port ${port}`);
        expect(fixture.get("mounted")).toBe("db");
        await checkAutomaticAdmission(fixture, note);
      });
      expect(start.stdout.trimEnd().split("\n").at(-1)).toBe("The factory is stopped.");
      expect(start.calls).toMatch(/stack-up[\s\S]*stack-down/);
      expect(fixture.get("mounted")).toBe("");
      expect(readFileSync(fixture.at.running, "utf8")).toBe("[]");

      fixture.put("mounted", "db");
      fixture.put("partial", fixture.healthy);
      fixture.env.FACTORY_BOARD_APP = join(fixture.root, "no-board");
      const restarted = await fixture.start("up");
      expect(restarted.text).toMatch(/cannot check the board/);
      expect(restarted.calls).not.toMatch(/stack-(up|down)/);
      expect(fixture.get("mounted")).toBe("db");
      expect(readFileSync(fixture.at.running, "utf8")).toBe("[]");
      const output = start.text + restarted.text;
      expect(output).not.toContain(secretAccount.trim());
      for (const name of readdirSync(join(fixture.at.secrets, "postgres"))) {
        const secret = readFileSync(join(fixture.at.secrets, "postgres", name), "utf8").trim();
        expect(output).not.toContain(secret);
      }
    }));

  it("an empty home can start with an independently installed board and request its code", async () =>
    withStartLock(async () => {
      const fixture = recoveryHome(undefined, standInFor);
      const live = await fixture.start("up", async () => {
        expect(await boardCommand(fixture, "DEMO-1234")).toMatch(/^[A-Z0-9]{4}-[A-Z0-9]{4}$/);
      });
      expect(live.stdout).toContain(`Board: http://factory.localhost:${addresses(fixture.env).board}`);
    }));
});
