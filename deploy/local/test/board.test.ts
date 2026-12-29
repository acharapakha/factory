import { afterEach, describe, expect, it } from "bun:test";
import { EventEmitter } from "node:events";
import { copyFileSync, readFileSync, realpathSync } from "node:fs";
import { join } from "node:path";
import { PassThrough } from "node:stream";
import { boardProgram, findBoard } from "../board.ts";
import { boardCommand, endBoard, makeSecrets, places, writePrivate } from "../factory.ts";
import { type SupervisorSystem, supervise } from "../supervisor.ts";
import { cleanHomes, home, repository } from "./home.ts";
import { releases } from "./releases.ts";

class BoardHandle extends EventEmitter {
  stdin = new PassThrough();
  stdout = new PassThrough();
  stderr = new PassThrough();
  exitCode: number | null = null;
  readonly pid: number;
  constructor(pid: number) {
    super();
    this.pid = pid;
  }
}

describe("board", () => {
  const cleanups: (() => Promise<void>)[] = [];
  afterEach(async () => {
    try {
      for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
    } finally {
      await cleanHomes();
    }
  });

  it("an install ends the running board, and the supervisor starts the installed one", async () => {
    const at = places(join(home(), ".factory"));
    makeSecrets(at);
    const contractFile = join(at.home, "client-release.json");
    copyFileSync(join(repository, "packages/contracts/client-release.json"), contractFile);
    const { web, archive, current, serve } = releases(at.home);
    const install = async (version: string, changes = {}, env = {}) => {
      serve(version, archive(version, changes));
      return boardCommand(at, env, ["install", version], end, undefined, undefined, contractFile).catch(
        (error: unknown) => (error instanceof Error ? error.message : String(error)),
      );
    };
    const handles: BoardHandle[] = [];
    let started = Promise.withResolvers<string>();
    let since = "a factory that has ended";
    let boardPid: number | undefined;
    const record = () =>
      writePrivate(
        at.running,
        JSON.stringify([
          { name: "factory:up", pid: 100, since },
          ...(boardPid === undefined ? [] : [{ name: "board", pid: boardPid, since: "today" }]),
        ]),
      );
    const stop = new AbortController();
    const system: SupervisorSystem = {
      start(program) {
        const board = new BoardHandle(handles.length + 1);
        const entry = program.command[1];
        if (!entry) expect.unreachable();
        handles.push(board);
        board.stdin.on("data", () => board.stdout.write(`Board ready: ${readFileSync(entry, "utf8")}\n`));
        return board;
      },
      send(child) {
        if (child.exitCode !== null) return;
        Object.assign(child, { exitCode: 0 });
        child.emit("exit", 0);
        child.emit("close");
      },
      timer(ms) {
        const done = ms === 10 ? Promise.resolve("late" as const) : new Promise<"late">(() => {});
        return { done, clear() {} };
      },
    };
    const end = async () => {
      const startOf = async (pid: number) =>
        pid === 100 || handles.some((board) => board.pid === pid && board.exitCode === null) ? "today" : undefined;
      return endBoard(at, { startOf, commandStart: startOf, exists: () => false }, (pid) => {
        const board = handles.find((handle) => handle.pid === pid);
        if (!board) expect.unreachable();
        system.send(board, "SIGTERM");
      });
    };
    expect(await install("1.0.0")).toBe("Board 1.0.0 is installed for the next start.");
    const board = findBoard(at.home, {}, contractFile);
    if ("problem" in board) expect.unreachable(board.problem);
    const running = supervise(
      {
        programs: boardProgram(board, {}, 8093),
        signal: stop.signal,
        report: (line) => {
          if (line.startsWith("[board] Board ready:")) started.resolve(line);
        },
        running: (programs) => {
          boardPid = programs[0]?.pid;
          record();
        },
        againAfterMs: [10],
      },
      system,
    );
    cleanups.push(async () => {
      stop.abort();
      await running;
    });
    expect(await started.promise).toBe("[board] Board ready: 1.0.0");
    const first = handles[0];
    const later = "is installed for the next start.";
    expect(await install("1.0.1")).toBe(`Board 1.0.1 ${later}`);
    since = "today";
    record();
    expect(await install("1.0.2", {}, { FACTORY_BOARD_APP: "/stand-in-board" })).toBe(`Board 1.0.2 ${later}`);
    expect(await install("1.0.3", { contract: "2.0.0" })).toMatch(/needs contract 2\.0\.0/);
    expect(current()).toBe("1.0.2");
    expect(first?.exitCode).toBeNull();

    started = Promise.withResolvers<string>();
    expect(await install("1.1.0")).toBe(
      "Board 1.1.0 is installed. The running board was ended, for the factory to start the installed one.",
    );
    expect(await started.promise).toBe("[board] Board ready: 1.1.0");
    expect(first?.exitCode).toBe(0);
    expect(realpathSync(join(web, "current/main.js"))).toBe(join(web, "1.1.0/main.js"));
  });
});
