import { afterEach, beforeEach, describe, expect, it, jest, mock, spyOn } from "bun:test";
// biome-ignore lint/style/noRestrictedImports: Types for the testkit child adapter.
import type { ExecFileOptions, SpawnOptions } from "node:child_process";
import fs, {
  chmodSync,
  closeSync,
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  openSync,
  readdirSync,
  realpathSync,
  renameSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { connect, createServer, Server, Socket } from "node:net";
import { dirname, join } from "node:path";
import { createInterface } from "node:readline";
import { promisify } from "node:util";
import {
  type AttachViewResult,
  VIEW_LOADING_LABEL,
  VIEW_ROW_LIMIT,
  type ViewCommand,
} from "@acharapakha/factory-ports/attach-view";
import { attachViewConformance } from "@acharapakha/factory-ports/attach-view/conformance";
import { type Answer, type Call, standInFor } from "@acharapakha/factory-testkit-processes";

// biome-ignore lint/style/noRestrictedImports: This imports the testkit mock installed above.
const childProcess = await import("node:child_process");
type Child = ReturnType<typeof childProcess.spawn>;
const fakeSpawn = childProcess.spawn;
const fakeExec = childProcess.execFile;
const spawned = new Map<string, Child[]>();
const terminals = new Map<number, Display>();

interface Display {
  server?: Tmux;
  hint?: string | undefined;
  detach?: () => void;
  nested?: Display;
  outerAttached?: boolean;
}

function track(args: readonly string[], child: Child) {
  const key = JSON.stringify(args);
  const queue = spawned.get(key) ?? [];
  queue.push(child);
  spawned.set(key, queue);
}

function childFor(args: readonly string[]) {
  const key = JSON.stringify(args);
  const queue = spawned.get(key);
  const child = queue?.shift();
  if (!queue?.length) spawned.delete(key);
  if (!child) throw new Error(`Missing child for ${args.join(" ")}`);
  return child;
}

const descriptors = new WeakMap<Child, number>();
const spawn = (file: string, args: string[], options: SpawnOptions) => {
  const child = fakeSpawn(file, args, options);
  const fd = Array.isArray(options.stdio) ? options.stdio[0] : undefined;
  if (typeof fd === "number") descriptors.set(child, fd);
  track(args, child);
  if (args[0] === "-D") startTmux(child, args, options.env ?? {});
  return child;
};

// Retain the testkit child on the result, as Node's promisified execFile does.
const execFile = Object.assign(
  (file: string, args: string[], options: ExecFileOptions, done: (error: Error | null, stdout: string) => void) =>
    fakeExec(file, args, { ...options, encoding: "utf8" }, done),
  {
    [promisify.custom](file: string, args: string[], options: ExecFileOptions) {
      const result = Promise.withResolvers<{ stdout: string }>();
      const child = execFile(file, args, options, (error, stdout) => {
        if (error) result.reject(error);
        else result.resolve({ stdout });
      });
      track(args, child);
      return Object.assign(result.promise, { child });
    },
  },
);
mock.module("node:child_process", () => ({ spawn, execFile }));

function delay<T>(ms: number, value?: T, options?: { signal?: AbortSignal; ref?: boolean }) {
  return new Promise<T | undefined>((resolve, reject) => {
    const signal = options?.signal;
    if (signal?.aborted) {
      reject(signal.reason);
      return;
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", abort);
      resolve(value);
    }, ms);
    if (options?.ref === false) timer.unref();
    function abort() {
      clearTimeout(timer);
      reject(signal?.reason);
    }
    signal?.addEventListener("abort", abort, { once: true });
  });
}
mock.module("node:timers/promises", () => ({ setTimeout: delay }));
mock.module("node:tty", () => ({ isatty: (fd: number) => terminals.has(fd) }));

const { pane: createPane, tmuxAttachView } = await import("@acharapakha/factory-connectors/attach-tmux");

interface Tmux {
  child: Child;
  listener: Server;
  pane?: Socket;
  panePid: number;
  suspended?: boolean;
  display: ReturnType<typeof createPane>;
  label: string;
  settings: string[][];
  clients: Map<Child, () => void>;
}

const servers = new Map<string, Tmux>();
const foreground = new Map<number, Tmux>();
let failure: { command: string; when: () => boolean } | undefined;
let held:
  | { looked: (look: Look) => unknown; hang: boolean; count: number; client?: Child; release?: () => void }
  | undefined;
let beforeListen: ((listen: () => void) => void) | undefined;
let onSession: (() => void) | undefined;
const never = new Promise<Answer>(() => {});

function paneAlive(server: Tmux) {
  return server.pane !== undefined && !server.pane.destroyed;
}

function endPane(server: Tmux) {
  server.suspended = false;
  server.pane?.destroy();
  for (const detach of server.clients.values()) detach();
  server.child.kill();
}

function startTmux(child: Child, args: readonly string[], env: NodeJS.ProcessEnv) {
  const path = args.at(-1);
  if (!path) expect.unreachable();
  expect(args).toEqual(["-D", "-f", "/dev/null", "-S", path]);
  expectEnvironment(env);
  const listener = createServer((socket) => socket.end());
  const server: Tmux = {
    child,
    listener,
    panePid: (child.pid ?? 0) + 1_000_000,
    display: createPane(),
    label: VIEW_LOADING_LABEL,
    settings: [],
    clients: new Map(),
  };
  servers.set(path, server);
  if (child.pid !== undefined) foreground.set(child.pid, server);
  const listen = () => {
    listener.listen(path);
    chmodSync(path, 0o600);
  };
  if (beforeListen) beforeListen(listen);
  else listen();
  child.once("exit", () => {
    listener.close();
    for (const detach of server.clients.values()) detach();
  });
}

