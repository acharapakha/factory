import { afterEach, expect, jest, mock, onTestFinished, spyOn, test } from "bun:test";
import { ChildProcess, execFileSync, spawn } from "node:child_process";
import { subscribe, unsubscribe } from "node:diagnostics_channel";
import { once } from "node:events";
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
import { Server, Socket } from "node:net";
import { join } from "node:path";
import { setTimeout as delay, setImmediate as immediate } from "node:timers/promises";
import { tmuxAttachView } from "@acharapakha/factory-connectors/attach-tmux";
import type { AttachViewResult } from "@acharapakha/factory-ports/attach-view";
import { attachViewConformance } from "@acharapakha/factory-ports/attach-view/conformance";
import { terminal } from "./terminal.ts";

function makeRoot() {
  return realpathSync(mkdtempSync("/tmp/view-test-"));
}

attachViewConformance("connector-attach-tmux", async (authority) => {
  const root = makeRoot();
  return {
    view: tmuxAttachView({ root, authority }),
    terminal,
    dispose: async () => rmSync(root, { recursive: true, force: true }),
  };
});

function value<T>(result: AttachViewResult<T>): T {
  if (!result.ok) expect.unreachable(JSON.stringify(result.error));
  return result.value;
}

function fixture(check = async () => true) {
  const root = makeRoot();
  const view = tmuxAttachView({ root, authority: { check } });
  const cleanups: (() => Promise<void>)[] = [];
  onTestFinished(async () => {
    try {
      for (const cleanup of cleanups) await cleanup();
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
  return {
    root,
    view,
    start: async () => {
      const handle = value(await view.start("run"));
      cleanups.push(() => view.stop(handle));
      return handle;
    },
    watch: async () => {
      const watching = await terminal();
      cleanups.push(watching.dispose);
      return watching;
    },
  };
}

function socket(root: string) {
  const dirs = readdirSync(root).filter((name) => lstatSync(join(root, name)).isDirectory());
  expect(dirs.length, "one private directory per view").toBe(1);
  return join(root, dirs[0] ?? "", "tmux");
}

// Only ever inspect the server created inside this test's private directory.
function inspect(path: string, ...args: string[]) {
  return execFileSync("tmux", ["-f", "/dev/null", "-S", path, ...args], {
    env: { PATH: process.env.PATH, HOME: "/dev/null" },
    encoding: "utf8",
    timeout: 2000,
  }).trim();
}

// Why: user config and environment must never run commands, enable paste or reveal other sessions.
test("hostile config is ignored and the only client and pane are read-only", async () => {
  const { root, view, start, watch } = fixture();
  const marker = join(root, "loaded");
  const home = makeRoot();
  onTestFinished(() => rmSync(home, { recursive: true, force: true }));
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
  onTestFinished(() => {
    process.env = original;
  });
  const handle = await start();
  const path = socket(root);
  const watching = await watch();
  const viewer = value(await view.open(handle, "grant", watching.terminal));
  expect(existsSync(marker)).toBe(false);
  if ((lstatSync(join(path, "..")).mode & 0o7777) !== 0o700) expect.unreachable();
  if ((lstatSync(path).mode & 0o7777) !== 0o600) expect.unreachable();
  expect(inspect(path, "list-clients", "-F", "#{client_flags}")).toMatch(/read-only/);
  expect(inspect(path, "list-panes", "-a", "-F", "#{pane_current_command}")).toBe("node");
  expect(inspect(path, "show-environment", "-g")).not.toMatch(/VIEW_CANARY/);
  expect(inspect(path, "show-options", "-gv", "prefix")).toBe("C-b");
  expect(inspect(path, "show-options", "-gv", "prefix2")).toBe("None");
  const keys = inspect(path, "list-keys")
    .split("\n")
    .filter((line) => /-T (root|prefix)\s/.test(line));
  if (keys.length !== 1) expect.unreachable();
  expect(keys[0] ?? "").toMatch(/^bind-key\s+-T prefix\s+d\s+detach-client$/);
  expect(inspect(path, "show-options", "-gwv", "remain-on-exit")).toBe("off");
  await view.close(viewer);
  await view.stop(handle);
  expect(readdirSync(root)).toStrictEqual([]);
});

// Why: even a valid grant cannot allow a replaced socket to redirect the viewer or cleanup to a sibling.
test("substitution during admission refuses the open and leaves the other server alone", async () => {
  let swap = () => {};
  const { root, view, start, watch } = fixture(async () => {
    swap();
    return true;
  });
  const other = fixture();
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
  expect(inspect(foreign, "list-sessions", "-F", "#{session_attached}")).toBe("0");
  expect(await watching.screen()).not.toMatch(/only-sibling/);
});

// Why: a server that loses its private permissions must stop serving even existing grants.
test("a change to socket permissions ends access", async () => {
  const { root, view, start, watch } = fixture();
  const handle = await start();
  const viewer = value(await view.open(handle, "grant", (await watch()).terminal));
  const path = socket(root);
  chmodSync(path, 0o666);
  expect(await Promise.race([viewer.ended, delay(3000, "pending", { ref: false })])).toBe("revoked");
  if ((lstatSync(path).mode & 0o077) !== 0) expect.unreachable();
  if ((await view.open(handle, "grant", (await watch()).terminal)).ok !== false) expect.unreachable();
});

// Why: renderer loss must close viewers, fail further appends and require a clean start.
test("losing the pane makes the view unavailable even when loss is reported late", async () => {
  const reportLoss = Promise.withResolvers<void>();
  onTestFinished(() => reportLoss.resolve());
  const { root, view, start, watch } = fixture();
  let holdLoss = false;
  const clientClosed = Promise.withResolvers<void>();
  const childEmit = ChildProcess.prototype.emit;
  spyOn(ChildProcess.prototype, "emit").mockImplementation(function (
    this: ChildProcess,
    event: string,
    ...args: unknown[]
  ) {
    if (holdLoss && event === "close") {
      if (this.spawnargs.includes("-D")) {
        void reportLoss.promise.then(() => childEmit.call(this, event, ...args));
        return true;
      }
      if (this.spawnargs.includes("attach-session")) clientClosed.resolve();
    }
    return childEmit.call(this, event, ...args);
  });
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
  inspect(socket(root), "kill-pane");
  await clientClosed.promise;
  await delay(250);
  reportLoss.resolve();
  expect(await Promise.race([viewer.ended, delay(3000, "pending", { ref: false })])).toBe("lost");
  expect(await Promise.race([second.ended, delay(3000, "pending", { ref: false })])).toBe("lost");
  const result = view.append(handle, { phase: "late" });
  if ((result.ok ? "appended" : result.error.kind) !== "unavailable") expect.unreachable();
}, 5000);

// Why: a shared root lets another user replace a whole view directory.
test("an insecure root is unavailable before launch", async () => {
  const { root, view } = fixture();
  chmodSync(root, 0o777);
  if ((await view.health()).status !== "unavailable") expect.unreachable();
  const result = await view.start("run");
  if ((result.ok ? "started" : result.error.kind) !== "unsafe") expect.unreachable();
  expect(readdirSync(root)).toStrictEqual([]);
});

async function shown(watching: Awaited<ReturnType<typeof terminal>>, check: (screen: string) => boolean) {
  const deadline = Date.now() + 3000;
  for (;;) {
    const screen = await watching.screen();
    if (check(screen)) return screen;
    if (Date.now() > deadline) expect.unreachable(screen);
    await delay(20);
  }
}

// Why: Ctrl-B d lets one person leave a read-only terminal without affecting other viewers or enabling other keys.
test("Ctrl-B d detaches only the viewer that typed it while plain keys and paste stay inert", async () => {
  Object.assign(process, { ["env"]: { ...process.env, TMUX: "" } });
  const { root, view, start, watch } = fixture();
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
  expect(await Promise.race([first.ended, delay(100, "pending", { ref: false })])).toBe("pending");
  // A failed session query during detach must not freeze the other viewer.
  let probeFailed = false;
  failCommand("list-panes", () => (probeFailed = true));
  await one.type("\x02d");
  expect(await Promise.race([first.ended, delay(3000, "pending", { ref: false })])).toBe("detached");
  if (!probeFailed) expect.unreachable();
  await shown(one, (screen) => !screen.includes("before-detach"));
  if ((lstatSync(path).mode & 0o7777) !== 0o600) expect.unreachable();
  value(view.append(handle, { phase: "after-detach" }));
  await shown(two, (screen) => screen.includes("after-detach"));
  expect(await Promise.race([second.ended, delay(100, "pending", { ref: false })])).toBe("pending");
  expect(await one.screen()).not.toMatch(/after-detach/);
  const reopened = value(await view.open(handle, "grant", one.terminal));
  await shown(one, (screen) => screen.includes("after-detach"));
  await view.close(reopened);
  await view.close(second);
});

// Why: the outer tmux consumes the first prefix. Following the hint must leave that client attached.
test("nested and standalone viewers see their own detach hints", async () => {
  Object.assign(process, { ["env"]: { ...process.env, TMUX: "" } });
  const { root, view, start, watch } = fixture();
  const handle = await start();
  const standalone = await watch();
  const direct = value(await view.open(handle, "grant", standalone.terminal));
  const watching = await watch();
  const { fd } = watching.terminal;
  const outer = join(root, "outer");
  const tty = inspect(outer, "new-session", "-d", "-P", "-F", "#{pane_tty}", "/bin/sleep", "30");
  const client = spawn("tmux", ["-N", "-S", outer, "attach-session"], {
    env: { PATH: process.env.PATH, HOME: "/dev/null", TERM: watching.terminal.term },
    stdio: [fd, fd, "ignore"],
  });
  const closed = once(client, "close");
  let pane: number | undefined;
  try {
    pane = openSync(tty, "r+");
    const viewer = value(await view.open(handle, "grant", { fd: pane, term: "tmux-256color" }));
    await shown(watching, (screen) => screen.includes("Detach: Ctrl-B Ctrl-B d"));
    await shown(standalone, (screen) => screen.includes("Detach: Ctrl-B d"));
    await watching.type("\x02\x02d");
    expect(await Promise.race([viewer.ended, delay(3000, "pending", { ref: false })])).toBe("detached");
    expect(inspect(outer, "list-sessions", "-F", "#{session_attached}")).toBe("1");
    await standalone.type("\x02d");
    expect(await Promise.race([direct.ended, delay(3000, "pending", { ref: false })])).toBe("detached");
  } finally {
    if (pane !== undefined) closeSync(pane);
    inspect(outer, "kill-server");
    await closed;
  }
});

// Why: a missing socket revokes access, but restoring the original socket permits a fresh grant.
test("detaching with a renamed socket preserves the renderer", async () => {
  const { root, view, start, watch } = fixture();
  const handle = await start();
  const one = await watch();
  const first = value(await view.open(handle, "grant", one.terminal));
  const path = socket(root);
  renameSync(path, `${path}.old`);
  await one.type("\x02d");
  expect(await first.ended).toBe("revoked");
  renameSync(`${path}.old`, path);
  value(view.append(handle, { phase: "available-again" }));
  value(await view.open(handle, "grant", one.terminal));
  await shown(one, (screen) => screen.includes("available-again"));
});

// Why: a client exit cannot erase a denial from an outstanding renewal.
test("detaching during renewal waits for the grant decision", async () => {
  const checking = Promise.withResolvers<void>();
  const decision = Promise.withResolvers<boolean>();
  let renew = false;
  const { view, start, watch } = fixture(async () => {
    if (!renew) return true;
    checking.resolve();
    return decision.promise;
  });
  const one = await watch();
  const viewer = value(await view.open(await start(), "grant", one.terminal));
  renew = true;
  await checking.promise;
  await one.type("\x02d");
  expect(await Promise.race([viewer.ended, delay(150, "pending")])).toBe("pending");
  decision.resolve(false);
  expect(await viewer.ended).toBe("revoked");
});

// Why: a failed socket inspection must still settle the viewer so stop can finish.
test("an inspection error on detach revokes the viewer and permits shutdown", async () => {
  const { root, view, start, watch } = fixture();
  const handle = await start();
  const one = await watch();
  const viewer = value(await view.open(handle, "grant", one.terminal));
  const path = socket(root);
  const stat = fs.lstatSync;
  spyOn(fs, "lstatSync").mockImplementation((file: fs.PathLike, options?: fs.StatOptions) => {
    if (file === path) throw new Error("inspection failed");
    return stat(file, options);
  });
  await one.type("\x02d");
  expect(await Promise.race([viewer.ended, delay(3000, "pending", { ref: false })])).toBe("revoked");
  await view.stop(handle);
});

// Why: detaching after a socket swap must revoke the tampered view without touching the sibling server.
test("detaching with Ctrl-B d after socket replacement revokes the view and leaves the other server alone", async () => {
  let swapped = false;
  const { root, view, start, watch } = fixture(async () => {
    if (swapped) await delay(900, undefined, { ref: false });
    return true;
  });
  const other = fixture();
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
  expect(await Promise.race([first.ended, delay(800, "pending", { ref: false })])).toBe("revoked");
  expect(await Promise.race([second.ended, delay(800, "pending", { ref: false })])).toBe("revoked");
  swapped = false;
  const retry = await view.open(handle, "grant", one.terminal);
  if ((retry.ok ? "opened" : retry.error.kind) !== "unsafe") expect.unreachable();
  expect(inspect(foreign, "list-sessions", "-F", "#{session_attached}")).toBe("1");
  expect(await Promise.race([foreignViewer.ended, delay(100, "pending", { ref: false })])).toBe("pending");
  expect(await one.screen()).not.toMatch(/only-sibling/);
});

// Why: the owner can disconnect independently of a run or a grant. A fresh open must still work.
test("detaching a client keeps the renderer available", async () => {
  const { root, view, start, watch } = fixture();
  const handle = await start();
  const watching = await watch();
  const first = value(await view.open(handle, "grant", watching.terminal));
  inspect(socket(root), "detach-client", "-s", "view");
  expect(await Promise.race([first.ended, delay(3000, "pending", { ref: false })])).toBe("detached");
  const second = value(await view.open(handle, "grant", watching.terminal));
  await view.close(second);
});

// Why: checking a grant may yield long enough for the caller to close its terminal.
test("a terminal lost during authorization cannot receive a viewer", async () => {
  const watching = await terminal();
  const { view, start } = fixture(async () => {
    await watching.dispose();
    return true;
  });
  const result = await view.open(await start(), "grant", watching.terminal);
  if ((result.ok ? "opened" : result.error.kind) !== "invalid_terminal") expect.unreachable();
});

// Why: tmux can mark the socket attached again as another client disconnects.
test("detaching one viewer keeps the other live and permits a fresh open", async () => {
  let onCheck = () => {};
  const { root, view, start, watch } = fixture(async () => {
    onCheck();
    return true;
  });
  const handle = await start();
  const path = socket(root);
  const watching = await watch();
  const first = value(await view.open(handle, "grant", watching.terminal));
  const tty = inspect(path, "list-clients", "-F", "#{client_tty}");
  const second = value(await view.open(handle, "grant", (await watch()).terminal));
  inspect(path, "detach-client", "-t", tty);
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
  expect(await Promise.race([renewed.promise, second.ended])).toBe(undefined);
  if ((lstatSync(path).mode & 0o7777) !== 0o600) expect.unreachable();
  await view.close(second);
  expect(await second.ended).toBe("closed");
}, 5000);

// Report a command failure only after real tmux has performed the action under test.
function failCommand(command: string, when: () => boolean) {
  const emit = ChildProcess.prototype.emit;
  spyOn(ChildProcess.prototype, "emit").mockImplementation(function (
    this: ChildProcess,
    event: string,
    ...args: unknown[]
  ) {
    if (event === "close" && this.spawnargs.includes(command) && when()) return emit.call(this, event, 1, null);
    return emit.call(this, event, ...args);
  });
}

// Why: a failed client query after attach must release only the new client.
test("a failed open after attach leaves the first viewer alone", async () => {
  const { root, view, start, watch } = fixture();
  const handle = await start();
  const path = socket(root);
  const first = value(await view.open(handle, "grant", (await watch()).terminal));
  const original = inspect(path, "list-clients", "-F", "#{client_pid}");
  let failed = false;
  failCommand("list-clients", () => {
    if (inspect(path, "list-clients", "-F", "#{client_pid}").split("\n").length !== 2) return false;
    failed = true;
    chmodSync(path, 0o700);
    return true;
  });
  const result = await view.open(handle, "grant", (await watch()).terminal);
  if (!failed) expect.unreachable();
  if (result.ok !== false) expect.unreachable();
  if ((lstatSync(path).mode & 0o7777) !== 0o600) expect.unreachable();
  expect(inspect(path, "list-clients", "-F", "#{client_pid}")).toBe(original);
  await view.close(first);
  expect(await first.ended).toBe("closed");
});

interface Look {
  client: ChildProcess;
  process: ChildProcess;
  count: number;
  release: () => void;
}
/**
 * Puts a gate before the next viewer client, so it can't attach by itself, and calls `looked` after each look for it.
 * The clock stands still: only `looked` decides what comes first, however slow the machine is. With `hang` a look never
 * ends by itself and ignores SIGTERM, and `looked` is called once it runs.
 */
function holdClient(looked: (look: Look) => unknown, hang = false) {
  const dir = makeRoot();
  onTestFinished(() => rmSync(dir, { recursive: true, force: true }));
  const gate = join(dir, "gate");
  const never = join(dir, "never");
  execFileSync("mkfifo", [gate, never]);
  jest.useFakeTimers();
  const release = () => writeFileSync(gate, "\n");
  let client: ChildProcess | undefined;
  let count = 0;
  const spawned = (message: unknown) => {
    const child = typeof message === "object" && message && "process" in message && message.process;
    if (!(child instanceof ChildProcess)) expect.unreachable();
    const spawn: unknown = Reflect.get(child, "spawn");
    if (!(typeof spawn === "function")) expect.unreachable();
    // The connector goes on first, so that it waits again when `looked` moves the clock.
    const look = () => setImmediate(() => client && looked({ client, process: child, count: ++count, release }));
    Reflect.set(child, "spawn", (options: { file: string; args: string[] }) => {
      const through = (script: string, file: string) =>
        spawn.call(child, { ...options, file: "/bin/sh", args: ["sh", "-c", script, file, ...options.args] });
      if (options.args.includes("attach-session")) {
        client = child;
        return through('read _ < "$0"; exec "$@"', gate);
      }
      if (!client || !options.args.includes("list-clients")) return spawn.call(child, options);
      if (!hang) child.once("close", look);
      else look();
      return hang ? through('trap "" TERM; read _ < "$0"', never) : spawn.call(child, options);
    });
  };
  subscribe("child_process", spawned);
  onTestFinished(() => unsubscribe("child_process", spawned));
}
const outcome = (result: AttachViewResult<unknown>) => (result.ok ? "opened" : JSON.stringify(result.error));
const limit = { timeout: 10_000 };

// Why: on a busy machine the client can pause before it attaches. How often it was looked for says nothing about it.
test(
  "a viewer whose client attaches late still opens",
  async () => {
    const { root, view, start, watch } = fixture();
    const handle = await start();
    const watching = await watch();
    const path = socket(root);
    holdClient(async ({ client, count, release }) => {
      if (count === 25) {
        release();
        while (!inspect(path, "list-clients", "-F", "#{client_pid}").split("\n").includes(String(client.pid)))
          await immediate();
      }
      jest.advanceTimersByTime(10);
    });
    await view.close(value(await view.open(handle, "grant", watching.terminal)));
  },
  limit,
);

// Why: a shorter limit refuses a slow machine again, and a longer one keeps the caller waiting.
test(
  "a client has exactly two seconds to attach",
  async () => {
    const { view, start, watch } = fixture();
    const handle = await start();
    const watching = await watch();
    let looks = 0;
    holdClient(({ count }) => {
      looks = count;
      jest.advanceTimersByTime(count === 1 ? 1999 : 1);
    });
    expect(outcome(await view.open(handle, "grant", watching.terminal))).toMatch(/did not attach in time/);
    if (looks !== 2) expect.unreachable();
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
  (act: { client: ChildProcess; tick: (ms: number) => void; stop: () => unknown; withdraw: () => void }) => unknown,
][])
  test(
    `a viewer whose client ${what} during a look that hangs is refused with that reason`,
    async () => {
      let granted = true;
      const { view, start, watch } = fixture(async () => granted);
      const handle = await start();
      const watching = await watch();
      const tick = (ms: number) => jest.advanceTimersByTime(ms);
      const looks: Look[] = [];
      const killed = Promise.withResolvers<unknown>();
      holdClient((look) => {
        looks.push(look);
        look.process.once("exit", (_, signal) => killed.resolve(signal));
        act({ client: look.client, tick, stop: () => view.stop(handle), withdraw: () => (granted = false) });
      }, true);
      expect(outcome(await view.open(handle, "grant", watching.terminal))).toMatch(expected);
      expect(await killed.promise).toBe("SIGKILL");
      // A timer that is left would keep the host's process alive and signal a client that is long gone.
      const [look] = looks;
      if (!look) expect.unreachable();
      const kill = spyOn(look.client, "kill");
      tick(2000);
      expect(kill.mock.calls.length).toBe(0);
    },
    limit,
  );

// Why: a client that attaches right after its grant was withdrawn must never be shown the run.
test(
  "a grant that is withdrawn just before the client attaches is refused",
  async () => {
    let granted = true;
    const { root, view, start, watch } = fixture(async () => granted);
    const handle = await start();
    const watching = await watch();
    const path = socket(root);
    holdClient(async ({ client, count, release }) => {
      if (count > 1) return;
      granted = false;
      release();
      while (!inspect(path, "list-clients", "-F", "#{client_pid}").split("\n").includes(String(client.pid)))
        await immediate();
      jest.advanceTimersByTime(10);
    });
    expect(outcome(await view.open(handle, "grant", watching.terminal))).toMatch(/denied/);
    expect(inspect(path, "list-clients")).toBe("");
  },
  limit,
);

function suspendRenderer(root: string) {
  const [server, renderer] = inspect(socket(root), "list-panes", "-F", "#{pid} #{pane_pid}").split(" ").map(Number);
  if (!(server && server > 1 && renderer && renderer > 1)) expect.unreachable();
  process.kill(renderer, "SIGSTOP");
  const alive = () =>
    [server, renderer].filter((pid) => {
      try {
        process.kill(pid, 0);
        return true;
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "ESRCH") expect.unreachable();
        return false;
      }
    });
  onTestFinished(() => {
    for (const pid of alive()) {
      try {
        process.kill(pid, "SIGKILL");
      } catch {}
    }
  });
  return alive;
}

// Why: unlinking the directory cannot prove that a blocked renderer and its server exited.
test("stop waits for both processes even with a suspended renderer", async () => {
  const { root, start, view } = fixture();
  const handle = await start();
  const alive = suspendRenderer(root);
  await view.stop(handle);
  expect(alive()).toStrictEqual([]);
  expect(readdirSync(root)).toStrictEqual([]);
});

// Why: the renderer can stall before the host accepts its feed.
test("failed startup reaps both processes before returning", async () => {
  const { root, view } = fixture();
  const other = fixture();
  await other.start();
  const foreign = socket(other.root);
  const sibling = inspect(foreign, "list-panes", "-F", "#{pid} #{pane_pid}");
  let alive: (() => number[]) | undefined;
  const emit = Server.prototype.emit;
  spyOn(Server.prototype, "emit").mockImplementation(function (this: Server, event: string, ...args: unknown[]) {
    if (event === "connection" && args[0] instanceof Socket) {
      alive = suspendRenderer(root);
      const path = socket(root);
      renameSync(path, `${path}.old`);
      symlinkSync(foreign, path);
      args[0].destroy();
      return emit.call(this, "error", new Error("feed failed"));
    }
    return emit.call(this, event, ...args);
  });
  expect(outcome(await view.start("run"))).toMatch(/: the renderer did not get ready"/);
  if (!alive) expect.unreachable();
  expect(inspect(foreign, "list-panes", "-F", "#{pid} #{pane_pid}")).toBe(sibling);
  expect(alive()).toStrictEqual([]);
  expect(readdirSync(root)).toStrictEqual([]);
});

// Why: no process may start while binding the feed can still fail.
test("the feed is listening before tmux starts", async () => {
  const { start } = fixture();
  let listening = false;
  const emit = Server.prototype.emit;
  spyOn(Server.prototype, "emit").mockImplementation(function (this: Server, event: string, ...args: unknown[]) {
    if (event === "listening") listening = true;
    return emit.call(this, event, ...args);
  });
  const launches: boolean[] = [];
  const spawned = () => launches.push(listening);
  subscribe("child_process", spawned);
  try {
    await start();
  } finally {
    unsubscribe("child_process", spawned);
  }
  if (launches[0] !== true) expect.unreachable();
});

// Why: the session command can fail after tmux has already forked its pane.
test("a failed session command leaves no process behind", async () => {
  const { root, view } = fixture();
  let alive: (() => number[]) | undefined;
  failCommand("new-session", () => {
    alive = suspendRenderer(root);
    return true;
  });
  expect(outcome(await view.start("run"))).toMatch(/: tmux did not open the session"/);
  if (!alive) expect.unreachable();
  expect(alive()).toStrictEqual([]);
});

/** Runs `script` with Python in the place of the tmux server. Its arguments are tmux and what tmux was called with. */
function serverThrough(script: string, called?: (args: string[]) => unknown) {
  const spawned = (message: unknown) => {
    const child = typeof message === "object" && message && "process" in message && message.process;
    if (!(child instanceof ChildProcess)) expect.unreachable();
    const spawn: unknown = Reflect.get(child, "spawn");
    if (!(typeof spawn === "function")) expect.unreachable();
    Reflect.set(child, "spawn", (options: { file: string; args: string[] }) => {
      called?.(options.args);
      const args = ["python3", "-I", "-c", script, ...options.args];
      return spawn.call(child, options.args.includes("-D") ? { ...options, file: "python3", args } : options);
    });
  };
  subscribe("child_process", spawned);
  onTestFinished(() => unsubscribe("child_process", spawned));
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

// Why: tmux binds its socket and only then listens on it. On a busy machine a client can come in between.
test(
  "a session is opened only once the server accepts a connection",
  async () => {
    const { root, start } = fixture();
    const dir = makeRoot();
    onTestFinished(() => rmSync(dir, { recursive: true, force: true }));
    const gate = join(dir, "gate");
    execFileSync("mkfifo", [gate]);
    const events: string[] = [];
    // The first server never listens. Once it has refused a connection, the real one takes its place.
    const script = `
import os, socket, sys
os.umask(0o177)
early = socket.socket(socket.AF_UNIX)
early.bind(sys.argv[-1])
open(${JSON.stringify(gate)}).read()
os.umask(0o022)
os.execvp(sys.argv[1], sys.argv[1:])
`;
    serverThrough(script, (args) => args.includes("new-session") && events.push("session"));
    watchConnections((outcome) => {
      events.push(outcome);
      if (events.length > 1) return;
      const path = socket(root);
      const early = lstatSync(path).ctimeMs;
      writeFileSync(gate, "\n");
      // The connector must not see one server's socket replaced by the other's, so nothing else runs until it is.
      const deadline = Date.now() + 5000;
      while ((lstatSync(path, { throwIfNoEntry: false })?.ctimeMs ?? early) === early)
        if (!(Date.now() < deadline)) expect.unreachable();
    });
    await start();
    if (events[0] !== "refused") expect.unreachable();
    expect(events.slice(-2)).toStrictEqual(["accepted", "session"]);
  },
  limit,
);

// Why: a socket that others can use may not be ours, so not even the look for a listening server may connect to it.
test(
  "a shared server socket gets no connection",
  async () => {
    const { view } = fixture();
    const script = `
import os, socket, sys, time
os.umask(0)
shared = socket.socket(socket.AF_UNIX)
shared.bind(sys.argv[-1])
shared.listen()
time.sleep(60)
`;

    afterEach(() => {
      mock.restore();
      jest.useRealTimers();
    });
    serverThrough(script);
    const connections: string[] = [];
    watchConnections((outcome) => connections.push(outcome));
    expect(outcome(await view.start("run"))).toMatch(/: the tmux server did not start"/);
    expect(connections).toStrictEqual([]);
  },
  limit,
);

// Why: one common reason leaves nothing to look for when a view does not start, and an error's own text can hold a path.
test("a view that does not start says which step failed", async () => {
  const reason = (text: string) => JSON.stringify({ kind: "unavailable", reason: `viewer is unavailable: ${text}` });
  const { root, view } = fixture();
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

  serverThrough("exit(1)");
  expect(outcome(await view.start("run"))).toBe(reason("the tmux server did not start"));
});

// A failed directory removal must leave the view closed to clients but still removable.
test("a view retries directory removal once for concurrent stops", async () => {
  const { root, view, start } = fixture();
  const handle = await start();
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
