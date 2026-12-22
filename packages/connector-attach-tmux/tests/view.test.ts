import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import {
  chmodSync,
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  realpathSync,
  renameSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { type TestContext, test } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { tmuxAttachView } from "@acharapakha/factory-connector-attach-tmux";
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
    writeFileSync(join(home, name), `run-shell "touch ${marker}"\nset -g status on\nbind-key -n x new-window\n`);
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
  assert.doesNotMatch(inspect(path, "list-keys"), /-T (root|prefix)\s/);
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
  chmodSync(socket(root), 0o666);
  assert.equal(await Promise.race([viewer.ended, delay(3000, "pending", { ref: false })]), "revoked");
});

// Why: renderer loss must close viewers, fail further appends and require a clean start.
test("losing the pane makes the view unavailable", async (t) => {
  const { root, view, start, watch } = fixture(t);
  const handle = await start();
  const viewer = value(await view.open(handle, "grant", (await watch()).terminal));
  inspect(socket(root), "kill-pane");
  assert.equal(await Promise.race([viewer.ended, delay(3000, "pending", { ref: false })]), "lost");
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
