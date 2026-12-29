import { lookup } from "node:dns/promises";
import { closeSync, constants, fstatSync, lstatSync, opendirSync, openSync, readSync } from "node:fs";
import { createServer, STATUS_CODES } from "node:http";
import { BlockList, connect } from "node:net";
import { networkInterfaces } from "node:os";
import { join } from "node:path";
import type { Duplex } from "node:stream";
import { isPublic } from "./addresses.ts";
import { greetingReader } from "./greeting.ts";
import { findRun, isHostName, type Run, readSettings, tokenDigest } from "./settings.ts";

/** What became of one connection. The first group answers in HTTP; the second can only close. */
const refusals = {
  no_run: 407,
  not_connect: 405,
  host_not_listed: 403,
  private_address: 403,
  name_not_found: 502,
  too_many: 503,
} as const;
type Refusal = keyof typeof refusals;
type Ending = Refusal | "done" | "wrong_greeting" | "unreachable" | "timed_out" | "broken" | "host_removed" | "stopped";

export type Entry =
  | { readonly host: string | null; readonly sent: number; readonly received: number; readonly answer: Ending }
  | { readonly settings: "applied" | "refused"; readonly runs: number; readonly closed: number; readonly ready?: true };

type Wire = Duplex & {
  readonly bytesRead: number;
  readonly bytesWritten: number;
  setTimeout(ms: number, callback?: () => void): unknown;
};

export interface ProxyOptions {
  /** Absolute path of a settings folder or a single settings file. */
  readonly settingsFile: string;
  readonly host: string;
  readonly port: number;
  readonly log: (entry: Entry) => void;
  /** Own addresses where no run can arrive. A connection to one is closed at once and takes no place. */
  readonly closedAddresses?: readonly string[];
  readonly resolve?: (host: string) => Promise<readonly string[]>;
  readonly dial?: (address: string) => Wire;
  /** How long a connection may take until it is open. */
  readonly openingMs?: number;
  readonly now?: () => number;
}

/**
 * checking → greeting → connecting → open, and from each of them → closed. Only `connecting` opens a connection to
 * the outside, and it is reached only with a listed host, a public address and a matching greeting.
 */
type Phase = "checking" | "greeting" | "connecting" | "open" | "closed";

interface Tunnel {
  readonly file: string;
  readonly digest: Buffer;
  readonly localAddress: string;
  readonly host: string;
  readonly close: (answer: Ending) => Promise<void>;
}

const maxPerRun = 256;
const maxConnections = 2048;
const maxWaiting = 32;
const maxSettingsBytes = 1024 * 1024;
const maxFiles = 64;
const idleMs = 300_000;
const pollMs = 500;
// Longer than one interval: a login that comes right after a poll must live to see the next one, even a slow one.
const waitMs = 2 * pollMs;
const utf8 = new TextDecoder("utf-8", { fatal: true });

/** Only the default file and `<uuid>.json` project files are read from a settings folder. */
const isProjectFile = (name: string) =>
  name === "settings.json" || /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.json$/.test(name);

type Document = { stamp: string; text: string };
type Snapshot = ReadonlyMap<string, Document | undefined> | undefined;

