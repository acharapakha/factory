import { type ChildProcess, execFile, spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import fs, { chmodSync, fstatSync, mkdtempSync, realpathSync, rmSync, type Stats } from "node:fs";
import { connect, createServer, type Socket } from "node:net";
import { dirname, isAbsolute, join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { isatty } from "node:tty";
import { promisify, types } from "node:util";
import {
  type AttachView,
  type AttachViewError,
  type AttachViewResult,
  VIEW_ROW_LIMIT,
  VIEW_ROW_WIDTH,
  type ViewAuthority,
  type Viewer,
  type ViewerEnd,
  type ViewerTerminal,
  type ViewHandle,
} from "@acharapakha/factory-ports/attach-view";

const run = promisify(execFile);
const ok = <T>(value: T): AttachViewResult<T> => ({ ok: true, value });
const fail = (error: AttachViewError): AttachViewResult<never> => ({ ok: false, error });
const unsafe = () => fail({ kind: "unsafe", reason: "private viewer storage changed or is insecure" });
const unavailable = (reason = "viewer is unavailable") => fail({ kind: "unavailable", reason });
/** What can fail while a view starts. A reason names the step alone: an error's own text can hold a private path. */
const steps = {
  folder: "its private folder could not be made",
  feed: "its feed could not be opened",
  server: "the tmux server did not start",
  session: "tmux did not open the session",
  renderer: "the renderer did not get ready",
} as const;
type Step = keyof typeof steps;
const invalidTerminal = () => fail({ kind: "invalid_terminal", reason: "expected a supported terminal" });
const unknownView = () => fail({ kind: "unknown_view" });
const env = {
  PATH: "/usr/bin:/bin:/usr/local/bin:/opt/homebrew/bin",
  LANG: "en_US.UTF-8",
  HOME: "/dev/null",
  SHELL: "/bin/sh",
};
const timeout = 2000;
const settings = [
  ["set-option", "-s", "exit-empty", "on"],
  ["set-option", "-g", "mouse", "off"],
  ["set-option", "-s", "set-clipboard", "off"],
  ["set-option", "-g", "remain-on-exit", "off"],
  ["set-option", "-g", "prefix", "C-b"],
  ["set-option", "-g", "prefix2", "None"],
  ["unbind-key", "-a"],
  ["unbind-key", "-an"],
  ["bind-key", "-T", "prefix", "d", "detach-client"],
  [
    "set-option",
    "-g",
    "status-format[0]",
    "#{?#{||:#{m:tmux*,#{client_termname}},#{m:screen*,#{client_termname}}},Detach: Ctrl-B Ctrl-B d (default outer prefix),Detach: Ctrl-B d}",
  ],
].flatMap((command) => [";", ...command]);
const uid = process.geteuid?.();

function safeRoot(root: string): boolean {
  try {
    if (realpathSync(root) !== root) return false;
    const dir = fs.lstatSync(root);
    if (!dir.isDirectory() || dir.uid !== uid || (dir.mode & 0o7777) !== 0o700) return false;
    for (let path = dirname(root); ; path = dirname(path)) {
      const parent = fs.lstatSync(path);
      if (parent.uid !== uid && parent.uid !== 0) return false;
      if ((parent.mode & 0o022) !== 0 && (parent.mode & 0o1000) === 0) return false;
      if (dirname(path) === path) return true;
    }
  } catch {
    return false;
  }
}

function same(a: Stats, b: Stats) {
  return a.dev === b.dev && a.ino === b.ino && a.uid === uid;
}

interface Storage {
  dir: string;
  path: string;
  folder: Stats;
  socket: Stats;
  exposed?: boolean;
}

function intactDir({ dir, folder }: Storage) {
  try {
    return safeRoot(dirname(dir)) && safeRoot(dir) && same(fs.lstatSync(dir), folder);
  } catch {
    return false;
  }
}

function safe(storage: Storage, hasClients = false) {
  try {
    const { path, socket } = storage;
    const current = fs.lstatSync(path);
    if (!intactDir(storage) || !current.isSocket() || !same(current, socket)) return false;
    const mode = current.mode & 0o7777;
    // Remove shared access, but never trust a socket again once it has been exposed.
    if (mode & 0o077) {
      storage.exposed = true;
      chmodSync(path, mode & 0o600);
    }
    if (storage.exposed) return false;
    // tmux may set owner execute on both attach and detach.
    if (hasClients && mode === 0o700) chmodSync(path, 0o600);
    else if (mode !== 0o600) return false;
    return true;
  } catch {
    return false;
  }
}

function missingSocket(path: string) {
  try {
    return fs.lstatSync(path, { throwIfNoEntry: false }) === undefined;
  } catch {
    return false;
  }
}

// Inspect only plain data. Reading a getter or proxy could run arbitrary code on the append path.
function record(value: unknown): value is Record<string, unknown> {
  return (
    typeof value === "object" &&
    value !== null &&
    !types.isProxy(value) &&
    Object.getPrototypeOf(value) === Object.prototype &&
    Reflect.ownKeys(value).every((key) => {
      const field = Object.getOwnPropertyDescriptor(value, key);
      return typeof key === "string" && field?.enumerable === true && "value" in field;
    })
  );
}

function format(row: unknown): string | undefined {
  const parts: string[] = [];
  const id = (value: unknown) => typeof value === "string" && /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,95}$/.test(value);
  const count = (value: unknown) => typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
  if (!record(row)) return;
  for (const [name, value] of Object.entries(row)) {
    switch (name) {
      case "role":
      case "model":
      case "phase":
      case "status":
      case "waitReason":
        if (!id(value)) return;
        break;
      case "tool":
        if (value !== null && !id(value)) return;
        break;
      case "sequence":
      case "elapsedMs":
      case "nextRetryMs":
        if (!count(value)) return;
        break;
      case "counters": {
        if (!record(value)) return;
        const counters = Object.entries(value);
        if (counters.length > 16) return;
        for (const [key, n] of counters) {
          if (!id(key) || !count(n)) return;
          parts.push(`${key}=${n}`);
        }
        continue;
      }
      default:
        return;
    }
    parts.push(`${name}=${value ?? "Unknown tool"}`);
  }
  return parts.join(" ").slice(0, VIEW_ROW_WIDTH) || undefined;
}

// Keep one bounded batch while the renderer is busy. A blank line marks an overflow.
function writer(feed: Socket) {
  const pending: string[] = [];
  let gap = false;
  let busy = false;
  function flush() {
    if (feed.destroyed) return;
    const batch = `${gap ? "\n" : ""}${pending.join("\n")}\n`;
    pending.length = 0;
    gap = false;
    feed.write(batch, () => {
      if (pending.length) flush();
      else busy = false;
    });
  }
  return (line: string) => {
    if (pending.length === VIEW_ROW_LIMIT) {
      pending.shift();
      gap = true;
    }
    pending.push(line);
    if (!busy) {
      busy = true;
      setImmediate(flush);
    }
  };
}

function running(pid: number) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code !== "ESRCH";
  }
}

