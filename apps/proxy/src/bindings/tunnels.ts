import { lookup } from "node:dns/promises";
import { closeSync, constants, fstatSync, lstatSync, opendirSync, openSync, readSync } from "node:fs";
import { createServer, type IncomingHttpHeaders, type OutgoingHttpHeaders, request } from "node:http";
import { BlockList, connect, isIP } from "node:net";
import { type NetworkInterfaceInfo, networkInterfaces } from "node:os";
import { join } from "node:path";
import type { Duplex } from "node:stream";
import { isPrivateNetwork, isPublic } from "./addresses.ts";
import { greetingReader } from "./greeting.ts";
import { type Download, forwardNpm, type NpmRegistry, npmHost, npmPath } from "./npm.ts";
import { findRun, isHostName, type Run, readSettings, tokenDigest } from "./settings.ts";

/** What became of one connection. The first group answers in HTTP; the second can only close. */
const refusals = {
  no_run: 407,
  not_connect: 405,
  host_not_listed: 403,
  private_address: 403,
  name_not_found: 502,
  registry_unavailable: 502,
  too_many: 503,
} as const;
type Refusal = keyof typeof refusals;
type Ending = Refusal | "done" | "wrong_greeting" | "unreachable" | "timed_out" | "broken" | "host_removed" | "stopped";

export type Entry =
  | { readonly host: string | null; readonly sent: number; readonly received: number; readonly answer: Ending }
  | {
      readonly settings: "applied" | "refused";
      readonly runs: number;
      readonly closed: number;
      readonly ready?: true;
      readonly port?: number;
    };

type Wire = Duplex & {
  readonly bytesRead: number;
  readonly bytesWritten: number;
  setTimeout(ms: number, callback?: () => void): unknown;
};

export interface ProxyOptions {
  /** Absolute path of a settings folder or a single settings file. */
  readonly settingsFile: string;
  readonly npmCredentials?: string;
  readonly host: string;
  readonly port: number;
  readonly log: (entry: Entry) => void;
  /** Own addresses where no run can arrive. A connection to one is closed at once and takes no place. */
  readonly closedAddresses?: readonly string[];
  /** On the host, even a public address can lead back to this computer. */
  readonly ownAddresses?: () => readonly string[];
  readonly resolve?: (host: string) => Promise<readonly string[]>;
  readonly dial?: (address: string, port: 80 | 443) => Wire;
  /** How long a connection may take until it is open. */
  readonly openingMs?: number;
  readonly now?: () => number;
}

/** Only CONNECT needs a greeting. Both paths check the name and all addresses before connecting. */
type Phase = "checking" | "greeting" | "connecting" | "open" | "closed";

interface Tunnel {
  readonly run: Run;
  readonly host: string;
  readonly plain: boolean;
  readonly registry?: NpmRegistry;
  readonly close: (answer: Ending) => Promise<void>;
}

const maxPerRun = 256;
const maxConnections = 2048;
const maxWaiting = 32;
const maxNpmActive = 8;
const maxNpmWaiting = 64;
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

const allowsHost = ({ hosts }: Run, host: string) => hosts === "any" || hosts.has(host);
const publicDns = async (host: string) => (await lookup(host, { all: true, family: 4 })).map(({ address }) => address);
const dialAddress = (address: string, port: number) => connect({ host: address, port });
const grantKey = (run: Run) => `${run.proxyAddress}/${run.tokenSha256.toString("hex")}`;
const runKey = (run: Run) => `${run.file}/${grantKey(run)}`;
const refusalHost = "refused.proxy.invalid";

type NpmRequest = { download: Download; registry: NpmRegistry; credential: string };

interface Plain {
  readonly method: string;
  readonly headers: IncomingHttpHeaders;
  readonly forward: (target: Wire, path: string, headers: OutgoingHttpHeaders, npm?: NpmRequest) => void;
}

const hopHeaders = [
  "connection",
  "keep-alive",
  "proxy-authenticate",
  "proxy-authentication-info",
  "proxy-authorization",
  "proxy-connection",
  "te",
  "trailer",
  "transfer-encoding",
  "upgrade",
];

function endToEnd(headers: IncomingHttpHeaders): OutgoingHttpHeaders {
  const omit = new Set(hopHeaders);
  for (const field of [headers.connection, headers["proxy-connection"]]) {
    for (const name of String(field ?? "").split(",")) omit.add(name.trim().toLowerCase());
  }
  return Object.fromEntries(Object.entries(headers).filter(([name]) => !omit.has(name.toLowerCase())));
}

function inSubnet({ address, family, cidr }: NetworkInterfaceInfo, peer: string) {
  if (family !== "IPv4" || !cidr) return false;
  const network = new BlockList();
  network.addSubnet(address, Number(cidr.split("/")[1]));
  return network.check(peer);
}