function expectEnvironment(env: NodeJS.ProcessEnv) {
  expect(env.HOME).toBe("/dev/null");
  expect(env.SHELL).toBe("/bin/sh");
  expect(env).not.toHaveProperty("XDG_CONFIG_HOME");
  expect(env).not.toHaveProperty("TMUX");
  expect(env).not.toHaveProperty("VIEW_CANARY");
}

function tmux({ args, env }: Call): Answer | Promise<Answer> {
  const child = childFor(args);
  expectEnvironment(env);
  if (args[0] === "-V") return { stdout: "tmux 3.5\n" };
  if (args[0] === "-D") return never;
  const path = args[2];
  if (!path) throw new Error("Missing tmux socket");
  expect(args.slice(0, 3)).toEqual(["-N", "-S", path]);
  const server = servers.get(path);
  if (!server) return { status: 1, stderr: "no server running" };
  const identity = `${server.child.pid} ${server.panePid}\n`;
  const command = args[3];
  switch (command) {
    case "new-session": {
      onSession?.();
      expect(args.slice(4, 10)).toEqual(["-d", "-P", "-F", "#{pid} #{pane_pid}", "-s", "view"]);
      expect(args[14]).toBe(process.execPath);
      expect(args[15]).toMatch(/renderer\.ts$/);
      for (const item of args.slice(16)) {
        if (item === ";") server.settings.push([]);
        else server.settings.at(-1)?.push(item);
      }
      const pane = connect(join(dirname(path), "feed"));
      server.pane = pane;
      pane.on("error", () => {});
      pane.once("close", () => {
        if (!server.suspended) endPane(server);
      });
      pane.once("connect", () => pane.write("ready"));
      const waiting = setTimeout(() => {
        server.label = "Waiting for first turn";
      }, 2000);
      pane.once("close", () => clearTimeout(waiting));
      const lines = createInterface({ input: pane });
      lines.on("error", () => {});
      lines.on("line", server.display.receive);
      return failed(command) ? { status: 1 } : { stdout: identity };
    }
    case "list-panes":
      return failed(command) || !paneAlive(server)
        ? { status: 1 }
        : { stdout: args.at(-1) === "#{pid}" ? `${server.child.pid}\n` : identity };
    case "attach-session": {
      expect(args.slice(4)).toEqual(["-r", "-t", "view"]);
      const fd = descriptors.get(child);
      const display = fd === undefined ? undefined : terminals.get(fd);
      if (!display) throw new Error("Missing client terminal");
      const exit = Promise.withResolvers<Answer>();
      const detach = () => exit.resolve({});
      const release = () => {
        if (child.exitCode !== null || child.signalCode !== null) return;
        server.clients.set(child, detach);
        display.server = server;
        const format = setting(server, "status-format[0]");
        display.hint =
          /^(tmux|screen)/.test(env.TERM ?? "") && format?.includes("Detach: Ctrl-B Ctrl-B d")
            ? "Detach: Ctrl-B Ctrl-B d"
            : format?.match(/Detach: Ctrl-B d/)?.[0];
        display.detach = detach;
        chmodSync(path, 0o700);
      };
      child.once("exit", () => {
        server.clients.delete(child);
        delete display.server;
        delete display.hint;
        delete display.detach;
      });
      if (held && !held.client) Object.assign(held, { client: child, release });
      else release();
      return exit.promise;
    }
    case "list-clients": {
      if (failed(command)) return { status: 1 };
      const gate = held;
      if (gate?.client && gate.release && !server.clients.has(gate.client)) {
        const { client, release, looked } = gate;
        const report = () => looked({ client, process: child, count: ++gate.count, release });
        if (gate.hang) {
          queueMicrotask(report);
          return never;
        }
        child.once("close", () => queueMicrotask(report));
      }
      return { stdout: [...server.clients.keys()].map((client) => `${client.pid}\n`).join("") };
    }
    default:
      throw new Error(`Unexpected tmux command: ${args.join(" ")}`);
  }
}

standInFor({ tmux });

function failed(command: string) {
  return failure?.command === command && failure.when();
}

function setting(server: Tmux, name: string) {
  return server.settings.find(([command, , option]) => command === "set-option" && option === name)?.[3];
}

async function terminal() {
  const fd = openSync("/dev/null", "r+");
  const display: Display = {};
  terminals.set(fd, display);
  return {
    terminal: { fd, term: "xterm-256color" },
    display,
    screen: async (columns = 260, height = 24) => {
      // Let the connector's queued write reach the feed before reading its rows.
      for (let i = 0; i < 3; i++) await new Promise<void>((resolve) => setImmediate(resolve));
      if (display.nested && !display.outerAttached) return "";
      const { server, hint } = display.nested ?? display;
      if (!server) return "";
      return [server.display.screen(columns, height, server.label), hint].filter(Boolean).join("\n");
    },
    type: async (bytes: string) => {
      const target = display.nested ?? display;
      if (display.nested && bytes === "\x02d") {
        display.outerAttached = false;
        return;
      }
      const prefix = display.nested ? "\x02\x02d" : "\x02d";
      if (
        bytes === prefix &&
        setting(target.server ?? expect.unreachable(), "prefix") === "C-b" &&
        target.server?.settings.some((args) => args.join(" ") === "bind-key -T prefix d detach-client")
      )
        target.detach?.();
    },
    dispose: async () => {
      if (terminals.delete(fd)) closeSync(fd);
    },
  };
}

const missing = () => Object.assign(new Error("No such process"), { code: "ESRCH" });

