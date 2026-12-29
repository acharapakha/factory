import "@acharapakha/factory-testkit-processes";

import { afterEach, beforeEach, describe, expect, it, jest, spyOn } from "bun:test";
import { EventEmitter } from "node:events";
import { chmodSync, mkdirSync, mkdtempSync, readdirSync, realpathSync, rmSync } from "node:fs";
import { connect, createServer, Server, type Socket } from "node:net";
import { dirname, join } from "node:path";
import { tmuxAttachView } from "@acharapakha/factory-connectors/attach-tmux";

function failedServer() {
  const child = Object.assign(new EventEmitter(), { pid: undefined, exitCode: 1, signalCode: null, kill: () => false });
  queueMicrotask(() => child.emit("close", 1));
  return child;
}

function outcome(result: Awaited<ReturnType<ReturnType<typeof tmuxAttachView>["start"]>>) {
  return JSON.stringify(result.ok ? "started" : result.error);
}

function serverStandIn(mode: number, cleanups: (() => unknown)[]) {
  const pid = 2_000_000_000;
  const connections: Socket[] = [];
  const server = createServer((connection) => {
    connections.push(connection);
    connection.end();
  });
  const events = new EventEmitter();
  let stopped = false;
  function stop() {
    if (stopped) return false;
    stopped = true;
    server.close();
    events.emit("close", 0);
    return true;
  }
  cleanups.push(() => {
    stop();
  });
  const spawnServer: NonNullable<Parameters<typeof tmuxAttachView>[0]["spawnServer"]> = (_file, args) => {
    const path = args.at(-1);
    if (!path) expect.unreachable();
    server.listen(path);
    chmodSync(path, mode);
    return Object.assign(events, { pid, exitCode: null, signalCode: null, kill: stop });
  };
  const runCommand: NonNullable<Parameters<typeof tmuxAttachView>[0]["runCommand"]> = async (_file, args) => {
    expect(args).toContain("new-session");
    const path = args[2];
    if (!path) expect.unreachable();
    const renderer = connect(join(dirname(path), "feed"));
    renderer.on("error", stop);
    renderer.once("close", stop);
    renderer.write("ready");
    return { stdout: `${pid} ${pid + 1}\n` };
  };
  return { connections, spawnServer, runCommand };
}

describe("view", () => {
  const cleanups: (() => unknown)[] = [];
  let root: string;
  beforeEach(() => {
    root = realpathSync(mkdtempSync("/tmp/view-test-"));
    cleanups.push(() => rmSync(root, { recursive: true, force: true }));
  });
  afterEach(() => {
    const errors: unknown[] = [];
    for (const cleanup of cleanups.splice(0).reverse()) {
      try {
        cleanup();
      } catch (error) {
        errors.push(error);
      }
    }
    if (errors.length) throw new AggregateError(errors, "Fixture cleanup failed");
  });

  // Why: a shared root lets another user replace a whole view directory.
  it("an insecure root is unavailable before launch", async () => {
    const view = tmuxAttachView({ root, authority: { check: async () => true } });
    chmodSync(root, 0o777);
    if ((await view.health()).status !== "unavailable") expect.unreachable();
    const result = await view.start("run");
    if ((result.ok ? "started" : result.error.kind) !== "unsafe") expect.unreachable();
    expect(readdirSync(root)).toStrictEqual([]);
  });

  // Why: no process may start while binding the feed can still fail.
  it("the feed is listening before tmux starts", async () => {
    let listening = false;
    const emit = Server.prototype.emit;
    const events = spyOn(Server.prototype, "emit").mockImplementation(function (
      this: Server,
      event: string,
      ...args: unknown[]
    ) {
      if (event === "listening") listening = true;
      return emit.call(this, event, ...args);
    });
    cleanups.push(() => {
      events.mockRestore();
    });
    const launches: boolean[] = [];
    const view = tmuxAttachView({
      root,
      authority: { check: async () => true },
      spawnServer: (_file, args, options) => {
        launches.push(listening);
        const path = options.cwd;
        expect(args).toContain(join(path, "tmux"));
        expect(readdirSync(path)).toContain("feed");
        return failedServer();
      },
    });
    const result = await view.start("run");
    expect(result.ok).toBe(false);
    expect(launches).toStrictEqual([true]);
  });

  // Why: one common reason leaves nothing to look for when a view does not start, and an error's own text can hold a path.
  it("a view that does not start says which step failed", async () => {
    const reason = (text: string) => JSON.stringify({ kind: "unavailable", reason: `viewer is unavailable: ${text}` });
    const view = tmuxAttachView({ root, authority: { check: async () => true }, spawnServer: failedServer });
    const long = join(root, "x".repeat(80));
    mkdirSync(long, { mode: 0o700 });
    const far = tmuxAttachView({ root: long, authority: { check: async () => true } });
    expect(outcome(await far.start("run"))).toBe(reason("its private folder could not be made"));

    const emit = Server.prototype.emit;
    const feed = spyOn(Server.prototype, "emit").mockImplementation(function (
      this: Server,
      event: string,
      ...args: unknown[]
    ) {
      if (event === "listening") return emit.call(this, "error", new Error(root));
      return emit.call(this, event, ...args);
    });
    expect(outcome(await view.start("run"))).toBe(reason("its feed could not be opened"));
    feed.mockRestore();

    expect(outcome(await view.start("run"))).toBe(reason("the tmux server did not start"));
  });

  // Why: a socket that others can use may not be ours, so probing it must not connect.
  it("a shared server socket gets no connection", async () => {
    const tmux = serverStandIn(0o666, cleanups);
    const view = tmuxAttachView({
      root,
      authority: { check: async () => true },
      spawnServer: tmux.spawnServer,
      runCommand: () => expect.unreachable(),
    });
    jest.useFakeTimers();
    cleanups.push(() => jest.useRealTimers());
    const starting = view.start("run");
    await new Promise<void>((resolve) => setImmediate(resolve));
    await jest.advanceTimersByTimeAsync(250);
    expect(outcome(await starting)).toMatch(/: the tmux server did not start"/);
    expect(tmux.connections).toStrictEqual([]);
  });

  // A failed directory removal must leave the view closed to clients but still removable.
  it("a view retries directory removal once for concurrent stops", async () => {
    const tmux = serverStandIn(0o600, cleanups);
    const view = tmuxAttachView({
      root,
      authority: { check: async () => true },
      spawnServer: tmux.spawnServer,
      runCommand: tmux.runCommand,
    });
    const result = await view.start("run");
    if (!result.ok) expect.unreachable(JSON.stringify(result));
    const handle = result.value;
    chmodSync(root, 0o500);
    try {
      await expect(view.stop(handle)).rejects.toThrow();
      expect(view.append(handle, { sequence: 1, phase: "running" })).toStrictEqual({
        ok: false,
        error: { kind: "unknown_view" },
      });
      if (readdirSync(root).length !== 1) expect.unreachable();
    } finally {
      chmodSync(root, 0o700);
    }
    const retry = view.stop(handle);
    const concurrent = view.stop(handle);
    await Promise.all([retry, concurrent]);
    if (retry !== concurrent) expect.unreachable();
    expect(readdirSync(root)).toStrictEqual([]);
  });
});