// tmux binds its socket before it listens on it, so the file alone does not say that a client can connect.
async function listens(path: string, signal: AbortSignal) {
  const socket = connect(path);
  try {
    await once(socket, "connect", { signal });
    return true;
  } catch (error) {
    if (["ECONNREFUSED", "ENOENT"].includes((error as NodeJS.ErrnoException).code ?? "")) return false;
    throw error;
  } finally {
    socket.destroy();
  }
}

// A foreground server gives us a child we can wait for even if its socket is replaced.
function startServer(dir: string, path: string, failed: () => void) {
  const child = spawn("tmux", ["-D", "-f", "/dev/null", "-S", path], { cwd: dir, env, stdio: "ignore" });
  child.on("error", failed);
  const exited = new Promise<void>((resolve) => {
    child.once("close", () => {
      failed();
      resolve();
    });
  });
  let renderer: number | undefined;

  async function startPane(folder: Stats, signal: AbortSignal, listening: () => void) {
    let storage: Storage | undefined;
    while (!storage) {
      const socket = fs.lstatSync(path, { throwIfNoEntry: false });
      const found = socket && { dir, path, folder, socket };
      if (found && !safe(found)) throw new Error("bad socket");
      if (found && (await listens(path, signal))) storage = found;
      else {
        if (!child.pid || child.exitCode !== null || child.signalCode !== null) throw new Error("tmux failed");
        await delay(10, undefined, { signal });
      }
    }
    if (!safe(storage)) throw new Error("bad socket");
    listening();
    const identity = "#{pid} #{pane_pid}";
    function rememberPane(output: string) {
      const [pid, pane] = output.trim().split(" ").map(Number);
      if (pid !== child.pid || !pane || pane <= 1 || !Number.isSafeInteger(pane)) throw new Error("bad server");
      renderer = pane;
    }
    // -N prevents a second server from starting if the original exits.
    try {
      const result = await run(
        "tmux",
        [
          "-N",
          "-S",
          path,
          "new-session",
          "-d",
          "-P",
          "-F",
          identity,
          "-s",
          "view",
          "-x",
          String(VIEW_ROW_WIDTH),
          "-y",
          "24",
          process.execPath,
          join(import.meta.dirname, "renderer.ts"),
          ...settings,
        ],
        { cwd: dir, env, timeout },
      );
      rememberPane(result.stdout);
    } catch (error) {
      // A command timeout can lose the response after the server has created the pane.
      if (safe(storage)) {
        const { stdout } = await run("tmux", ["-N", "-S", path, "list-panes", "-t", "view", "-F", identity], {
          env,
          timeout,
        });
        rememberPane(stdout);
      }
      throw error;
    }
    return storage;
  }

  async function probe(signal: AbortSignal) {
    try {
      const { stdout } = await run("tmux", ["-N", "-S", path, "list-panes", "-t", "view", "-F", "#{pid}"], {
        env,
        timeout,
        signal,
        killSignal: "SIGKILL",
      });
      return stdout.trim() === String(child.pid);
    } catch {
      return false;
    }
  }

  async function stop() {
    // The pane normally exits on EOF and tmux reaps it. A suspended pane cannot read EOF.
    const force = setTimeout(() => {
      if (!renderer) child.kill();
      else if (child.exitCode === null && child.signalCode === null) {
        try {
          process.kill(renderer, "SIGKILL");
        } catch {
          // The pane may already have exited.
        }
      }
    }, 250);
    const deadline = setTimeout(() => child.kill("SIGKILL"), timeout);
    await exited;
    clearTimeout(force);
    clearTimeout(deadline);
    // The server can exit first. Only wait here: its pid may belong to another process by now, so never signal it.
    const limit = Date.now() + timeout;
    while (renderer && running(renderer) && Date.now() < limit) await delay(10);
  }
  return { startPane, stop, exited, probe };
}