function fakeSignals() {
  const signals = spyOn(process, "kill").mockImplementation((pid, signal) => {
    const server = foreground.get(pid) ?? [...foreground.values()].find((server) => server.panePid === pid);
    if (!server) throw missing();
    const isServer = pid === server.child.pid;
    if (signal === 0) {
      if (isServer ? server.child.signalCode !== null : !paneAlive(server) && !server.suspended) throw missing();
    } else if (signal === "SIGSTOP") {
      server.suspended = true;
    } else if (signal === "SIGKILL") {
      endPane(server);
    } else {
      throw new Error(`Unexpected signal ${signal}`);
    }
    return true;
  });
  return signals;
}

function makeRoot() {
  return realpathSync(mkdtempSync("/tmp/view-test-"));
}

function value<T>(result: AttachViewResult<T>): T {
  if (!result.ok) expect.unreachable(JSON.stringify(result.error));
  return result.value;
}

function socket(root: string) {
  const dirs = readdirSync(root).filter((name) => lstatSync(join(root, name)).isDirectory());
  expect(dirs.length, "one private directory per view").toBe(1);
  return join(root, dirs[0] ?? "", "tmux");
}

function state(path: string) {
  return servers.get(path) ?? expect.unreachable("Missing tmux server");
}

function clientIds(path: string) {
  return [...state(path).clients.keys()].map((client) => client.pid);
}

async function turns() {
  for (let i = 0; i < 6; i++) await new Promise<void>((resolve) => setImmediate(resolve));
}

async function tick(ms: number) {
  await jest.advanceTimersByTimeAsync(ms);
  await turns();
}

async function pending(ended: Promise<unknown>) {
  await turns();
  expect(await Promise.race([ended, Promise.resolve("pending")])).toBe("pending");
}

async function shown(watching: Awaited<ReturnType<typeof terminal>>, check: (screen: string) => boolean) {
  for (let i = 0; i < 20; i++) {
    const screen = await watching.screen();
    if (check(screen)) return screen;
  }
  expect.unreachable(await watching.screen());
}

function failCommand(command: string, when: () => boolean) {
  failure = { command, when };
}

interface Look {
  client: Child;
  process: Child;
  count: number;
  release: () => void;
}
/**
 * Puts a gate before the next viewer client, so it can't attach by itself, and calls `looked` after each look for it.
 * The clock stands still: only `looked` decides what comes first, however slow the machine is. With `hang` a look never
 * ends by itself and ignores SIGTERM, and `looked` is called once it runs.
 */
function holdClient(looked: (look: Look) => unknown, hang = false) {
  held = { looked, hang, count: 0 };
}
const outcome = (result: AttachViewResult<unknown>) => (result.ok ? "opened" : JSON.stringify(result.error));
const limit = { timeout: 10_000 };

function suspendRenderer(root: string) {
  const server = state(socket(root));
  server.suspended = true;
  return () => [
    ...(server.child.signalCode === null ? [server.child.pid ?? expect.unreachable()] : []),
    ...(paneAlive(server) || server.suspended ? [server.panePid] : []),
  ];
}

/** Calls `connected` for each connection that a client socket of this process gets or is refused. */
function watchConnections(connected: (outcome: "accepted" | "refused") => void) {
  const emit = Socket.prototype.emit;
  spyOn(Socket.prototype, "emit").mockImplementation(function (this: Socket, event: string, ...args: unknown[]) {
    if (event === "connect") connected("accepted");
    if (event === "error" && (args[0] as NodeJS.ErrnoException).code === "ECONNREFUSED") connected("refused");
    return emit.call(this, event, ...args);
  });
}