const settingsFiles = {
  open: (path: string, flags: number) => openSync(path, flags),
  measure: (fd: number) => fstatSync(fd, { bigint: true }),
  read: (fd: number, bytes: Buffer) => readSync(fd, bytes),
};
/** Reads one regular file without following links or blocking on pipes. Anything else fails closed. */
function readRegularFile(
  files: typeof settingsFiles,
  path: string,
  budget: { left: number },
  previous?: Document,
): Document | undefined {
  let fd: number;
  try {
    fd = files.open(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  } catch {
    return undefined;
  }
  try {
    const info = files.measure(fd);
    const size = Number(info.size);
    if (!info.isFile() || size > maxSettingsBytes) return undefined;
    budget.left -= size;
    if (budget.left < 0) return undefined;
    // Open even unchanged files to check access. A rename changes the inode, an edit changes the timestamps.
    const stamp = `${info.dev}/${info.ino}/${info.ctimeNs}/${info.mtimeNs}/${size}`;
    if (previous?.stamp === stamp) return previous;
    const bytes = Buffer.alloc(size + 1);
    if (files.read(fd, bytes) !== size) return undefined;
    return { stamp, text: utf8.decode(bytes.subarray(0, size)) };
  } catch {
    return undefined;
  } finally {
    closeSync(fd);
  }
}

function isFolder(path: string) {
  try {
    return lstatSync(path).isDirectory();
  } catch {
    return false;
  }
}

/** A partial scan could miss a conflicting grant. Leave room for one pending rename per project. */
function readSnapshot(io: typeof settingsFiles, path: string, folder: boolean, previous: Snapshot | null): Snapshot {
  const budget = { left: 4 * maxSettingsBytes };
  if (!folder) return new Map([[path, readRegularFile(io, path, budget, previous?.get(path))]]);
  if (!isFolder(path)) return undefined;
  try {
    const dir = opendirSync(path);
    const files = new Map<string, Document | undefined>();
    try {
      let count = 0;
      for (let entry = dir.readSync(); entry; entry = dir.readSync()) {
        if (++count > 2 * maxFiles) return undefined;
        const { name } = entry;
        if (!isProjectFile(name)) continue;
        if (files.size === maxFiles) return undefined;
        files.set(name, readRegularFile(io, join(path, name), budget, previous?.get(name)));
        if (budget.left < 0) return undefined;
      }
    } finally {
      dir.closeSync();
    }
    return files;
  } catch {
    return undefined;
  }
}

function sameSnapshot(a: Snapshot | null, b: Snapshot): boolean {
  if (!a || !b) return a === b;
  return a.size === b.size && [...a].every(([name, file]) => b.has(name) && b.get(name) === file);
}

const publicDns = async (host: string) => (await lookup(host, { all: true, family: 4 })).map(({ address }) => address);
const dialTls = (address: string) => connect({ host: address, port: 443 });

/**
 * Whether the caller is in the network of this address of ours. Linux takes a connection to any of its addresses on
 * every interface, so a container on another network can reach it, too, with a route and even a source of its own choice.
 * One that claims an address in this network gets no connection, because the replies go there.
 */
function sameNetwork(address: string, caller: string): boolean {
  const own = Object.values(networkInterfaces()).flatMap((all = []) => all.filter((each) => each.address === address));
  return own.some(({ cidr }) => {
    if (!cidr) return false;
    const network = new BlockList();
    network.addSubnet(address, Number(cidr.split("/")[1]));
    return network.check(caller);
  });
}

export function proxyHandlers(options: Omit<ProxyOptions, "host" | "port">, files?: Partial<typeof settingsFiles>) {
  const {
    settingsFile,
    log,
    resolve = publicDns,
    dial = dialTls,
    openingMs = 15_000,
    now = () => performance.now(),
  } = options;
  const io = { ...settingsFiles, ...files };
  const folder = isFolder(settingsFile);
  const tunnels = new Set<Tunnel>();
  /** Connections whose login the last snapshot doesn't have. The next one decides about them. */
  const undecided = new Set<() => void>();
  let previous: Snapshot | null = null;
  let runs: readonly Run[] = [];

  /** Takes over changed settings and closes what they no longer allow. Unreadable settings allow nothing. */
  function refresh() {
    const initial = previous === null;
    const next = readSnapshot(io, settingsFile, folder, previous);
    if (sameSnapshot(previous, next)) return;
    previous = next;
    let settings: "applied" | "refused" = next === undefined ? "refused" : "applied";
    const grants = new Map<string, Run | undefined>();
    for (const [file, document] of next ?? []) {
      try {
        for (const run of readSettings(document?.text ?? "", file)) {
          const key = `${run.proxyAddress}/${run.tokenSha256.toString("hex")}`;
          if (grants.has(key)) {
            settings = "refused";
            grants.set(key, undefined);
          } else grants.set(key, run);
        }
      } catch {
        settings = "refused";
      }
    }
    runs = [...grants.values()].filter((run) => run !== undefined);
    const removed = [...tunnels].filter(({ file, digest, localAddress, host }) => {
      const run = grants.get(`${localAddress}/${digest.toString("hex")}`);
      return run?.file !== file || !run.hosts.has(host);
    });
    const entry = {
      settings,
      runs: runs.length,
      closed: removed.length,
      ...(initial && settings === "applied" && { ready: true as const }),
    };
    // Logged only when every one of them is closed, so the line proves it.
    void Promise.all(removed.map((tunnel) => tunnel.close("host_removed"))).then(() => log(entry));
  }

  function decide() {
    for (const connection of undecided) connection();
  }

  function refuse(client: Duplex, host: string | null, answer: Refusal) {
    const status = refusals[answer];
    const login = status === 407 ? 'Proxy-Authenticate: Basic realm="run"\r\n' : "";
    client.on("error", () => client.destroy());
    client.end(
      `HTTP/1.1 ${status} ${STATUS_CODES[status]}\r\n${login}Content-Length: 0\r\nConnection: close\r\nX-Proxy-Answer: ${answer}\r\n\r\n`,
      () => client.destroy(),
    );
    log({ host, sent: 0, received: 0, answer });
  }

  async function open(client: Wire, head: Buffer, id: Omit<Tunnel, "close">) {
    const { host } = id;
    let phase: Phase = "checking";
    let upstream: Wire | undefined;
    const closed = Promise.withResolvers<void>();
    const end = (answer: Ending, answered = false) => {
      if (phase === "closed") return closed.promise;
      phase = "closed";
      clearTimeout(deadline);
      const sockets = [...(answered ? [] : [client]), ...(upstream ? [upstream] : [])];
      const ends = sockets.map(
        (socket) => new Promise<void>((done) => (socket.closed ? done() : socket.once("close", () => done()))),
      );
      for (const socket of sockets) socket.destroy();
      void Promise.all(ends).then(() => {
        tunnels.delete(tunnel);
        closed.resolve();
      });
      if (!answered) log({ host, sent: upstream?.bytesWritten ?? 0, received: upstream?.bytesRead ?? 0, answer });
      return closed.promise;
    };
    const refuseHere = (answer: Refusal) => {
      if (phase !== "checking") return;
      void end(answer, true);
      refuse(client, host, answer);
    };
    const deadline = setTimeout(() => void end("timed_out"), openingMs);
    const tunnel: Tunnel = { ...id, close: end };
    tunnels.add(tunnel);
    client.on("error", () => void end("broken"));
    client.on("close", () => void end(phase === "open" ? "done" : "broken"));

    let addresses: readonly string[] = [];
    try {
      addresses = await resolve(host);
    } catch {}
    const [address] = addresses;
    if (address === undefined) return refuseHere("name_not_found");
    // One private address among public ones is no reason to try the others.
    if (!addresses.every(isPublic)) return refuseHere("private_address");
    if (phase !== "checking") return;
    phase = "greeting";
    client.write("HTTP/1.1 200 Connection Established\r\n\r\n");

    const readGreeting = greetingReader();
    const listen = (chunk: Buffer) => {
      const seen = readGreeting(chunk);
      if (seen.status === "incomplete") return;
      client.off("data", listen);
      client.pause();
      if (seen.status === "refused" || seen.serverName !== host) return void end("wrong_greeting");
      phase = "connecting";
      const target = dial(address);
      upstream = target;
      target.on("error", () => void end(phase === "open" ? "broken" : "unreachable"));
      target.once("connect", () => {
        if (phase !== "connecting") return;
        phase = "open";
        clearTimeout(deadline);
        for (const socket of [client, target]) socket.setTimeout(idleMs, () => void end("timed_out"));
        target.write(seen.bytes);
        if (seen.rest.length) target.write(seen.rest);
        client.pipe(target);
        target.pipe(client);
      });
    };
    client.on("data", listen);
    if (head.length > 0) listen(head);
  }

  const connections = new Map<string, number>();
  function connection(socket: Duplex, address: string | undefined, caller: string | undefined) {
    if (!address || !caller || options.closedAddresses?.includes(address) || !sameNetwork(address, caller))
      return socket.destroy();
    const count = connections.get(address) ?? 0;
    if (count >= maxPerRun) {
      socket.pause();
      return refuse(socket, null, "too_many");
    }
    connections.set(address, count + 1);
    socket.once("close", () => {
      const remaining = (connections.get(address) ?? 1) - 1;
      if (remaining === 0) connections.delete(address);
      else connections.set(address, remaining);
    });
  }
  function tunnel(
    client: Wire,
    localAddress: string | undefined,
    url: string | undefined,
    authorization: string | undefined,
    head: Buffer,
  ) {
    client.setTimeout(0);

    const [, name = "", port] = /^([^:]+):(\d+)$/.exec(url?.toLowerCase() ?? "") ?? [];
    const host = isHostName(name) ? name : null;
    const digest = tokenDigest(authorization);
    if (!digest || localAddress === undefined) return refuse(client, host, "no_run");
    const answer = (run: Run | undefined) => {
      if (!run) return refuse(client, host, "no_run");
      if (host === null || port !== "443" || !run.hosts.has(host)) return refuse(client, host, "host_not_listed");
      void open(client, head, { file: run.file, digest, localAddress, host });
    };
    const run = findRun(runs, digest, localAddress);
    if (run || undecided.size >= maxWaiting) return answer(run);

    // A new run may connect just before the poll reads its file. Never scan on a client's behalf.
    const deadline = now() + waitMs;
    const check = () => finish(findRun(runs, digest, localAddress));
    const cancel = () => finish(undefined);
    const finish = (found: Run | undefined) => {
      undecided.delete(check);
      clearTimeout(timer);
      client.off("close", cancel);
      if (client.destroyed) return log({ host, sent: 0, received: 0, answer: "broken" });
      // A synchronous scan can finish after the deadline but before the timer fires.
      answer(now() < deadline ? found : undefined);
    };
    const timer = setTimeout(cancel, waitMs);
    client.on("error", () => client.destroy());
    client.once("close", cancel);
    undecided.add(check);
  }
  function poll() {
    refresh();
    decide();
  }

  return {
    connection,
    tunnel,
    notConnect: (client: Duplex) => refuse(client, null, "not_connect"),
    refresh,
    poll,
    startPolling() {
      const timer = setInterval(poll, pollMs);
      return () => clearInterval(timer);
    },
    decide,
    async close() {
      await Promise.all([...tunnels].map((tunnel) => tunnel.close("stopped")));
    },
  };
}

export async function startProxy(options: ProxyOptions) {
  const handlers = proxyHandlers(options);
  const server = createServer(
    { connectionsCheckingInterval: 1_000, headersTimeout: 5_000, maxHeaderSize: 4096 },
    (request) => handlers.notConnect(request.socket),
  );
  server.maxConnections = maxConnections;
  server.setTimeout(5_000); // Also close sockets that never send a first byte.

  server.on("connection", (socket) => handlers.connection(socket, socket.localAddress, socket.remoteAddress));
  server.on("clientError", (_error, socket) => socket.destroy());
  server.on("connect", (request, _duplex, head) =>
    handlers.tunnel(
      request.socket,
      request.socket.localAddress,
      request.url,
      request.headers["proxy-authorization"],
      head,
    ),
  );
  const listening = Promise.withResolvers<void>();
  server.once("error", listening.reject);
  server.listen(options.port, options.host, listening.resolve);
  await listening.promise;
  handlers.refresh();
  const stopPolling = handlers.startPolling();
  return {
    address: () => server.address(),
    async stop() {
      stopPolling();
      handlers.decide();
      server.close();
      server.closeAllConnections();
      await handlers.close();
    },
  };
}