async function launch(root: string, at: (step: Step) => void) {
  at("folder");
  const dir = mkdtempSync(join(root, "view-"));
  const folder = fs.lstatSync(dir);
  const path = join(dir, "tmux");
  const server = createServer();
  server.maxConnections = 1;
  let feed: Socket | undefined;
  let tmux: ReturnType<typeof startServer> | undefined;

  async function shutdown() {
    feed?.destroy();
    await tmux?.stop();
    const current = fs.lstatSync(dir, { throwIfNoEntry: false });
    if (current && same(current, folder)) rmSync(dir, { recursive: true, force: true });
  }

  try {
    if (!safeRoot(dir) || Buffer.byteLength(path) > 100) throw new Error("unsafe directory");
    const signal = AbortSignal.timeout(timeout);
    at("feed");
    const feedPath = join(dir, "feed");
    server.listen(feedPath);
    await once(server, "listening", { signal });
    chmodSync(feedPath, 0o600);
    const { promise: ready, resolve } = Promise.withResolvers<Socket | undefined>();
    const failed = () => resolve(undefined);
    server.on("error", failed);
    signal.addEventListener("abort", failed, { once: true });
    server.once("connection", (socket) => {
      feed = socket;
      socket.on("error", failed);
      socket.once("close", failed);
      socket.once("data", (bytes: Buffer) => resolve(bytes.toString() === "ready" ? socket : undefined));
    });
    at("server");
    tmux = startServer(dir, path, failed);
    // Finish collecting process identities even if the feed fails first.
    const storage = await tmux.startPane(folder, signal, () => at("session"));
    at("renderer");
    const stream = await ready;
    if (!stream || stream.destroyed || !safe(storage)) throw new Error("renderer failed");
    void tmux.exited.then(() => stream.destroy());
    return { storage, feed: stream, shutdown, probe: tmux.probe };
  } catch (error) {
    await shutdown();
    throw error;
  } finally {
    server.close();
  }
}