describe("view programs", () => {
  const fixtureCleanups: (() => unknown)[] = [];

  function fixture(root: string, check = async () => true) {
    jest.useFakeTimers();
    fakeSignals();
    const view = tmuxAttachView({ root, authority: { check } });
    return {
      root,
      view,
      start: async () => {
        const handle = value(await view.start("run"));
        fixtureCleanups.push(() => view.stop(handle));
        return handle;
      },
      watch: async () => {
        const watching = await terminal();
        fixtureCleanups.push(watching.dispose);
        return watching;
      },
    };
  }

  let releaseClose: (() => void) | undefined;
  let testRoot: string;
  beforeEach(() => {
    testRoot = makeRoot();
    fixtureCleanups.push(() => rmSync(testRoot, { recursive: true, force: true }));
  });

  function extraFixture() {
    const root = makeRoot();
    fixtureCleanups.push(() => rmSync(root, { recursive: true, force: true }));
    return fixture(root);
  }

  afterEach(async () => {
    releaseClose?.();
    releaseClose = undefined;
    try {
      const errors: unknown[] = [];
      for (const cleanup of fixtureCleanups.splice(0).reverse()) {
        try {
          await cleanup();
        } catch (error) {
          errors.push(error);
        }
      }
      if (errors.length) throw new AggregateError(errors, "Fixture cleanup failed");
    } finally {
      mock.restore();
      servers.clear();
      foreground.clear();
      failure = undefined;
      held = undefined;
      beforeListen = undefined;
      onSession = undefined;
      jest.useRealTimers();
    }
  });

  attachViewConformance("connector-attach-tmux", async (authority) => {
    fakeSignals();
    return {
      view: tmuxAttachView({ root: testRoot, authority }),
      terminal,
      // The enclosing suite removes the root after conformance closes its handles.
      dispose: async () => {},
    };
  });

  // Why: repeated samples of one command must replace its tail without displacing activity.
  it("keeps activity and just the current command through output and exit", async () => {
    const { view, start, watch } = fixture(testRoot);
    const handle = await start();
    const watching = await watch();
    value(await view.open(handle, "grant", watching.terminal));
    value(view.append(handle, { phase: "in_turn" }));
    const visible = { variant: "visible", command: "make test", lines: [], cut: false, partial: false } as const;
    value(view.append(handle, { command: { view: visible, end: null } }));
    expect(await shown(watching, (s) => s.includes("Nothing printed yet."))).toContain("Running.");
    value(view.append(handle, { command: { view: { ...visible, lines: ["first", "second"] }, end: null } }));
    expect(await shown(watching, (s) => s.includes("second"))).toContain("| first\n| second");
    const end = { reason: "exited", exitCode: 2, durationMs: 1350 } as const;
    value(view.append(handle, { command: { view: { ...visible, lines: ["last"], cut: true }, end } }));
    const screen = await shown(watching, (s) => s.includes("last"));
    expect(screen).toContain("phase=in_turn");
    expect(screen).toContain("Command > make test\nExited with code 2 after 1350 ms.");
    expect(screen).toContain("Earlier output omitted.\n| last");
    expect(screen).not.toMatch(/first|second|Running|Nothing printed/);
    expect(screen.match(/make test/g)).toHaveLength(1);
  });

  // Why: terminal commands and fake status lines in either field must stay inside their marked row.
  it("quotes hostile text and clips before it can wrap past the output marker", async () => {
    const { view, start, watch } = fixture(testRoot);
    const handle = await start();
    const watching = await watch();
    value(await view.open(handle, "grant", watching.terminal));
    const attack = "\r\n\x1b[2J\x07\u009b\u061c\u2028\u202e\u2069";
    const command = `echo ${attack}${"x".repeat(300)}`;
    const lines = ["phase=stopped", `Running.${attack}`, `${"x".repeat(300)}hidden`];
    const sample = { variant: "visible", command, lines, cut: false, partial: false } as const;
    value(view.append(handle, { command: { view: sample, end: null } }));
    await shown(watching, (s) => s.includes("phase=stopped"));
    const screen = await watching.screen(60);
    expect(screen).not.toMatch(/[^\n -~]|hidden/u);
    expect(screen.split("\n").filter((s) => s.includes("Running.") || s.includes("phase="))).toEqual([
      "Running. Activity unknown.",
      "| phase=stopped",
      expect.stringMatching(/^\| Running\./),
    ]);
    expect(screen).toContain("Command > echo ");
    expect(screen.split("\n").every((s) => s.length <= 60)).toBe(true);
  });

  // Why: an activity burst and a short pane must leave the latest output attached to its command.
  it("keeps the command through overflow and marks output omitted to fit", async () => {
    const { view, start, watch } = fixture(testRoot);
    const handle = await start();
    const watching = await watch();
    value(await view.open(handle, "grant", watching.terminal));
    const lines = ["one", "two", "three", "four", "five"];
    const sample = { variant: "visible", command: "build", lines, cut: false, partial: false } as const;
    value(view.append(handle, { command: { view: sample, end: null } }));
    for (let sequence = 0; sequence <= VIEW_ROW_LIMIT; sequence++) value(view.append(handle, { sequence }));
    await shown(watching, (s) => s.includes("sequence=200"));
    expect(await watching.screen(50, 7)).toContain(
      "[updates dropped]\nsequence=200\nCommand > build\nRunning. Activity unknown.\nEarlier output omitted.\n| four\n| five",
    );
  });

  // Why: silence, incomplete output and a refusal to show text mean different things to the owner.
  it("explains missing text and removes the last visible sample even when the command ends", async () => {
    const { view, start, watch } = fixture(testRoot);
    const handle = await start();
    const watching = await watch();
    value(await view.open(handle, "grant", watching.terminal));
    async function show(command: ViewCommand, sentence: string) {
      value(view.append(handle, { command }));
      return shown(watching, (s) => s.includes(sentence));
    }
    await show(null, "No command yet.");
    const visible = { variant: "visible", command: "check", lines: ["old text"], cut: false, partial: true } as const;
    const running = { view: visible, end: null };
    const screen = await show({ ...running, elapsedMs: 37000 }, "Waiting for the rest of a line.");
    expect(screen).toContain("Command > check\nRunning for 37s. Activity unknown.");
    await show({ ...running, elapsedMs: 40000, idleMs: 0 }, "Running for 40s. Active.");
    await show(
      { ...running, elapsedMs: 70000, idleMs: 30000 },
      "Running for 1m 10s. No activity seen for less than a minute.",
    );
    await show(
      { ...running, elapsedMs: 195000, idleMs: 155000 },
      "Running for 3m 15s. No activity seen for 2 minutes.",
    );
    await show(
      { view: visible, end: { reason: "idle", durationMs: 330000, exitCode: null } },
      "Stopped for inactivity after 330000 ms.",
    );
    const end = { reason: "time_limit", durationMs: 2000, exitCode: null } as const;
    const withheld = await show({ view: { variant: "withheld" }, end }, "may contain a protected value");
    expect(withheld).toContain("Reached the time limit after 2000 ms.");
    expect(withheld).not.toMatch(/check|old text/);
    await show({ view: { variant: "unavailable" }, end: null }, "could not be checked");
    await show("failed", "Could not read the command.");
    await show("unsupported", "Command details are unavailable on this server.");
  });

  // Why: user config and environment must never run commands, enable paste or reveal other sessions.
  it("hostile config is ignored and the only client and pane are read-only", async () => {
    const { root, view, start, watch } = fixture(testRoot);
    const marker = join(root, "loaded");
    const home = makeRoot();
    fixtureCleanups.push(() => rmSync(home, { recursive: true, force: true }));
    mkdirSync(join(home, "tmux"));
    for (const name of [".tmux.conf", "tmux/tmux.conf"])
      writeFileSync(
        join(home, name),
        `run-shell "touch ${marker}"\nset -g status on\nset -g prefix C-a\nbind-key -n x new-window\n`,
      );
    const original = process.env;
    process.env = {
      ...original,
      HOME: home,
      XDG_CONFIG_HOME: home,
      TMUX: join(home, "foreign"),
      VIEW_CANARY: "never-pass",
      SHELL: "/bin/false",
    };
    fixtureCleanups.push(() => {
      process.env = original;
    });
    const handle = await start();
    const path = socket(root);
    const watching = await watch();
    const viewer = value(await view.open(handle, "grant", watching.terminal));
    expect(existsSync(marker)).toBe(false);
    if ((lstatSync(join(path, "..")).mode & 0o7777) !== 0o700) expect.unreachable();
    if ((lstatSync(path).mode & 0o7777) !== 0o600) expect.unreachable();
    const server = state(path);
    expect(server.clients.size).toBe(1);
    expect(paneAlive(server)).toBe(true);
    expect(setting(server, "prefix")).toBe("C-b");
    expect(setting(server, "prefix2")).toBe("None");
    expect(server.settings.filter(([command]) => command === "unbind-key" || command === "bind-key")).toEqual([
      ["unbind-key", "-a"],
      ["unbind-key", "-an"],
      ["bind-key", "-T", "prefix", "d", "detach-client"],
    ]);
    expect(setting(server, "remain-on-exit")).toBe("off");
    await view.close(viewer);
    await view.stop(handle);
    expect(readdirSync(root)).toStrictEqual([]);
  });

  // Why: even a valid grant cannot allow a replaced socket to redirect the viewer or cleanup to a sibling.
  it("substitution during admission refuses the open and leaves the other server alone", async () => {
    let swap = () => {};
    const { root, view, start, watch } = fixture(testRoot, async () => {
      swap();
      return true;
    });
    const other = extraFixture();
    const handle = await start();
    const sibling = await other.start();
    value(other.view.append(sibling, { phase: "only-sibling" }));
    const path = socket(root);
    const foreign = socket(other.root);
    swap = () => {
      renameSync(path, `${path}.old`);
      symlinkSync(foreign, path);
    };
    const watching = await watch();
    const result = await view.open(handle, "grant", watching.terminal);
    if ((result.ok ? "opened" : result.error.kind) !== "unsafe") expect.unreachable();
    await view.stop(handle);
    expect(clientIds(foreign)).toHaveLength(0);
    expect(await watching.screen()).not.toMatch(/only-sibling/);
  });

  // Why: a server that loses its private permissions must stop serving even existing grants.
  it("a change to socket permissions ends access", async () => {
    const { root, view, start, watch } = fixture(testRoot);
    const handle = await start();
    const viewer = value(await view.open(handle, "grant", (await watch()).terminal));
    const path = socket(root);
    chmodSync(path, 0o666);
    await tick(500);
    expect(await viewer.ended).toBe("revoked");
    if ((lstatSync(path).mode & 0o077) !== 0) expect.unreachable();
    if ((await view.open(handle, "grant", (await watch()).terminal)).ok !== false) expect.unreachable();
  });

  // Why: renderer loss must close viewers, fail further appends and require a clean start.
  it("losing the pane makes the view unavailable even when loss is reported late", async () => {
    const reportLoss = Promise.withResolvers<void>();
    releaseClose = reportLoss.resolve;
    const { root, view, start, watch } = fixture(testRoot);
    let holdLoss = false;
    const clientClosed = Promise.withResolvers<void>();
    const serverEmit = Server.prototype.emit;
    spyOn(Server.prototype, "emit").mockImplementation(function (this: Server, event: string, ...args: unknown[]) {
      if (event === "connection" && args[0] instanceof Socket) {
        const feed = args[0];
        const emit = feed.emit;
        spyOn(feed, "emit").mockImplementation((event: string, ...args: unknown[]) => {
          if (holdLoss && event === "close") {
            void reportLoss.promise.then(() => emit.call(feed, event, ...args));
            return true;
          }
          return emit.call(feed, event, ...args);
        });
      }
      return serverEmit.call(this, event, ...args);
    });
    const handle = await start();
    const viewer = value(await view.open(handle, "grant", (await watch()).terminal));
    const second = value(await view.open(handle, "grant", (await watch()).terminal));
    holdLoss = true;
    const server = state(socket(root));
    const child = [...server.clients.keys()][0];
    if (!child) expect.unreachable();
    child.once("close", clientClosed.resolve);
    const emit = server.child.emit;
    spyOn(server.child, "emit").mockImplementation((event: string, ...args: unknown[]) => {
      if (event === "close") {
        void reportLoss.promise.then(() => emit.call(server.child, event, ...args));
        return true;
      }
      return emit.call(server.child, event, ...args);
    });
    endPane(server);
    await clientClosed.promise;
    await turns();
    await pending(viewer.ended);
    await pending(second.ended);
    reportLoss.resolve();
    expect(await viewer.ended).toBe("lost");
    expect(await second.ended).toBe("lost");
    const result = view.append(handle, { phase: "late" });
    if ((result.ok ? "appended" : result.error.kind) !== "unavailable") expect.unreachable();
  }, 5000);

  // Why: Ctrl-B d lets one person leave a read-only terminal without affecting other viewers or enabling other keys.
  it("Ctrl-B d detaches only the viewer that typed it while plain keys and paste stay inert", async () => {
    const { root, view, start, watch } = fixture(testRoot);
    const handle = await start();
    const path = socket(root);
    const one = await watch();
    const two = await watch();
    const first = value(await view.open(handle, "grant", one.terminal));
    const second = value(await view.open(handle, "grant", two.terminal));
    value(view.append(handle, { phase: "before-detach" }));
    expect(await shown(one, (screen) => screen.includes("before-detach"))).toMatch(/Detach: Ctrl-B d/);
    await shown(two, (screen) => screen.includes("before-detach"));
    for (const keys of ["d", "\x02x", "\x02D", "\x02\x02", "\x1b[200~\x02d\x1b[201~"]) await one.type(keys);
    value(view.append(handle, { phase: "still-attached" }));
    await shown(one, (screen) => screen.includes("still-attached"));
    await pending(first.ended);
    // A failed session query during detach must not freeze the other viewer.
    let probeFailed = false;
    failCommand("list-panes", () => (probeFailed = true));
    await one.type("\x02d");
    await turns();
    await tick(2000);
    expect(await first.ended).toBe("detached");
    if (!probeFailed) expect.unreachable();
    await shown(one, (screen) => !screen.includes("before-detach"));
    if ((lstatSync(path).mode & 0o7777) !== 0o600) expect.unreachable();
    value(view.append(handle, { phase: "after-detach" }));
    await shown(two, (screen) => screen.includes("after-detach"));
    await pending(second.ended);
    expect(await one.screen()).not.toMatch(/after-detach/);
    const reopened = value(await view.open(handle, "grant", one.terminal));
    await shown(one, (screen) => screen.includes("after-detach"));
    await view.close(reopened);
    await view.close(second);
  });

  // Why: the outer tmux consumes the first prefix. Following the hint must leave that client attached.
  it("nested and standalone viewers see their own detach hints", async () => {
    const { view, start, watch } = fixture(testRoot);
    const handle = await start();
    const standalone = await watch();
    const direct = value(await view.open(handle, "grant", standalone.terminal));
    const outer = await watch();
    const pane = await watch();
    outer.display.nested = pane.display;
    outer.display.outerAttached = true;
    const viewer = value(await view.open(handle, "grant", { fd: pane.terminal.fd, term: "tmux-256color" }));
    await shown(outer, (screen) => screen.includes("Detach: Ctrl-B Ctrl-B d"));
    await shown(standalone, (screen) => screen.includes("Detach: Ctrl-B d"));
    await outer.type("\x02\x02d");
    expect(await viewer.ended).toBe("detached");
    expect(outer.display.outerAttached).toBe(true);
    await standalone.type("\x02d");
    expect(await direct.ended).toBe("detached");
  });

  // Why: a missing socket revokes access, but restoring the original socket permits a fresh grant.
  it("detaching with a renamed socket preserves the renderer", async () => {
    const { root, view, start, watch } = fixture(testRoot);
    const handle = await start();
    const one = await watch();
    const first = value(await view.open(handle, "grant", one.terminal));
    const path = socket(root);
    renameSync(path, `${path}.old`);
    await one.type("\x02d");
    await turns();
    await tick(2000);
    expect(await first.ended).toBe("revoked");
    renameSync(`${path}.old`, path);
    value(view.append(handle, { phase: "available-again" }));
    value(await view.open(handle, "grant", one.terminal));
    await shown(one, (screen) => screen.includes("available-again"));
  });

  // Why: a client exit cannot erase a denial from an outstanding renewal.
  it("detaching during renewal waits for the grant decision", async () => {
    const checking = Promise.withResolvers<void>();
    const decision = Promise.withResolvers<boolean>();
    let renew = false;
    const { view, start, watch } = fixture(testRoot, async () => {
      if (!renew) return true;
      checking.resolve();
      return decision.promise;
    });
    const one = await watch();
    const viewer = value(await view.open(await start(), "grant", one.terminal));
    renew = true;
    await tick(500);
    await checking.promise;
    await one.type("\x02d");
    await pending(viewer.ended);
    decision.resolve(false);
    expect(await viewer.ended).toBe("revoked");
  });

  // Why: a failed socket inspection must still settle the viewer so stop can finish.
  it("an inspection error on detach revokes the viewer and permits shutdown", async () => {
    const { root, view, start, watch } = fixture(testRoot);
    const handle = await start();
    const one = await watch();
    const viewer = value(await view.open(handle, "grant", one.terminal));
    const path = socket(root);
    const stat = fs.lstatSync;
    spyOn(fs, "lstatSync").mockImplementation(((file: fs.PathLike, options?: fs.StatOptions) => {
      if (file === path) throw new Error("inspection failed");
      return stat(file, options);
    }) as typeof fs.lstatSync);
    await one.type("\x02d");
    expect(await viewer.ended).toBe("revoked");
    await view.stop(handle);
  });

  // Why: detaching after a socket swap must revoke the tampered view without touching the sibling server.
  it("detaching with Ctrl-B d after socket replacement revokes the view and leaves the other server alone", async () => {
    let swapped = false;
    const { root, view, start, watch } = fixture(testRoot, async () => {
      if (swapped) await delay(900, undefined, { ref: false });
      return true;
    });
    const other = extraFixture();
    const handle = await start();
    const sibling = await other.start();
    value(view.append(handle, { phase: "own-row" }));
    value(other.view.append(sibling, { phase: "only-sibling" }));
    const one = await watch();
    const two = await watch();
    const foreignWatch = await other.watch();
    const first = value(await view.open(handle, "grant", one.terminal));
    const second = value(await view.open(handle, "grant", two.terminal));
    const foreignViewer = value(await other.view.open(sibling, "grant", foreignWatch.terminal));
    await shown(one, (screen) => screen.includes("own-row"));
    await shown(foreignWatch, (screen) => screen.includes("only-sibling"));
    const path = socket(root);
    const foreign = socket(other.root);
    swapped = true;
    renameSync(path, `${path}.old`);
    symlinkSync(foreign, path);
    await one.type("\x02d");
    expect(await first.ended).toBe("revoked");
    expect(await second.ended).toBe("revoked");
    swapped = false;
    const retry = await view.open(handle, "grant", one.terminal);
    if ((retry.ok ? "opened" : retry.error.kind) !== "unsafe") expect.unreachable();
    expect(clientIds(foreign)).toHaveLength(1);
    await pending(foreignViewer.ended);
    expect(await one.screen()).not.toMatch(/only-sibling/);
  });

  // Why: the owner can disconnect independently of a run or a grant. A fresh open must still work.
  it("detaching a client keeps the renderer available", async () => {
    const { root, view, start, watch } = fixture(testRoot);
    const handle = await start();
    const watching = await watch();
    const first = value(await view.open(handle, "grant", watching.terminal));
    for (const detach of state(socket(root)).clients.values()) detach();
    expect(await first.ended).toBe("detached");
    const second = value(await view.open(handle, "grant", watching.terminal));
    await view.close(second);
  });

  // Why: checking a grant may yield long enough for the caller to close its terminal.
  it("a terminal lost during authorization cannot receive a viewer", async () => {
    const watching = await terminal();
    const { view, start } = fixture(testRoot, async () => {
      await watching.dispose();
      return true;
    });
    const result = await view.open(await start(), "grant", watching.terminal);
    if ((result.ok ? "opened" : result.error.kind) !== "invalid_terminal") expect.unreachable();
  });

  // Why: tmux can mark the socket attached again as another client disconnects.
  it("detaching one viewer keeps the other live and permits a fresh open", async () => {
    let onCheck = () => {};
    const { root, view, start, watch } = fixture(testRoot, async () => {
      onCheck();
      return true;
    });
    const handle = await start();
    const path = socket(root);
    const watching = await watch();
    const first = value(await view.open(handle, "grant", watching.terminal));
    const [detach] = state(path).clients.values();
    if (!detach) expect.unreachable();
    const second = value(await view.open(handle, "grant", (await watch()).terminal));
    detach();
    // Drive the mode change before Node handles the client's exit, even on tmux versions that omit it.
    chmodSync(path, 0o700);
    expect(await first.ended).toBe("detached");
    if ((lstatSync(path).mode & 0o7777) !== 0o600) expect.unreachable();
    value(view.append(handle, { phase: "still-live" }));
    const again = value(await view.open(handle, "grant", watching.terminal));
    const closing = view.close(again);
    chmodSync(path, 0o700);
    await closing;
    if ((lstatSync(path).mode & 0o7777) !== 0o600) expect.unreachable();
    // A mode change during renewal must allow the following renewal to run.
    const renewed = Promise.withResolvers<void>();
    onCheck = () => {
      chmodSync(path, 0o700);
      onCheck = renewed.resolve;
    };
    await tick(1000);
    expect(await Promise.race([renewed.promise, second.ended])).toBe(undefined);
    if ((lstatSync(path).mode & 0o7777) !== 0o600) expect.unreachable();
    await view.close(second);
    expect(await second.ended).toBe("closed");
  }, 5000);

  // Why: a failed client query after attach must release only the new client.
  it("a failed open after attach leaves the first viewer alone", async () => {
    const { root, view, start, watch } = fixture(testRoot);
    const handle = await start();
    const path = socket(root);
    const first = value(await view.open(handle, "grant", (await watch()).terminal));
    const original = clientIds(path);
    let failed = false;
    failCommand("list-clients", () => {
      if (clientIds(path).length !== 2) return false;
      failed = true;
      chmodSync(path, 0o700);
      return true;
    });
    const result = await view.open(handle, "grant", (await watch()).terminal);
    if (!failed) expect.unreachable();
    if (result.ok !== false) expect.unreachable();
    if ((lstatSync(path).mode & 0o7777) !== 0o600) expect.unreachable();
    expect(clientIds(path)).toEqual(original);
    await view.close(first);
    expect(await first.ended).toBe("closed");
  });

  // Why: on a busy machine the client can pause before it attaches. How often it was looked for says nothing about it.
  it(
    "a viewer whose client attaches late still opens",
    async () => {
      const { root, view, start, watch } = fixture(testRoot);
      const handle = await start();
      const watching = await watch();
      const path = socket(root);
      holdClient(({ client, count, release }) => {
        if (count === 25) {
          release();
          expect(clientIds(path)).toContain(client.pid);
        }
        void turns().then(() => jest.advanceTimersByTime(10));
      });
      await view.close(value(await view.open(handle, "grant", watching.terminal)));
    },
    limit,
  );

  // Why: a shorter limit refuses a slow machine again, and a longer one keeps the caller waiting.
  it(
    "a client has exactly two seconds to attach",
    async () => {
      const { view, start, watch } = fixture(testRoot);
      const handle = await start();
      const watching = await watch();
      let looks = 0;
      holdClient(({ count }) => {
        looks = count;
        void turns().then(() => jest.advanceTimersByTime(count === 1 ? 1999 : 1));
      });
      expect(outcome(await view.open(handle, "grant", watching.terminal))).toMatch(/did not attach in time/);
      expect(looks).toBe(2);
    },
    limit,
  );

  // Why: the wait must end even if tmux hangs, and the reason must tell a slow machine from a client that can't run.
  for (const [what, expected, act] of [
    ["is not there in time", /did not attach in time/, ({ tick }) => tick(2000)],
    ["ends", /ended before it attached/, ({ client }) => client.kill("SIGKILL")],
    ["is stopped", /unknown_view/, ({ stop }) => stop()],
    [
      "loses its grant",
      /denied/,
      ({ withdraw, tick }) => {
        withdraw();
        tick(500);
      },
    ],
  ] satisfies [
    string,
    RegExp,
    (act: { client: Child; tick: (ms: number) => void; stop: () => unknown; withdraw: () => void }) => unknown,
  ][])
    it(
      `a viewer whose client ${what} during a look that hangs is refused with that reason`,
      async () => {
        let granted = true;
        const { view, start, watch } = fixture(testRoot, async () => granted);
        const handle = await start();
        const watching = await watch();
        const advance = (ms: number) => jest.advanceTimersByTime(ms);
        const looks: Look[] = [];
        const killed = Promise.withResolvers<unknown>();
        holdClient((look) => {
          looks.push(look);
          look.process.once("exit", (_, signal) => killed.resolve(signal));
          act({ client: look.client, tick: advance, stop: () => view.stop(handle), withdraw: () => (granted = false) });
        }, true);
        expect(outcome(await view.open(handle, "grant", watching.terminal))).toMatch(expected);
        expect(await killed.promise).toBe("SIGKILL");
        // A timer that is left would keep the host's process alive and signal a client that is long gone.
        const [look] = looks;
        if (!look) expect.unreachable();
        const kill = spyOn(look.client, "kill");
        advance(2000);
        expect(kill.mock.calls.length).toBe(0);
      },
      limit,
    );

  // Why: a client that attaches right after its grant was withdrawn must never be shown the run.
  it(
    "a grant that is withdrawn just before the client attaches is refused",
    async () => {
      let granted = true;
      const { root, view, start, watch } = fixture(testRoot, async () => granted);
      const handle = await start();
      const watching = await watch();
      const path = socket(root);
      holdClient(({ client, count, release }) => {
        if (count > 1) return;
        granted = false;
        release();
        expect(clientIds(path)).toContain(client.pid);
        void turns().then(() => jest.advanceTimersByTime(10));
      });
      expect(outcome(await view.open(handle, "grant", watching.terminal))).toMatch(/denied/);
      expect(clientIds(path)).toEqual([]);
    },
    limit,
  );

  // Why: unlinking the directory cannot prove that a blocked renderer and its server exited.
  it("stop waits for both processes even with a suspended renderer", async () => {
    const { root, start, view } = fixture(testRoot);
    const handle = await start();
    const alive = suspendRenderer(root);
    const stopped = view.stop(handle);
    await pending(stopped);
    expect(alive()).toHaveLength(2);
    await tick(250);
    await stopped;
    expect(alive()).toStrictEqual([]);
    expect(readdirSync(root)).toStrictEqual([]);
  });

  // Why: the renderer can stall before the host accepts its feed.
  it("failed startup reaps both processes before returning", async () => {
    const { root, view } = fixture(testRoot);
    const other = extraFixture();
    await other.start();
    const foreign = socket(other.root);
    const sibling = state(foreign).pane;
    let alive: (() => number[]) | undefined;
    const emit = Server.prototype.emit;
    spyOn(Server.prototype, "emit").mockImplementation(function (this: Server, event: string, ...args: unknown[]) {
      if (event === "connection" && args[0] instanceof Socket && String(this.address()).endsWith("/feed")) {
        alive = suspendRenderer(root);
        const path = socket(root);
        renameSync(path, `${path}.old`);
        symlinkSync(foreign, path);
        args[0].destroy();
        return emit.call(this, "error", new Error("feed failed"));
      }
      return emit.call(this, event, ...args);
    });
    const starting = view.start("run");
    await turns();
    await tick(250);
    expect(outcome(await starting)).toMatch(/: the renderer did not get ready"/);
    if (!alive) expect.unreachable();
    expect(state(foreign).pane).toBe(sibling);
    expect(alive()).toStrictEqual([]);
    expect(readdirSync(root)).toStrictEqual([]);
  });

  // Why: the session command can fail after tmux has already forked its pane.
  it("a failed session command leaves no process behind", async () => {
    const { root, view } = fixture(testRoot);
    let alive: (() => number[]) | undefined;
    failCommand("new-session", () => {
      alive = suspendRenderer(root);
      return true;
    });
    const starting = view.start("run");
    await turns();
    await tick(250);
    expect(outcome(await starting)).toMatch(/: tmux did not open the session"/);
    if (!alive) expect.unreachable();
    expect(alive()).toStrictEqual([]);
  });

  // Why: tmux binds its socket and only then listens on it. On a busy machine a client can come in between.
  it(
    "a session is opened only once the server accepts a connection",
    async () => {
      const { root, start } = fixture(testRoot);
      const events: string[] = [];
      let listen: (() => void) | undefined;
      beforeListen = (startListening) => {
        // A stale Unix socket gives ECONNREFUSED until the server starts listening.
        const path = socket(root);
        const stale = createServer();
        stale.listen(`${path}.early`);
        renameSync(`${path}.early`, path);
        chmodSync(path, 0o600);
        stale.close();
        listen = () => {
          rmSync(path);
          startListening();
        };
      };
      onSession = () => {
        events.push("session");
      };
      watchConnections((outcome) => {
        events.push(outcome);
        if (outcome === "refused") listen?.();
      });
      const starting = start();
      await turns();
      expect(events).toEqual(["refused"]);
      await tick(10);
      await starting;
      if (events[0] !== "refused") expect.unreachable();
      expect(events.slice(0, 3)).toStrictEqual(["refused", "accepted", "session"]);
    },
    limit,
  );
});
