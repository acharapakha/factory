import { lookup } from "node:dns/promises";
import { closeSync, constants, fstatSync, lstatSync, openSync, readdirSync, readFileSync } from "node:fs";
import { createServer, STATUS_CODES } from "node:http";
import { connect, type Socket } from "node:net";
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
  | { readonly settings: "applied" | "refused"; readonly runs: number; readonly closed: number };

export interface ProxyOptions {
  /** Absolute path of a settings folder or a single settings file. */
  readonly settingsFile: string;
  readonly host: string;
  readonly port: number;
  readonly log: (entry: Entry) => void;
  readonly resolve?: (host: string) => Promise<readonly string[]>;
  readonly dial?: (address: string) => Socket;
  /** How long a connection may take until it is open. */
  readonly openingMs?: number;
}

/**
 * checking → greeting → connecting → open, and from each of them → closed. Only `connecting` opens a connection to
 * the outside, and it is reached only with a listed host, a public address and a matching greeting.
 */
type Phase = "checking" | "greeting" | "connecting" | "open" | "closed";

interface Tunnel {
  readonly digest: Buffer;
  readonly localAddress: string;
  readonly host: string;
  readonly close: (answer: Ending) => Promise<void>;
}

const maxPerRun = 256;
const maxConnections = 2048;
const maxSettingsBytes = 1024 * 1024;
const idleMs = 300_000;
const pollMs = 500;
const utf8 = new TextDecoder("utf-8", { fatal: true });

/** Only the default file and `<uuid>.json` project files are read from a settings folder. */
const isProjectFile = (name: string) =>
  name === "settings.json" || /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.json$/.test(name);

type Snapshot = readonly (readonly [string, string | undefined])[] | undefined;

/** Reads one regular file without following links or blocking on pipes. Anything else fails closed. */
function readRegularFile(path: string): string | undefined {
  let fd: number;
  try {
    fd = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  } catch {
    return undefined;
  }
  try {
    const info = fstatSync(fd);
    if (!info.isFile() || info.size > maxSettingsBytes) return undefined;
    const bytes = readFileSync(fd);
    if (bytes.length > maxSettingsBytes) return undefined;
    return utf8.decode(bytes);
  } catch {
    return undefined;
  } finally {
    closeSync(fd);
  }
}

/** Reads either a settings folder (its project files only) or a single settings file, never following links. */
function readSnapshot(path: string): Snapshot {
  let info: ReturnType<typeof lstatSync>;
  try {
    info = lstatSync(path);
  } catch {
    return undefined;
  }
  if (info.isFile()) return [[path, readRegularFile(path)]];
  if (!info.isDirectory()) return undefined;
  try {
    return readdirSync(path)
      .filter(isProjectFile)
      .sort()
      .map((name) => [name, readRegularFile(join(path, name))] as const);
  } catch {
    return undefined;
  }
}

function sameSnapshot(a: Snapshot | null, b: Snapshot): boolean {
  if (a === null) return false;
  if (a === undefined || b === undefined) return a === b;
  return a.length === b.length && a.every(([name, text], i) => name === b[i]?.[0] && text === b[i]?.[1]);
}

const publicDns = async (host: string) => (await lookup(host, { all: true, family: 4 })).map(({ address }) => address);
const dialTls = (address: string) => connect({ host: address, port: 443 });

export async function startProxy(options: ProxyOptions) {
  const { settingsFile, log, resolve = publicDns, dial = dialTls, openingMs = 15_000 } = options;
  const tunnels = new Set<Tunnel>();
  let previous: Snapshot | null = null;
  let runs: readonly Run[] = [];

  /** Takes over changed settings and closes what they no longer allow. Unreadable settings allow nothing. */
  function refresh() {
    const next = readSnapshot(settingsFile);
    if (sameSnapshot(previous, next)) return;
    previous = next;
    let settings: "applied" | "refused" = next === undefined ? "refused" : "applied";
    runs = (next ?? []).flatMap(([, text]) => {
      if (text === undefined) {
        settings = "refused";
        return [];
      }
      try {
        return readSettings(text);
      } catch {
        settings = "refused";
        return [];
      }
    });
    const removed = [...tunnels].filter(
      ({ digest, localAddress, host }) => !findRun(runs, digest, localAddress)?.hosts.has(host),
    );
    const entry = { settings, runs: runs.length, closed: removed.length };
    // Logged only when every one of them is closed, so the line proves it.
    void Promise.all(removed.map((tunnel) => tunnel.close("host_removed"))).then(() => log(entry));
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

  async function open(client: Socket, head: Buffer, id: Pick<Tunnel, "digest" | "localAddress" | "host">) {
    const { host } = id;
    let phase: Phase = "checking";
    let upstream: Socket | undefined;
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

  const server = createServer(
    { connectionsCheckingInterval: 1_000, headersTimeout: 5_000, maxHeaderSize: 4096 },
    (request) => refuse(request.socket, null, "not_connect"),
  );
  server.maxConnections = maxConnections;
  server.setTimeout(5_000); // Also close sockets that never send a first byte.
  const connections = new Map<string, number>();
  server.on("connection", (socket) => {
    const address = socket.localAddress;
    if (!address) return socket.destroy();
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
  });
  server.on("clientError", (_error, socket) => socket.destroy());
  server.on("connect", (request, _duplex, head) => {
    const client = request.socket;
    client.setTimeout(0);
    const { localAddress } = client;
    refresh();
    const [, name = "", port] = /^([^:]+):(\d+)$/.exec(request.url?.toLowerCase() ?? "") ?? [];
    const host = isHostName(name) ? name : null;
    const digest = tokenDigest(request.headers["proxy-authorization"]);
    if (!digest || localAddress === undefined) return refuse(client, host, "no_run");
    const run = findRun(runs, digest, localAddress);
    if (!run) return refuse(client, host, "no_run");
    if (host === null || port !== "443" || !run.hosts.has(host)) return refuse(client, host, "host_not_listed");
    void open(client, head, { digest, localAddress, host });
  });

  refresh();
  const poll = setInterval(refresh, pollMs);
  const listening = Promise.withResolvers<void>();
  server.once("error", listening.reject);
  server.listen(options.port, options.host, listening.resolve);
  try {
    await listening.promise;
  } catch (error) {
    clearInterval(poll);
    throw error;
  }
  return {
    address: () => server.address(),
    async stop() {
      clearInterval(poll);
      server.close();
      server.closeAllConnections();
      await Promise.all([...tunnels].map((tunnel) => tunnel.close("stopped")));
    },
  };
}
