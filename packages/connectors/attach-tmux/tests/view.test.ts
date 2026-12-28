import assert from "node:assert/strict";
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
import { type TestContext, test } from "node:test";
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
  if (!result.ok) assert.fail(JSON.stringify(result.error));
  return result.value;
}

function fixture(t: TestContext, check = async () => true) {
  const root = makeRoot();
  const view = tmuxAttachView({ root, authority: { check } });
  const cleanups: (() => Promise<void>)[] = [];
  t.after(async () => {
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
  assert.equal(dirs.length, 1, "one private directory per view");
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
test("hostile config is ignored and the only client and pane are read-only", async (t) => {
  const { root, view, start, watch } = fixture(t);
  const marker = join(root, "loaded");
  const home = makeRoot();
  t.after(() => rmSync(home, { recursive: true, force: true }));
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
  t.after(() => {
    process.env = original;
  });
  const handle = await start();
  const path = socket(root);
  const watching = await watch();
  const viewer = value(await view.open(handle, "grant", watching.terminal));
  assert.equal(existsSync(marker), false);
  assert.equal(lstatSync(join(path, "..")).mode & 0o7777, 0o700);
  assert.equal(lstatSync(path).mode & 0o7777, 0o600);
  assert.match(inspect(path, "list-clients", "-F", "#{client_flags}"), /read-only/);
  assert.equal(inspect(path, "list-panes", "-a", "-F", "#{pane_current_command}"), "node");
  assert.doesNotMatch(inspect(path, "show-environment", "-g"), /VIEW_CANARY/);
  assert.equal(inspect(path, "show-options", "-gv", "prefix"), "C-b");
  assert.equal(inspect(path, "show-options", "-gv", "prefix2"), "None");
  const keys = inspect(path, "list-keys")
    .split("\n")
    .filter((line) => /-T (root|prefix)\s/.test(line));
  assert.equal(keys.length, 1);
  assert.match(keys[0] ?? "", /^bind-key\s+-T prefix\s+d\s+detach-client$/);
  assert.equal(inspect(path, "show-options", "-gwv", "remain-on-exit"), "off");
  await view.close(viewer);
  await view.stop(handle);
  assert.deepEqual(readdirSync(root), []);
});

// Why: even a valid grant cannot allow a replaced socket to redirect the viewer or cleanup to a sibling.
test("substitution during admission refuses the open and leaves the other server alone", async (t) => {
  let swap = () => {};
  const { root, view, start, watch } = fixture(t, async () => {
    swap();
    return true;
  });
  const other = fixture(t);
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
  assert.equal(result.ok ? "opened" : result.error.kind, "unsafe");
  await view.stop(handle);
  assert.equal(inspect(foreign, "list-sessions", "-F", "#{session_attached}"), "0");
  assert.doesNotMatch(await watching.screen(), /only-sibling/);
});

// Why: a server that loses its private permissions must stop serving even existing grants.
test("a change to socket permissions ends access", async (t) => {
  const { root, view, start, watch } = fixture(t);
  const handle = await start();
  const viewer = value(await view.open(handle, "grant", (await watch()).terminal));
  const path = socket(root);
  chmodSync(path, 0o666);
  assert.equal(await Promise.race([viewer.ended, delay(3000, "pending", { ref: false })]), "revoked");
  assert.equal(lstatSync(path).mode & 0o077, 0);
  assert.equal((await view.open(handle, "grant", (await watch()).terminal)).ok, false);
});

// Why: renderer loss must close viewers, fail further appends and require a clean start.
test("losing the pane makes the view unavailable even when loss is reported late", { timeout: 5000 }, async (t) => {
  const reportLoss = Promise.withResolvers<void>();
  t.after(() => reportLoss.resolve());
  const { root, view, start, watch } = fixture(t);
  let holdLoss = false;
  const clientClosed = Promise.withResolvers<void>();
  const childEmit = ChildProcess.prototype.emit;
  t.mock.method(ChildProcess.prototype, "emit", function (this: ChildProcess, event: string, ...args: unknown[]) {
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
  t.mock.method(Server.prototype, "emit", function (this: Server, event: string, ...args: unknown[]) {
    if (event === "connection" && args[0] instanceof Socket) {
      const feed = args[0];
      const emit = feed.emit;
      t.mock.method(feed, "emit", (event: string, ...args: unknown[]) => {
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
  assert.equal(await Promise.race([viewer.ended, delay(3000, "pending", { ref: false })]), "lost");
  assert.equal(await Promise.race([second.ended, delay(3000, "pending", { ref: false })]), "lost");
  const result = view.append(handle, { phase: "late" });
  assert.equal(result.ok ? "appended" : result.error.kind, "unavailable");
});

// Why: a shared root lets another user replace a whole view directory.
test("an insecure root is unavailable before launch", async (t) => {
  const { root, view } = fixture(t);
  chmodSync(root, 0o777);
  assert.equal((await view.health()).status, "unavailable");
  const result = await view.start("run");
  assert.equal(result.ok ? "started" : result.error.kind, "unsafe");
  assert.deepEqual(readdirSync(root), []);
});

async function shown(watching: Awaited<ReturnType<typeof terminal>>, check: (screen: string) => boolean) {
  const deadline = Date.now() + 3000;
  for (;;) {
    const screen = await watching.screen();
    if (check(screen)) return screen;
    if (Date.now() > deadline) assert.fail(screen);
    await delay(20);
  }
}

// Why: Ctrl-B d lets one person leave a read-only terminal without affecting other viewers or enabling other keys.
test("Ctrl-B d detaches only the viewer that typed it while plain keys and paste stay inert", async (t) => {
  t.mock.property(process, "env", { ...process.env, TMUX: "" });
  const { root, view, start, watch } = fixture(t);
  const handle = await start();
  const path = socket(root);
  const one = await watch();
  const two = await watch();
  const first = value(await view.open(handle, "grant", one.terminal));
  const second = value(await view.open(handle, "grant", two.terminal));
  value(view.append(handle, { phase: "before-detach" }));
  assert.match(await shown(one, (screen) => screen.includes("before-detach")), /Detach: Ctrl-B d/);
  await shown(two, (screen) => screen.includes("before-detach"));
  for (const keys of ["d", "\x02x", "\x02D", "\x02\x02", "\x1b[200~\x02d\x1b[201~"]) await one.type(keys);
  value(view.append(handle, { phase: "still-attached" }));
  await shown(one, (screen) => screen.includes("still-attached"));
  assert.equal(await Promise.race([first.ended, delay(100, "pending", { ref: false })]), "pending");
  // A failed session query during detach must not freeze the other viewer.
  let probeFailed = false;
  failCommand(t, "list-panes", () => (probeFailed = true));
  await one.type("\x02d");
  assert.equal(await Promise.race([first.ended, delay(3000, "pending", { ref: false })]), "detached");
  assert.ok(probeFailed);
  await shown(one, (screen) => !screen.includes("before-detach"));
  assert.equal(lstatSync(path).mode & 0o7777, 0o600);
  value(view.append(handle, { phase: "after-detach" }));
  await shown(two, (screen) => screen.includes("after-detach"));
  assert.equal(await Promise.race([second.ended, delay(100, "pending", { ref: false })]), "pending");
  assert.doesNotMatch(await one.screen(), /after-detach/);
  const reopened = value(await view.open(handle, "grant", one.terminal));
  await shown(one, (screen) => screen.includes("after-detach"));
  await view.close(reopened);
  await view.close(second);
});

// Why: the outer tmux consumes the first prefix. Following the hint must leave that client attached.
test("nested and standalone viewers see their own detach hints", async (t) => {
  t.mock.property(process, "env", { ...process.env, TMUX: "" });
  const { root, view, start, watch } = fixture(t);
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
    assert.equal(await Promise.race([viewer.ended, delay(3000, "pending", { ref: false })]), "detached");
    assert.equal(inspect(outer, "list-sessions", "-F", "#{session_attached}"), "1");
    await standalone.type("\x02d");
    assert.equal(await Promise.race([direct.ended, delay(3000, "pending", { ref: false })]), "detached");
  } finally {
    if (pane !== undefined) closeSync(pane);
    inspect(outer, "kill-server");
    await closed;
  }
});

// Why: a missing socket revokes access, but restoring the original socket permits a fresh grant.
test("detaching with a renamed socket preserves the renderer", async (t) => {
  const { root, view, start, watch } = fixture(t);
  const handle = await start();
  const one = await watch();
  const first = value(await view.open(handle, "grant", one.terminal));
  const path = socket(root);
  renameSync(path, `${path}.old`);
  await one.type("\x02d");
  assert.equal(await first.ended, "revoked");
  renameSync(`${path}.old`, path);
  value(view.append(handle, { phase: "available-again" }));
  value(await view.open(handle, "grant", one.terminal));
  await shown(one, (screen) => screen.includes("available-again"));
});

// Why: a client exit cannot erase a denial from an outstanding renewal.
test("detaching during renewal waits for the grant decision", async (t) => {
  const checking = Promise.withResolvers<void>();
  const decision = Promise.withResolvers<boolean>();
  let renew = false;
  const { view, start, watch } = fixture(t, async () => {
    if (!renew) return true;
    checking.resolve();
    return decision.promise;
  });
  const one = await watch();
  const viewer = value(await view.open(await start(), "grant", one.terminal));
  renew = true;
  await checking.promise;
  await one.type("\x02d");
  assert.equal(await Promise.race([viewer.ended, delay(150, "pending")]), "pending");
  decision.resolve(false);
  assert.equal(await viewer.ended, "revoked");
});

// Why: a failed socket inspection must still settle the viewer so stop can finish.
test("an inspection error on detach revokes the viewer and permits shutdown", async (t) => {
  const { root, view, start, watch } = fixture(t);
  const handle = await start();
  const one = await watch();
  const viewer = value(await view.open(handle, "grant", one.terminal));
  const path = socket(root);
  const stat = fs.lstatSync;
  t.mock.method(fs, "lstatSync", (file: fs.PathLike, options?: fs.StatOptions) => {
    if (file === path) throw new Error("inspection failed");
    return stat(file, options);
  });
  await one.type("\x02d");
  assert.equal(await Promise.race([viewer.ended, delay(3000, "pending", { ref: false })]), "revoked");
  await view.stop(handle);
});

// Why: detaching after a socket swap must revoke the tampered view without touching the sibling server.
test("detaching with Ctrl-B d after socket replacement revokes the view and leaves the other server alone", async (t) => {
  let swapped = false;
  const { root, view, start, watch } = fixture(t, async () => {
    if (swapped) await delay(900, undefined, { ref: false });
    return true;
  });
  const other = fixture(t);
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
  assert.equal(await Promise.race([first.ended, delay(800, "pending", { ref: false })]), "revoked");
  assert.equal(await Promise.race([second.ended, delay(800, "pending", { ref: false })]), "revoked");
  swapped = false;
  const retry = await view.open(handle, "grant", one.terminal);
  assert.equal(retry.ok ? "opened" : retry.error.kind, "unsafe");
  assert.equal(inspect(foreign, "list-sessions", "-F", "#{session_attached}"), "1");
  assert.equal(await Promise.race([foreignViewer.ended, delay(100, "pending", { ref: false })]), "pending");
  assert.doesNotMatch(await one.screen(), /only-sibling/);
});

// Why: the owner can disconnect independently of a run or a grant. A fresh open must still work.
test("detaching a client keeps the renderer available", async (t) => {
  const { root, view, start, watch } = fixture(t);
  const handle = await start();
  const watching = await watch();
  const first = value(await view.open(handle, "grant", watching.terminal));
  inspect(socket(root), "detach-client", "-s", "view");
  assert.equal(await Promise.race([first.ended, delay(3000, "pending", { ref: false })]), "detached");
  const second = value(await view.open(handle, "grant", watching.terminal));
  await view.close(second);
});

// Why: checking a grant may yield long enough for the caller to close its terminal.
test("a terminal lost during authorization cannot receive a viewer", async (t) => {
  const watching = await terminal();
  const { view, start } = fixture(t, async () => {
    await watching.dispose();
    return true;
  });
  const result = await view.open(await start(), "grant", watching.terminal);
  assert.equal(result.ok ? "opened" : result.error.kind, "invalid_terminal");
});

// Why: tmux can mark the socket attached again as another client disconnects.
test("detaching one viewer keeps the other live and permits a fresh open", { timeout: 5000 }, async (t) => {
  let onCheck = () => {};
  const { root, view, start, watch } = fixture(t, async () => {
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
  assert.equal(await first.ended, "detached");
  assert.equal(lstatSync(path).mode & 0o7777, 0o600);
  value(view.append(handle, { phase: "still-live" }));
  const again = value(await view.open(handle, "grant", watching.terminal));
  const closing = view.close(again);
  chmodSync(path, 0o700);
  await closing;
  assert.equal(lstatSync(path).mode & 0o7777, 0o600);
  // A mode change during renewal must allow the following renewal to run.
  const renewed = Promise.withResolvers<void>();
  onCheck = () => {
    chmodSync(path, 0o700);
    onCheck = renewed.resolve;
  };
  assert.equal(await Promise.race([renewed.promise, second.ended]), undefined);
  assert.equal(lstatSync(path).mode & 0o7777, 0o600);
  await view.close(second);
  assert.equal(await second.ended, "closed");
});

// Report a command failure only after real tmux has performed the action under test.
function failCommand(t: TestContext, command: string, when: () => boolean) {
  const emit = ChildProcess.prototype.emit;
  t.mock.method(ChildProcess.prototype, "emit", function (this: ChildProcess, event: string, ...args: unknown[]) {
    if (event === "close" && this.spawnargs.includes(command) && when()) return emit.call(this, event, 1, null);
    return emit.call(this, event, ...args);
  });
}

// Why: a failed client query after attach must release only the new client.
test("a failed open after attach leaves the first viewer alone", async (t) => {
  const { root, view, start, watch } = fixture(t);
  const handle = await start();
  const path = socket(root);
  const first = value(await view.open(handle, "grant", (await watch()).terminal));
  const original = inspect(path, "list-clients", "-F", "#{client_pid}");
  let failed = false;
  failCommand(t, "list-clients", () => {
    if (inspect(path, "list-clients", "-F", "#{client_pid}").split("\n").length !== 2) return false;
    failed = true;
    chmodSync(path, 0o700);
    return true;
  });
  const result = await view.open(handle, "grant", (await watch()).terminal);
  assert.ok(failed);
  assert.equal(result.ok, false);
  assert.equal(lstatSync(path).mode & 0o7777, 0o600);
  assert.equal(inspect(path, "list-clients", "-F", "#{client_pid}"), original);
  await view.close(first);
  assert.equal(await first.ended, "closed");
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
function holdClient(t: TestContext, looked: (look: Look) => unknown, hang = false) {
  const dir = makeRoot();
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const gate = join(dir, "gate");
  const never = join(dir, "never");
  execFileSync("mkfifo", [gate, never]);
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const release = () => writeFileSync(gate, "\n");
  let client: ChildProcess | undefined;
  let count = 0;
  const spawned = (message: unknown) => {
    const child = typeof message === "object" && message && "process" in message && message.process;
    assert.ok(child instanceof ChildProcess);
    const spawn: unknown = Reflect.get(child, "spawn");
    assert.ok(typeof spawn === "function");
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
  t.after(() => unsubscribe("child_process", spawned));
}
const outcome = (result: AttachViewResult<unknown>) => (result.ok ? "opened" : JSON.stringify(result.error));
const limit = { timeout: 10_000 };

// Why: on a busy machine the client can pause before it attaches. How often it was looked for says nothing about it.
test("a viewer whose client attaches late still opens", limit, async (t) => {
  const { root, view, start, watch } = fixture(t);
  const handle = await start();
  const watching = await watch();
  const path = socket(root);
  holdClient(t, async ({ client, count, release }) => {
    if (count === 25) {
      release();
      while (!inspect(path, "list-clients", "-F", "#{client_pid}").split("\n").includes(String(client.pid)))
        await immediate();
    }
    t.mock.timers.tick(10);
  });
  await view.close(value(await view.open(handle, "grant", watching.terminal)));
});

// Why: a shorter limit refuses a slow machine again, and a longer one keeps the caller waiting.
test("a client has exactly two seconds to attach", limit, async (t) => {
  const { view, start, watch } = fixture(t);
  const handle = await start();
  const watching = await watch();
  let looks = 0;
  holdClient(t, ({ count }) => {
    looks = count;
    t.mock.timers.tick(count === 1 ? 1999 : 1);
  });
  assert.match(outcome(await view.open(handle, "grant", watching.terminal)), /did not attach in time/);
  assert.equal(looks, 2);
});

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
  test(`a viewer whose client ${what} during a look that hangs is refused with that reason`, limit, async (t) => {
    let granted = true;
    const { view, start, watch } = fixture(t, async () => granted);
    const handle = await start();
    const watching = await watch();
    const tick = (ms: number) => t.mock.timers.tick(ms);
    const looks: Look[] = [];
    const killed = Promise.withResolvers<unknown>();
    holdClient(
      t,
      (look) => {
        looks.push(look);
        look.process.once("exit", (_, signal) => killed.resolve(signal));
        act({ client: look.client, tick, stop: () => view.stop(handle), withdraw: () => (granted = false) });
      },
      true,
    );
    assert.match(outcome(await view.open(handle, "grant", watching.terminal)), expected);
    assert.equal(await killed.promise, "SIGKILL");
    // A timer that is left would keep the host's process alive and signal a client that is long gone.
    const [look] = looks;
    assert.ok(look);
    const kill = t.mock.method(look.client, "kill");
    tick(2000);
    assert.equal(kill.mock.callCount(), 0);
  });

// Why: a client that attaches right after its grant was withdrawn must never be shown the run.
test("a grant that is withdrawn just before the client attaches is refused", limit, async (t) => {
  let granted = true;
  const { root, view, start, watch } = fixture(t, async () => granted);
  const handle = await start();
  const watching = await watch();
  const path = socket(root);
  holdClient(t, async ({ client, count, release }) => {
    if (count > 1) return;
    granted = false;
    release();
    while (!inspect(path, "list-clients", "-F", "#{client_pid}").split("\n").includes(String(client.pid)))
      await immediate();
    t.mock.timers.tick(10);
  });
  assert.match(outcome(await view.open(handle, "grant", watching.terminal)), /denied/);
  assert.equal(inspect(path, "list-clients"), "");
});

function suspendRenderer(t: TestContext, root: string) {
  const [server, renderer] = inspect(socket(root), "list-panes", "-F", "#{pid} #{pane_pid}").split(" ").map(Number);
  assert.ok(server && server > 1 && renderer && renderer > 1);
  process.kill(renderer, "SIGSTOP");
  const alive = () =>
    [server, renderer].filter((pid) => {
      try {
        process.kill(pid, 0);
        return true;
      } catch (error) {
        assert.equal((error as NodeJS.ErrnoException).code, "ESRCH");
        return false;
      }
    });
  t.after(() => {
    for (const pid of alive()) {
      try {
        process.kill(pid, "SIGKILL");
      } catch {}
    }
  });
  return alive;
}

// Why: unlinking the directory cannot prove that a blocked renderer and its server exited.
test("stop waits for both processes even with a suspended renderer", async (t) => {
  const { root, start, view } = fixture(t);
  const handle = await start();
  const alive = suspendRenderer(t, root);
  await view.stop(handle);
  assert.deepEqual(alive(), []);
  assert.deepEqual(readdirSync(root), []);
});

// Why: the renderer can stall before the host accepts its feed.
test("failed startup reaps both processes before returning", async (t) => {
  const { root, view } = fixture(t);
  const other = fixture(t);
  await other.start();
  const foreign = socket(other.root);
  const sibling = inspect(foreign, "list-panes", "-F", "#{pid} #{pane_pid}");
  let alive: (() => number[]) | undefined;
  const emit = Server.prototype.emit;
  t.mock.method(Server.prototype, "emit", function (this: Server, event: string, ...args: unknown[]) {
    if (event === "connection" && args[0] instanceof Socket) {
      alive = suspendRenderer(t, root);
      const path = socket(root);
      renameSync(path, `${path}.old`);
      symlinkSync(foreign, path);
      args[0].destroy();
      return emit.call(this, "error", new Error("feed failed"));
    }
    return emit.call(this, event, ...args);
  });
  assert.match(outcome(await view.start("run")), /: the renderer did not get ready"/);
  assert.ok(alive);
  assert.equal(inspect(foreign, "list-panes", "-F", "#{pid} #{pane_pid}"), sibling);
  assert.deepEqual(alive(), []);
  assert.deepEqual(readdirSync(root), []);
});

// Why: no process may start while binding the feed can still fail.
test("the feed is listening before tmux starts", async (t) => {
  const { start } = fixture(t);
  let listening = false;
  const emit = Server.prototype.emit;
  t.mock.method(Server.prototype, "emit", function (this: Server, event: string, ...args: unknown[]) {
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
  assert.equal(launches[0], true);
});

// Why: the session command can fail after tmux has already forked its pane.
test("a failed session command leaves no process behind", async (t) => {
  const { root, view } = fixture(t);
  let alive: (() => number[]) | undefined;
  failCommand(t, "new-session", () => {
    alive = suspendRenderer(t, root);
    return true;
  });
  assert.match(outcome(await view.start("run")), /: tmux did not open the session"/);
  assert.ok(alive);
  assert.deepEqual(alive(), []);
});

/** Runs `script` with Python in the place of the tmux server. Its arguments are tmux and what tmux was called with. */
function serverThrough(t: TestContext, script: string, called?: (args: string[]) => unknown) {
  const spawned = (message: unknown) => {
    const child = typeof message === "object" && message && "process" in message && message.process;
    assert.ok(child instanceof ChildProcess);
    const spawn: unknown = Reflect.get(child, "spawn");
    assert.ok(typeof spawn === "function");
    Reflect.set(child, "spawn", (options: { file: string; args: string[] }) => {
      called?.(options.args);
      const args = ["python3", "-I", "-c", script, ...options.args];
      return spawn.call(child, options.args.includes("-D") ? { ...options, file: "python3", args } : options);
    });
  };
  subscribe("child_process", spawned);
  t.after(() => unsubscribe("child_process", spawned));
}

/** Calls `connected` for each connection that a client socket of this process gets or is refused. */
function watchConnections(t: TestContext, connected: (outcome: "accepted" | "refused") => void) {
  const emit = Socket.prototype.emit;
  t.mock.method(Socket.prototype, "emit", function (this: Socket, event: string, ...args: unknown[]) {
    if (event === "connect") connected("accepted");
    if (event === "error" && (args[0] as NodeJS.ErrnoException).code === "ECONNREFUSED") connected("refused");
    return emit.call(this, event, ...args);
  });
}

// Why: tmux binds its socket and only then listens on it. On a busy machine a client can come in between.
test("a session is opened only once the server accepts a connection", limit, async (t) => {
  const { root, start } = fixture(t);
  const dir = makeRoot();
  t.after(() => rmSync(dir, { recursive: true, force: true }));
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
  serverThrough(t, script, (args) => args.includes("new-session") && events.push("session"));
  watchConnections(t, (outcome) => {
    events.push(outcome);
    if (events.length > 1) return;
    const path = socket(root);
    const early = lstatSync(path).ctimeMs;
    writeFileSync(gate, "\n");
    // The connector must not see one server's socket replaced by the other's, so nothing else runs until it is.
    const deadline = Date.now() + 5000;
    while ((lstatSync(path, { throwIfNoEntry: false })?.ctimeMs ?? early) === early) assert.ok(Date.now() < deadline);
  });
  await start();
  assert.equal(events[0], "refused");
  assert.deepEqual(events.slice(-2), ["accepted", "session"]);
});

// Why: a socket that others can use may not be ours, so not even the look for a listening server may connect to it.
test("a shared server socket gets no connection", limit, async (t) => {
  const { view } = fixture(t);
  const script = `
import os, socket, sys, time
os.umask(0)
shared = socket.socket(socket.AF_UNIX)
shared.bind(sys.argv[-1])
shared.listen()
time.sleep(60)
`;
  serverThrough(t, script);
  const connections: string[] = [];
  watchConnections(t, (outcome) => connections.push(outcome));
  assert.match(outcome(await view.start("run")), /: the tmux server did not start"/);
  assert.deepEqual(connections, []);
});

// Why: one common reason leaves nothing to look for when a view does not start, and an error's own text can hold a path.
test("a view that does not start says which step failed", async (t) => {
  const reason = (text: string) => JSON.stringify({ kind: "unavailable", reason: `viewer is unavailable: ${text}` });
  const { root, view } = fixture(t);
  const long = join(root, "x".repeat(80));
  mkdirSync(long, { mode: 0o700 });
  const far = tmuxAttachView({ root: long, authority: { check: async () => true } });
  assert.equal(outcome(await far.start("run")), reason("its private folder could not be made"));

  const emit = Server.prototype.emit;
  const feed = t.mock.method(Server.prototype, "emit", function (this: Server, event: string, ...args: unknown[]) {
    if (event === "listening") return emit.call(this, "error", new Error(root));
    return emit.call(this, event, ...args);
  });
  assert.equal(outcome(await view.start("run")), reason("its feed could not be opened"));
  feed.mock.restore();

  serverThrough(t, "exit(1)");
  assert.equal(outcome(await view.start("run")), reason("the tmux server did not start"));
});

// A failed directory removal must leave the view closed to clients but still removable.
test("a view retries directory removal once for concurrent stops", async (t) => {
  const { root, view, start } = fixture(t);
  const handle = await start();
  chmodSync(root, 0o500);
  try {
    await assert.rejects(view.stop(handle));
    assert.deepEqual(view.append(handle, { sequence: 1, phase: "running" }), {
      ok: false,
      error: { kind: "unknown_view" },
    });
    assert.equal(readdirSync(root).length, 1);
  } finally {
    chmodSync(root, 0o700);
  }
  const retry = view.stop(handle);
  const concurrent = view.stop(handle);
  await Promise.all([retry, concurrent]);
  assert.equal(retry, concurrent);
  assert.deepEqual(readdirSync(root), []);
});
