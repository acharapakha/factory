import { type ChildProcess, execFile, spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { chmodSync, fstatSync, lstatSync, mkdtempSync, realpathSync, rmSync, type Stats } from "node:fs";
import { createServer, type Socket } from "node:net";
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
const unavailable = () => fail({ kind: "unavailable", reason: "viewer is unavailable" });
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
  ["set-option", "-g", "status", "off"],
  ["set-option", "-g", "mouse", "off"],
  ["set-option", "-s", "set-clipboard", "off"],
  ["set-option", "-g", "remain-on-exit", "off"],
  ["unbind-key", "-a"],
  ["unbind-key", "-an"],
].flatMap((command) => [";", ...command]);
const uid = process.geteuid?.();

function safeRoot(root: string): boolean {
  try {
    if (realpathSync(root) !== root) return false;
    const dir = lstatSync(root);
    if (!dir.isDirectory() || dir.uid !== uid || (dir.mode & 0o7777) !== 0o700) return false;
    for (let path = dirname(root); ; path = dirname(path)) {
      const parent = lstatSync(path);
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
}

function safe(storage: Storage, attaching = false) {
  try {
    const { dir, path, folder, socket } = storage;
    const current = lstatSync(path);
    const mode = current.mode & 0o7777;
    return (
      safeRoot(dirname(dir)) &&
      safeRoot(dir) &&
      same(lstatSync(dir), folder) &&
      current.isSocket() &&
      same(current, socket) &&
      (mode === 0o600 || (attaching && mode === 0o700))
    );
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

async function launch(root: string) {
  const dir = mkdtempSync(join(root, "view-"));
  const path = join(dir, "tmux");
  const server = createServer();
  server.maxConnections = 1;
  let feed: Socket | undefined;
  const timer = setTimeout(() => server.emit("error", new Error("timeout")), timeout);
  try {
    const folder = lstatSync(dir);
    if (!safeRoot(dir) || Buffer.byteLength(path) > 100) throw new Error("unsafe directory");
    const ready = new Promise<Socket>((resolve, reject) => {
      server.on("error", reject);
      server.once("connection", (socket) => {
        feed = socket;
        socket.on("error", reject);
        socket.once("data", (bytes: Buffer) =>
          bytes.toString() === "ready" ? resolve(socket) : reject(new Error("renderer failed")),
        );
      });
      server.listen(join(dir, "feed"));
    });
    const [stream] = await Promise.all([
      ready,
      run(
        "tmux",
        [
          "-f",
          "/dev/null",
          "-S",
          path,
          "new-session",
          "-d",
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
      ),
    ]);
    const socket = lstatSync(path);
    if (!socket.isSocket() || socket.uid !== uid) throw new Error("bad socket");
    chmodSync(path, 0o600);
    const storage = { dir, path, folder, socket };
    if (!safe(storage) || stream.destroyed) throw new Error("bad socket");
    return { storage, feed: stream };
  } catch (error) {
    feed?.destroy();
    rmSync(dir, { recursive: true, force: true });
    throw error;
  } finally {
    clearTimeout(timer);
    server.close();
  }
}

interface Session<T> {
  target: T;
  storage: Storage;
  feed: Socket;
  write: (line: string) => void;
  watchers: Set<Viewer>;
  attaching: number;
  lost: boolean;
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
  const stopping = new WeakMap<ViewHandle, Promise<void>>();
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
    try {
      const snapshot = structuredClone(target);
      const { storage, feed } = await launch(root);
      const handle = Object.freeze({ id: randomUUID() });
      const session: Session<T> = {
        target: snapshot,
        storage,
        feed,
        write: writer(feed),
        watchers: new Set(),
        attaching: 0,
        lost: false,
      };
      views.set(handle, session);
      feed.on("close", () => {
        session.lost = true;
        for (const viewer of session.watchers) clients.get(viewer)?.("lost");
      });
      return ok(handle);
    } catch {
      return unavailable();
    }
  }

  async function open(handle: ViewHandle, grant: G, terminal: ViewerTerminal): Promise<AttachViewResult<Viewer>> {
    const session = views.get(handle);
    if (!session) return unknownView();
    if (session.lost) return unavailable();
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
    if (!safe(storage, session.attaching > 0)) return unsafe();
    let client: ChildProcess;
    try {
      client = spawn("tmux", ["-S", storage.path, "attach-session", "-r", "-t", "view"], {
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
    let timer: NodeJS.Timeout | undefined;
    const end = (reason: ViewerEnd) => {
      if (ending) return;
      ending = reason;
      clearTimeout(timer);
      client.kill();
      timer = setTimeout(() => client.kill("SIGKILL"), timeout);
    };
    watchers.add(viewer);
    clients.set(viewer, end);
    client.on("error", () => end("lost"));
    client.once("close", async () => {
      clearTimeout(timer);
      watchers.delete(viewer);
      clients.delete(viewer);
      // tmux can close the client before the renderer connection ends.
      if (!ending && !session.lost) {
        try {
          if (!safe(storage, session.attaching > 0)) session.lost = true;
          else await run("tmux", ["-S", storage.path, "has-session", "-t", "view"], { env, timeout });
        } catch {
          session.lost = true;
        }
      }
      resolve(ending ?? (session.lost ? "lost" : "detached"));
    });
    async function renew() {
      if (!session || ending || !clients.has(viewer)) return;
      const live = await check(access, session.target);
      if (!clients.has(viewer)) return;
      if (!live || !safe(session.storage, session.attaching > 0)) end("revoked");
      else if (!ending) timer = setTimeout(renew, 500);
    }
    // A concurrent open or renewal can observe tmux's temporary owner execute bit.
    session.attaching++;
    try {
      for (let attempt = 0; attempt < 20; attempt++) {
        if (!safe(storage, true) || ending) break;
        const { stdout } = await run("tmux", ["-S", storage.path, "list-clients", "-F", "#{client_pid}"], {
          env,
          timeout,
        });
        if (!ending && clients.has(viewer) && stdout.split("\n").includes(String(client.pid)) && safe(storage, true)) {
          // tmux marks an attached socket with the user execute bit.
          chmodSync(storage.path, 0o600);
          timer = setTimeout(renew, 500);
          return ok(viewer);
        }
        await delay(10);
      }
    } catch {
      // The client must be reaped even if the server vanished during attach.
    } finally {
      session.attaching--;
    }
    end("lost");
    await ended;
    return unavailable();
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
      if (session.lost) return unavailable();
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
    async stop(handle) {
      const session = views.get(handle);
      if (!session) return stopping.get(handle);
      views.delete(handle);
      for (const viewer of session.watchers) clients.get(viewer)?.("stopped");
      const done = Promise.all([...session.watchers].map((viewer) => viewer.ended)).then(() => {
        // Closing the feed exits the only pane and its server, even if the socket path was swapped.
        session.feed.destroy();
        const { dir, folder } = session.storage;
        const current = lstatSync(dir, { throwIfNoEntry: false });
        if (current && same(current, folder)) rmSync(dir, { recursive: true, force: true });
      });
      stopping.set(handle, done);
      return done;
    },
  };
}