/**
 * Whether the caller is in the network of this address of ours. Linux takes a connection to any of its addresses on
 * every interface, so a container on another network can reach it, too, with a route and even a source of its own choice.
 * One that claims an address in this network gets no connection, because the replies go there.
 */
function sameNetwork(address: string, caller: string): boolean {
  const own = Object.values(networkInterfaces()).flatMap((all = []) => all.filter((each) => each.address === address));
  return own.some((entry) => inSubnet(entry, caller));
}

export function proxyHandlers(options: Omit<ProxyOptions, "host" | "port">, files?: Partial<typeof settingsFiles>) {
  const {
    settingsFile,
    log,
    resolve = publicDns,
    dial = dialAddress,
    openingMs = 15_000,
    now = () => performance.now(),
  } = options;
  const io = { ...settingsFiles, ...files };
  const folder = isFolder(settingsFile);
  const tunnels = new Set<Tunnel>();
  /** Download slots pass to waiting requests in arrival order after both sockets close. */
  const npmWaiting = new Set<() => void>();
  let npmActive = 0;
  /** Connections whose login the last snapshot doesn't have. The next one decides about them. */
  const undecided = new Set<() => void>();
  let previous: Snapshot | null = null;
  let runs: readonly Run[] = [];
  let history = new Map<string, string[]>();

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
          const key = grantKey(run);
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
    history = new Map(runs.map((run) => [runKey(run), history.get(runKey(run)) ?? []]));
    const removed = [...tunnels].filter(({ run, host, plain, registry }) => {
      const current = grants.get(grantKey(run));
      if (current?.file !== run.file) return true;
      if (!registry) return plain ? current.hosts !== "any" : !allowsHost(current, host);
      return (
        current.npmRegistry?.url !== registry.url ||
        current.npmRegistry.credential !== registry.credential ||
        current.npmRegistry.privateNetwork !== registry.privateNetwork
      );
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

  function reply(client: Duplex, status: number, reason: string, body: string, answer?: Refusal) {
    const login = status === 407 ? 'Proxy-Authenticate: Basic realm="run"\r\n' : "";
    const result = answer ? `X-Proxy-Answer: ${answer}\r\n` : "";
    const headers = `Content-Type: text/plain\r\nContent-Length: ${Buffer.byteLength(body)}\r\nCache-Control: no-store\r\n`;
    client.on("error", () => client.destroy());
    client.end(`HTTP/1.1 ${status} ${reason}\r\n${login}${result}${headers}Connection: close\r\n\r\n${body}`, () =>
      client.destroy(),
    );
  }

  function remember(run: Run, line: string) {
    const lines = history.get(runKey(run));
    if (!lines) return;
    lines.push(line);
    if (lines.length > 20) lines.shift();
  }

  function refuse(client: Duplex, host: string | null, answer: Refusal, run?: Run, plain = false, address = "") {
    const status = refusals[answer];
    const ip = isIP(address) && !address.includes("%") ? ` ${address}` : "";
    const why = {
      host_not_listed: "Host not listed",
      private_address: ip ? `Refused private address${ip}` : "Refused invalid address",
      name_not_found: "Name not found",
      registry_unavailable: "Check the npm registry URL, network and credential in the owner settings",
      no_run: "Proxy Authentication Required",
      not_connect: "Method Not Allowed",
      too_many:
        host === npmHost ? "The npm download queue is full. Reduce npm maxsockets and retry." : "Too many connections",
    };
    let reason = why[answer];
    if (answer === "host_not_listed") {
      if (!host) reason = ip ? `Refused IP literal${ip}` : "Refused invalid host or URL";
      else if (host === refusalHost) reason = "Refused reserved name";
      else if (run && allowsHost(run, host)) reason = "Refused port";
    }
    if (host) reason += ` for ${host}`;
    const line = `${status} ${reason}\n`;
    if (run) remember(run, line);
    reply(client, status, reason, plain ? line : "", answer);
    log({ host, sent: 0, received: 0, answer });
  }

  async function open(
    client: Wire,
    run: Run,
    host: string,
    start: Buffer | ((target: Wire) => void),
    registry?: NpmRegistry,
  ) {
    const plain = typeof start === "function";
    let phase: Phase = "checking";
    let upstream: Wire | undefined;
    let waiting: (() => void) | undefined;
    let activeNpm = false;
    const closed = Promise.withResolvers<void>();
    const end = (answer: Ending, answered = false) => {
      if (phase === "closed") return closed.promise;
      phase = "closed";
      clearTimeout(deadline);
      if (waiting) npmWaiting.delete(waiting);
      const sockets = [...(answered ? [] : [client]), ...(upstream ? [upstream] : [])];
      const ends = sockets.map(
        (socket) => new Promise<void>((done) => (socket.closed ? done() : socket.once("close", () => done()))),
      );
      for (const socket of sockets) socket.destroy();
      void Promise.all(ends).then(() => {
        tunnels.delete(tunnel);
        if (activeNpm) {
          npmActive--;
          npmWaiting.values().next().value?.();
        }
        closed.resolve();
      });
      if (!answered) log({ host, sent: upstream?.bytesWritten ?? 0, received: upstream?.bytesRead ?? 0, answer });
      return closed.promise;
    };
    const refuseHere = (answer: Refusal, address?: string) => {
      if (phase !== "checking") return;
      void end(answer, true);
      refuse(client, host, answer, run, plain, address);
    };
    const timeOut = () => void end("timed_out");
    let deadline = setTimeout(timeOut, openingMs);
    const tunnel: Tunnel = { run, host, plain, ...(registry && { registry }), close: end };
    tunnels.add(tunnel);
    client.on("error", () => void end("broken"));
    client.on("close", () => void end(phase === "open" ? "done" : "broken"));

    if (registry) {
      if (npmActive >= maxNpmActive) {
        clearTimeout(deadline);
        deadline = setTimeout(timeOut, idleMs);
        const admitted = Promise.withResolvers<boolean>();
        waiting = () => {
          if (waiting) npmWaiting.delete(waiting);
          waiting = undefined;
          activeNpm = true;
          npmActive++;
          admitted.resolve(true);
        };
        npmWaiting.add(waiting);
        if (!(await Promise.race([admitted.promise, closed.promise.then(() => false)])) || phase !== "checking") return;
        clearTimeout(deadline);
        deadline = setTimeout(timeOut, openingMs);
      } else {
        activeNpm = true;
        npmActive++;
      }
    }

    let addresses: readonly string[];
    let own: readonly string[] | undefined;
    try {
      addresses = await resolve(registry ? new URL(registry.url).hostname : host);
      own = options.ownAddresses?.();
    } catch {
      return refuseHere("name_not_found");
    }
    const [address] = addresses;
    if (address === undefined) return refuseHere("name_not_found");
    // All DNS answers have to fit the same grant.
    const interfaces = registry?.privateNetwork ? Object.values(networkInterfaces()).flat() : [];
    const refused = addresses.find((ip) => {
      if (own?.includes(ip)) return true;
      if (!registry?.privateNetwork) return !isPublic(ip);
      return (
        !isPrivateNetwork(ip) ||
        interfaces.some(
          (entry) =>
            entry &&
            (entry.address === ip || (!options.closedAddresses?.includes(entry.address) && inSubnet(entry, ip))),
        )
      );
    });
    if (refused !== undefined)
      return registry ? refuseHere("registry_unavailable") : refuseHere("private_address", refused);
    if (phase !== "checking") return;
    const dialChecked = (forward: (target: Wire) => void) => {
      phase = "connecting";
      const target = dial(address, plain && !registry ? 80 : 443);
      upstream = target;
      target.on("error", () => void end(phase === "open" ? "broken" : "unreachable"));
      target.once("connect", () => {
        if (phase !== "connecting") return;
        phase = "open";
        clearTimeout(deadline);
        for (const socket of [client, target]) socket.setTimeout(idleMs, () => void end("timed_out"));
        forward(target);
      });
    };
    if (plain) return dialChecked(start);
    phase = "greeting";
    client.write("HTTP/1.1 200 Connection Established\r\n\r\n");

    const readGreeting = greetingReader();
    const listen = (chunk: Buffer) => {
      const seen = readGreeting(chunk);
      if (seen.status === "incomplete") return;
      client.off("data", listen);
      client.pause();
      if (seen.status === "refused" || seen.serverName !== host) {
        remember(run, `Refused TLS greeting for ${host}\n`);
        return void end("wrong_greeting");
      }
      dialChecked((target) => {
        target.write(seen.bytes);
        if (seen.rest.length) target.write(seen.rest);
        client.pipe(target);
        target.pipe(client);
      });
    };
    client.on("data", listen);
    if (start.length > 0) listen(start);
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
  function handle(
    client: Wire,
    localAddress: string | undefined,
    url: string | undefined,
    authorization: string | undefined,
    start: Buffer | Plain,
  ) {
    client.setTimeout(0);

    const plain = !Buffer.isBuffer(start);
    // Validate the authority as written, before a URL parser can normalize an address or credentials.
    const pattern = plain
      ? /^http:\/\/(\[[\da-f:.]+\]|[^:/?#]+)(?::(\d+))?([/?][^#\s]*)?$/i
      : /^(\[[\da-f:.]+\]|[^:]+):(\d+)$/i;
    const [, raw = "", port, suffix = ""] = pattern.exec(url ?? "") ?? [];
    const name = raw.toLowerCase();
    const host = isHostName(name) ? name : null;
    const digest = tokenDigest(authorization);
    if (!digest || localAddress === undefined)
      return refuse(client, host, plain && !raw ? "not_connect" : "no_run", undefined, plain);
    const answer = (run: Run | undefined) => {
      if (!run) return refuse(client, host, "no_run", undefined, plain);
      const path = suffix.startsWith("/") ? suffix : `/${suffix}`;
      const httpPort = port === undefined || port === "80";
      if (plain && host === refusalHost && start.method === "GET" && httpPort && path === "/") {
        const body = history.get(runKey(run))?.splice(0).join("") ?? "";
        reply(client, 200, "OK", body);
        return log({ host, sent: 0, received: 0, answer: "done" });
      }
      if (host === npmHost) {
        const registry = run.npmRegistry;
        if (!plain || !httpPort || !registry) return refuse(client, host, "host_not_listed", run, plain);
        const download = npmPath(path);
        if (
          !download ||
          start.method !== "GET" ||
          start.headers["transfer-encoding"] ||
          (start.headers["content-length"] !== undefined && start.headers["content-length"] !== "0")
        )
          return refuse(client, host, "not_connect", run, true);
        if (npmWaiting.size >= maxNpmWaiting) return refuse(client, host, "too_many", run, true);
        const folder = options.npmCredentials;
        const credential =
          folder && isFolder(folder)
            ? readRegularFile(io, join(folder, registry.credential), { left: 4097 })?.text.trim()
            : undefined;
        if (!credential || !/^[a-zA-Z0-9._~+/=-]{8,4096}$/.test(credential))
          return refuse(client, host, "registry_unavailable", run, true);
        return void open(
          client,
          run,
          host,
          (target) => start.forward(target, path, {}, { download, registry, credential }),
          registry,
        );
      }
      if (plain && run.hosts !== "any") return refuse(client, host, "not_connect", run, true);
      if (host === null || host === refusalHost || (plain ? !httpPort : port !== "443") || !allowsHost(run, host))
        return refuse(client, host, "host_not_listed", run, plain, name.replace(/^\[|\]$/g, ""));
      if (!plain) return void open(client, run, host, start);
      const headers = endToEnd(start.headers);
      headers.host = host;
      headers.connection = "close";
      void open(client, run, host, (target) => start.forward(target, path, headers));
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
    tunnel(
      client: Wire,
      localAddress: string | undefined,
      url: string | undefined,
      auth: string | undefined,
      head: Buffer,
    ) {
      handle(client, localAddress, url, auth, head);
    },
    http(client: Wire, localAddress: string | undefined, url: string | undefined, plain: Plain) {
      handle(client, localAddress, url, plain.headers["proxy-authorization"], plain);
    },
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
  const handlers = proxyHandlers({
    ...options,
    log(entry) {
      const address = server.address();
      const port = "ready" in entry && address && typeof address === "object" && { port: address.port };
      options.log({ ...entry, ...port });
    },
  });
  const serving = new WeakSet<Wire>();
  const server = createServer(
    { connectionsCheckingInterval: 1_000, headersTimeout: 5_000, maxHeaderSize: 4096 },
    (incoming, response) => {
      const { socket, url, headers, method = "GET" } = incoming;
      // The first response closes the client socket. Ignore pipelined requests until then.
      if (serving.has(socket)) return;
      serving.add(socket);
      handlers.http(socket, socket.localAddress, url, {
        method,
        headers,
        forward(target, path, fields, npm) {
          if (npm) return forwardNpm(target, response, npm.download, npm.registry, npm.credential);
          // IncomingMessage decodes chunks. Frame the body again even for methods like GET.
          if (!fields["content-length"] && (headers["transfer-encoding"] || headers["content-length"]))
            fields["transfer-encoding"] = "chunked";
          // Use only the connected socket. No agent, second lookup, redirect or socket reuse.
          const outgoing = request({ method, path, headers: fields, createConnection: () => target }, (upstream) => {
            upstream.on("error", (error) => socket.destroy(error));
            const status = upstream.statusCode;
            if (!status || status < 200) return socket.destroy();
            response.writeHead(status, { ...endToEnd(upstream.headers), connection: "close" });
            upstream.pipe(response);
          });
          outgoing.on("error", (error) => socket.destroy(error));
          incoming.pipe(outgoing);
        },
      });
    },
  );
  server.maxConnections = maxConnections;
  server.setTimeout(5_000); // Also close sockets that never send a first byte.

  server.on("connection", (socket) => handlers.connection(socket, socket.localAddress, socket.remoteAddress));
  server.on("clientError", (_error, socket) => socket.destroy());
  server.on("connect", (request, _duplex, head) => {
    const { socket, url, headers } = request;
    if (serving.has(socket)) return socket.destroy();
    handlers.tunnel(socket, socket.localAddress, url, headers["proxy-authorization"], head);
  });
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