interface Session<T> {
  stopping?: Promise<void>;
  target: T;
  storage: Storage;
  write: (line: string) => void;
  watchers: Set<Viewer>;
  shutdown: () => Promise<void>;
  probe: (signal: AbortSignal) => Promise<boolean>;
  lost: AbortSignal;
}

export function tmuxAttachView<T, G>({
  root,
  authority,
}: {
  root: string;
  authority: ViewAuthority<T, G>;
}): AttachView<T, G> {
  if (!isAbsolute(root)) throw new TypeError("connector-attach-tmux: root must be an absolute path");
  const views = new Map<ViewHandle, Session<T>>();
  const closing = new WeakMap<ViewHandle, Session<T>>();
  const clients = new Map<Viewer, (reason: ViewerEnd) => void>();

  async function check(grant: G, target: T) {
    try {
      return (await Promise.race([authority.check(grant, target), delay(1000, false, { ref: false })])) === true;
    } catch {
      return false;
    }
  }

  async function start(target: T): Promise<AttachViewResult<ViewHandle>> {
    if (!safeRoot(root)) return unsafe();
    let step: Step | undefined;
    try {
      const snapshot = structuredClone(target);
      const { storage, feed, shutdown, probe } = await launch(root, (next) => {
        step = next;
      });
      const handle = Object.freeze({ id: randomUUID() });
      const loss = new AbortController();
      const session: Session<T> = {
        target: snapshot,
        storage,
        write: writer(feed),
        watchers: new Set(),
        shutdown,
        probe,
        lost: loss.signal,
      };
      views.set(handle, session);
      feed.on("close", () => {
        loss.abort();
        for (const viewer of session.watchers) clients.get(viewer)?.("lost");
      });
      return ok(handle);
    } catch {
      return unavailable(step && `viewer is unavailable: ${steps[step]}`);
    }
  }

  async function open(handle: ViewHandle, grant: G, terminal: ViewerTerminal): Promise<AttachViewResult<Viewer>> {
    const session = views.get(handle);
    if (!session) return unknownView();
    if (session.lost.aborted) return unavailable();
    const fd = terminal?.fd;
    const term = terminal?.term;
    if (
      !Number.isSafeInteger(fd) ||
      fd < 0 ||
      fd > 0x7fffffff ||
      !isatty(fd) ||
      typeof term !== "string" ||
      !/^(xterm|screen|tmux)(-256color)?$/.test(term)
    )
      return invalidTerminal();
    const tty = fstatSync(fd);
    let access: G;
    try {
      access = structuredClone(grant);
    } catch {
      return fail({ kind: "denied" });
    }
    if (!(await check(access, session.target))) return fail({ kind: "denied" });
    if (!views.has(handle)) return unknownView();
    if (!isatty(fd)) return invalidTerminal();
    const current = fstatSync(fd);
    if (current.dev !== tty.dev || current.ino !== tty.ino || current.rdev !== tty.rdev) return invalidTerminal();
    const { storage, watchers } = session;
    if (!safe(storage, watchers.size > 0)) return unsafe();
    let client: ChildProcess;
    try {
      client = spawn("tmux", ["-N", "-S", storage.path, "attach-session", "-r", "-t", "view"], {
        cwd: storage.dir,
        env: { ...env, TERM: term },
        stdio: [fd, fd, "ignore"],
      });
    } catch {
      return unavailable();
    }
    const { promise: ended, resolve } = Promise.withResolvers<ViewerEnd>();
    const viewer = Object.freeze({ ended });
    let ending: ViewerEnd | undefined;
    const waiting = new AbortController();
    const { signal } = waiting;
    let look: ChildProcess | undefined;
    // Any end of the viewer ends the wait at once. A look that hangs may ignore SIGTERM, which is all that a signal sends.
    const stopWaiting = () => {
      waiting.abort();
      look?.kill("SIGKILL");
    };
    let renewal: Promise<boolean> | undefined;
    let timer = setTimeout(renew, 500);
    const end = (reason: ViewerEnd) => {
      if (ending || !clients.has(viewer)) return;
      ending = reason;
      stopWaiting();
      clearTimeout(timer);
      client.kill();
      timer = setTimeout(() => client.kill("SIGKILL"), timeout);
    };
    watchers.add(viewer);
    clients.set(viewer, end);
    client.on("error", () => end("lost"));
    let attached = false;
    client.once("close", async () => {
      clearTimeout(timer);
      clients.delete(viewer);
      stopWaiting();
      try {
        const privateSocket = safe(storage, true);
        if (!attached || ending || session.lost.aborted) return;
        const deadline = performance.now() + timeout;
        // tmux can close clients and unlink its socket before Node sees the renderer or server exit.
        if (privateSocket ? !(await session.probe(session.lost)) : missingSocket(storage.path)) {
          await delay(Math.max(0, deadline - performance.now()), undefined, { signal: session.lost }).catch(() => {});
        }
        if (session.lost.aborted) return;
        const live = privateSocket && (await renewal) !== false;
        if (session.lost.aborted) return;
        if (!privateSocket || !safe(storage, true)) {
          ending = "revoked";
          for (const other of watchers) clients.get(other)?.("revoked");
        } else if (!live) ending = "revoked";
      } finally {
        watchers.delete(viewer);
        resolve(ending ?? (session.lost.aborted ? "lost" : "detached"));
      }
    });
    async function renew() {
      if (!session || ending || !clients.has(viewer)) return;
      renewal = check(access, session.target);
      const live = await renewal;
      if (!clients.has(viewer)) return;
      if (!live || !safe(storage, watchers.size > 0)) end("revoked");
      else if (!ending) timer = setTimeout(renew, 500);
    }
    // The client can start late, so only its end or the time limit of a tmux step ends the wait, not a count of looks.
    let late = false;
    const limit = setTimeout(() => {
      late = clients.has(viewer) && !ending;
      end("lost");
    }, timeout);
    try {
      while (!signal.aborted && safe(storage, true)) {
        const looking = run("tmux", ["-N", "-S", storage.path, "list-clients", "-F", "#{client_pid}"], { env });
        look = looking.child;
        const { stdout } = await looking;
        if (stdout.split("\n").includes(String(client.pid))) {
          clearTimeout(limit);
          // The grant may have been withdrawn since the last renewal.
          if (!(await check(access, session.target))) end("revoked");
          if (signal.aborted || !safe(storage, true)) break;
          attached = true;
          return ok(viewer);
        }
        await delay(10, undefined, { signal });
      }
    } catch {
      // The client must be reaped even if the server vanished during attach.
    }
    clearTimeout(limit);
    const gone = !ending && !clients.has(viewer);
    end("lost");
    const reason = await ended;
    if (late) return unavailable("the viewer's client did not attach in time");
    if (reason === "revoked") return fail({ kind: "denied" });
    if (reason === "stopped") return unknownView();
    return unavailable(gone ? "the viewer's client ended before it attached" : undefined);
  }

  return {
    capabilities: () => ({
      port: "attach-view",
      connector: "connector-attach-tmux",
      readOnly: true,
      workerInput: false,
    }),
    async health() {
      if (safeRoot(root)) {
        try {
          await run("tmux", ["-V"], { env, timeout });
          return { status: "ok" };
        } catch {}
      }
      return { status: "unavailable", reason: "viewer cannot start" };
    },
    start,
    open,
    append(handle, row) {
      const session = views.get(handle);
      if (!session) return unknownView();
      if (session.lost.aborted) return unavailable();
      const line = format(row);
      if (!line) return fail({ kind: "invalid_row" });
      session.write(line);
      return ok(undefined);
    },
    async close(viewer) {
      const end = clients.get(viewer);
      if (end) {
        end("closed");
        await viewer.ended;
      }
    },
    stop(handle) {
      const session = views.get(handle) ?? closing.get(handle);
      if (!session) return Promise.resolve();
      if (session.stopping) return session.stopping;
      views.delete(handle);
      closing.set(handle, session);
      for (const viewer of session.watchers) clients.get(viewer)?.("stopped");
      session.stopping = Promise.all([...session.watchers].map((viewer) => viewer.ended))
        .then(session.shutdown)
        .then(() => {
          closing.delete(handle);
        })
        .catch((error: unknown) => {
          delete session.stopping;
          throw error;
        });
      return session.stopping;
    },
  };
}
