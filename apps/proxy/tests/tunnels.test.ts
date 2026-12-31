import { afterEach, beforeEach, describe, expect, it, jest } from "bun:test";
import { createHash, randomUUID } from "node:crypto";
import { once } from "node:events";
import {
  chmodSync,
  fstatSync,
  mkdirSync,
  mkdtempSync,
  openSync,
  readSync,
  renameSync,
  rmSync,
  symlinkSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Duplex } from "node:stream";
import { connect as connectTls } from "node:tls";
import { runProxy } from "../src/bindings/start.ts";
import { proxyHandlers } from "../src/bindings/tunnels.ts";

const token = "made-up-run-token";
const host = "registry.example.com";
const publicAddress = "93.184.215.14";
const sha256 = (text: string) => createHash("sha256").update(text).digest("hex");
const run = (hosts: readonly string[] | "any", more: object = {}) => ({
  tokenSha256: sha256(token),
  proxyAddress: "127.0.0.1",
  hosts,
  ...more,
});

/** What a TLS client sends first when it asks for this name. */
async function greeting(servername: string | undefined): Promise<Buffer> {
  const sent = Promise.withResolvers<Buffer>();
  const wire = new Duplex({
    read() {},
    write(chunk: Buffer, _encoding, done) {
      sent.resolve(chunk);
      done();
    },
  });
  const client = connectTls({ socket: wire, ...(servername !== undefined && { servername }) });
  client.on("error", () => {});
  const bytes = await sent.promise;
  client.destroy();
  return bytes;
}

/** The proxy sees a socket; the test sees its peer. */
class Wire extends Duplex {
  bytesRead = 0;
  bytesWritten = 0;
  peer?: Wire;
  holdClose?: (close: () => void) => void;

  _read() {}

  _write(chunk: Buffer, _encoding: BufferEncoding, done: (error?: Error | null) => void) {
    this.bytesWritten += chunk.length;
    this.peer?.receive(chunk);
    done();
  }

  receive(chunk: Buffer) {
    this.bytesRead += chunk.length;
    this.push(chunk);
  }

  _destroy(error: Error | null, done: (error?: Error | null) => void) {
    const close = () => {
      this.peer?.destroy();
      done(error);
    };
    if (this.holdClose) this.holdClose(close);
    else close();
  }

  setTimeout() {}
}

const projectFile = "00000000-0000-4000-8000-000000000002.json";

async function openTunnelFixture(
  onClose: (close: () => Promise<void>) => void,
  options: {
    closeOrder?: readonly number[];
    manualPoll?: boolean;
    second?: boolean;
    singleFile?: boolean;
    settingsPath?: (folder: string) => string;
    empty?: boolean;
    runs?: unknown;
    addresses?: Record<string, readonly string[]>;
    openingMs?: number;
    closedAddresses?: readonly string[];
    ownAddresses?: () => readonly string[];
    files?: Parameters<typeof proxyHandlers>[1];
  } = {},
) {
  jest.useFakeTimers();
  const folder = mkdtempSync(join(tmpdir(), "proxy-"));
  const write = (runs: unknown, name = "settings.json") => {
    const target = join(folder, name);
    writeFileSync(`${target}.new`, typeof runs === "string" ? runs : JSON.stringify({ version: 1, runs }));
    renameSync(`${target}.new`, target);
  };
  if (!options.empty) write(options.runs ?? [run([host])]);
  if (options.second) write([run([host], { tokenSha256: sha256("other") })], projectFile);

  const sockets = new Set<Wire>();
  const reached: Wire[] = [];
  const npmRequests: unknown[] = [];
  const resolved: string[] = [];
  const dialled: string[] = [];
  const ports: number[] = [];
  const entries: Readonly<Record<string, unknown>>[] = [];
  const waiting = new Set<() => void>();
  const held: (() => void)[] = [];
  let closing = 0;
  let stopped = false;
  let now = 0;
  let requests = 0;
  let first: Wire | undefined;
  const report = (entry: Readonly<Record<string, unknown>>) => {
    entries.push(entry);
    for (const check of waiting) check();
  };
  const makeWire = (hold = false) => {
    const socket = new Wire();
    sockets.add(socket);
    const order = options.closeOrder;
    if (hold && order) {
      socket.holdClose = (close) => {
        if (held.length === order.length) return close();
        closing++;
        socket.once("close", () => {
          closing--;
        });
        held.push(close);
        if (held.length === order.length) {
          const release = async () => {
            for (const index of order) {
              held[index]?.();
              await new Promise<void>((done) => process.nextTick(done));
            }
          };
          void release();
        }
      };
    }
    return socket;
  };
  const { addresses = {}, openingMs, closedAddresses } = options;
  const settingsFile = options.settingsPath
    ? options.settingsPath(folder)
    : options.singleFile
      ? join(folder, "settings.json")
      : folder;
  const handlers = proxyHandlers(
    {
      settingsFile,
      npmCredentials: join(folder, "npm-credentials"),
      ...(openingMs !== undefined && { openingMs }),
      ...(closedAddresses !== undefined && { closedAddresses }),
      ...(options.ownAddresses && { ownAddresses: options.ownAddresses }),
      now: options.manualPoll ? () => now : Date.now,
      log: (entry) => report(options.closeOrder ? { ...entry, closing } : entry),
      resolve: async (name) => {
        resolved.push(name);
        return addresses[name] ?? [publicAddress];
      },
      dial: (address, port) => {
        dialled.push(address);
        ports.push(port);
        const target = makeWire(true);
        reached.push(target);
        const echo = makeWire();
        echo.peer = target;
        target.peer = echo;
        echo.on("data", (chunk: Buffer) => echo.write(chunk));
        queueMicrotask(() => target.emit("connect"));
        return target;
      },
    },
    options.files,
  );

  handlers.refresh();
  const cancelPolling = options.manualPoll ? undefined : handlers.startPolling();
  const stop = () => {
    stopped = true;
    cancelPolling?.();
    for (const check of waiting) check();
  };
  onClose(async () => {
    stop();
    for (const socket of sockets) socket.destroy();
    try {
      await handlers.close();
    } finally {
      jest.useRealTimers();
      rmSync(folder, { recursive: true, force: true });
    }
  });

  const reported = <T>(find: () => T | undefined) =>
    new Promise<T>((done, reject) => {
      const timeout = setTimeout(() => {
        waiting.delete(check);
        reject(new Error("Proxy report timed out"));
      }, 1_000);
      const check = () => {
        const found = find();
        if (found === undefined && !stopped) return;
        clearTimeout(timeout);
        waiting.delete(check);
        if (found === undefined) reject(new Error("Proxy exited"));
        else done(found);
      };
      waiting.add(check);
      check();
    });
  const lines = () => entries.slice();
  const answers = (count: number) =>
    reported(() => {
      const found = entries.flatMap(({ answer }) => (answer === undefined ? [] : [answer]));
      return found.length >= count ? found : undefined;
    });
  const line = (part: Readonly<Record<string, unknown>>, after = 0) =>
    reported(() =>
      entries.slice(after).find((entry) => Object.entries(part).every(([key, value]) => entry[key] === value)),
    );
  const advance = (ms: number) => {
    now += ms;
    jest.advanceTimersByTime(ms);
  };
  const changed = (change: () => void) => {
    const mark = entries.length;
    change();
    advance(500);
    return reported(() => entries.slice(mark).find(({ settings }) => settings !== undefined));
  };
  await line({ closed: 0 });

  function connection(caller = "127.0.0.1") {
    const client = makeWire(true);
    const socket = makeWire();
    client.peer = socket;
    socket.peer = client;
    handlers.connection(client, "127.0.0.1", caller);
    return { client, socket };
  }

  async function ask(
    target = `${host}:443`,
    login: string | null = `${token}:`,
    method = "CONNECT",
    caller?: string,
    headers: Record<string, string> = {},
  ) {
    const { client, socket } = connection(caller);
    const abort = new AbortController();
    socket.once("close", () => abort.abort());
    const reply = once(socket, "data", { signal: abort.signal });
    const authorization = login === null ? undefined : `Basic ${Buffer.from(login).toString("base64")}`;
    if (!client.destroyed && client.bytesWritten === 0) {
      if (method === "CONNECT") handlers.tunnel(client, "127.0.0.1", target, authorization, Buffer.alloc(0));
      else {
        handlers.http(client, "127.0.0.1", target, {
          method,
          headers: { ...headers, ...(authorization && { "proxy-authorization": authorization }) },
          forward(upstream, path, fields, npm) {
            if (npm) npmRequests.push(npm);
            expect(reached.some((socket) => socket === upstream)).toBe(true);
            client.write(`HTTP/1.1 200 OK\r\n\r\n${JSON.stringify({ path, headers: fields })}`);
          },
        });
      }
    }
    if (options.manualPoll) {
      first ??= client;
      report({ request: ++requests, written: client.bytesWritten });
    } else {
      // Let the normal polling interval decide unknown logins.
      await Promise.resolve();
      if (!client.destroyed && client.bytesWritten === 0) advance(500);
    }
    const [bytes] = await reply;
    const text = String(bytes);
    const status = Number(/^HTTP\/1\.1 (\d+)/.exec(text)?.[1]);
    return { socket, status, text, body: text.split("\r\n\r\n")[1] ?? "" };
  }
  async function tunnel(login = `${token}:`) {
    const { socket, status } = await ask(undefined, login);
    if (status !== 200) expect.unreachable();
    socket.write(await greeting(host));
    await once(socket, "data");
    return socket;
  }
  return {
    advance,
    changed,
    stop,
    ask,
    tunnel,
    write,
    folder,
    answers,
    line,
    lines,
    connection,
    closeFirst: () => first?.destroy(),
    poll(ms: number) {
      now += ms;
      handlers.poll();
    },
    dialled: () => dialled.slice(),
    ports,
    resolved: () => resolved.slice(),
    reached,
    npmRequests,
  };
}

/** The greeting with one more extension, all lengths corrected. */
function withExtension(hello: Buffer, type: number, content: Buffer): Buffer {
  const extension = Buffer.alloc(4 + content.length);
  extension.writeUInt16BE(type, 0);
  extension.writeUInt16BE(content.length, 2);
  content.copy(extension, 4);
  const out = Buffer.concat([hello, extension]);
  let at = 5 + 4 + 34;
  at += 1 + (hello[at] ?? 0);
  at += 2 + hello.readUInt16BE(at);
  at += 1 + (hello[at] ?? 0);
  out.writeUInt16BE(hello.readUInt16BE(at) + extension.length, at);
  out.writeUInt16BE(hello.readUInt16BE(3) + extension.length, 3);
  out.writeUIntBE(hello.readUIntBE(6, 3) + extension.length, 6, 3);
  return out;
}

describe("tunnels", () => {
  const cleanup: (() => void | Promise<void>)[] = [];
  it("uses a private grant only for authenticated npm downloads and closes it when removed", async () => {
    const npmRegistry = { url: `https://${host}/npm/`, credential: "team-read", privateNetwork: true };
    const f = await openTunnelFixture((close) => cleanup.push(close), {
      runs: [run([], { npmRegistry }), run("any", { tokenSha256: sha256("other") })],
      addresses: { [host]: ["10.249.12.3"], "other.example.org": ["10.249.12.4"] },
    });
    const target = "http://npm.proxy.invalid/example";
    expect((await f.ask(target, "other:", "GET")).status).toBe(403);
    expect((await f.ask(target, undefined, "POST")).status).toBe(405);
    expect((await f.ask(target, undefined, "GET")).status).toBe(502);
    expect((await f.ask("other.example.org:443", "other:")).text).toContain("Refused private address");
    expect(f.dialled()).toEqual([]);

    const folder = join(f.folder, "npm-credentials");
    const credential = "test-registry-value";
    mkdirSync(folder);
    const file = join(folder, npmRegistry.credential);
    symlinkSync("missing", file);
    expect((await f.ask(target, undefined, "GET")).status).toBe(502);
    unlinkSync(file);
    writeFileSync(file, credential);
    const request = await f.ask(target, undefined, "GET", undefined, { authorization: "Bearer client-value" });
    expect(request.status).toBe(200);
    expect(JSON.parse(request.body)).toEqual({ path: "/example", headers: {} });
    expect(f.npmRequests).toEqual([
      { registry: npmRegistry, download: { path: "example", tarball: false }, credential },
    ]);
    expect(f.dialled()).toEqual(["10.249.12.3"]);
    expect(f.ports).toEqual([443]);
    await f.changed(() => f.write([run([])]));
    expect(request.socket.destroyed).toBe(true);
    expect(JSON.stringify(f.lines())).not.toContain(credential);
  });

  it("admits two runs at npm's default concurrency", async () => {
    const npmRegistry = { url: `https://${host}/npm/`, credential: "team-read", privateNetwork: false };
    const f = await openTunnelFixture((close) => cleanup.push(close), {
      manualPoll: true,
      runs: [run([], { npmRegistry }), run([], { npmRegistry, tokenSha256: sha256("other") })],
    });
    const folder = join(f.folder, "npm-credentials");
    mkdirSync(folder);
    writeFileSync(join(folder, npmRegistry.credential), "test-registry-value");

    const target = "http://npm.proxy.invalid/example/-/example-1.0.0.tgz";
    let peak = 0;
    const requests = await Promise.all(
      [`${token}:`, "other:"].flatMap((login) =>
        Array.from({ length: 15 }, async () => {
          const request = await f.ask(target, login, "GET");
          peak = Math.max(peak, f.reached.filter((socket) => !socket.closed).length);
          request.socket.destroy();
          return request;
        }),
      ),
    );
    expect(requests.map(({ status }) => status)).toEqual(Array(30).fill(200));
    expect(f.npmRequests).toHaveLength(30);
    expect(peak).toBe(8);
  });

  afterEach(async () => {
    const errors: unknown[] = [];
    for (const close of cleanup.splice(0).reverse()) {
      try {
        await close();
      } catch (error) {
        errors.push(error);
      }
    }
    if (errors.length) throw new AggregateError(errors, "Test cleanup failed");
  });
  const setup = (options?: Parameters<typeof openTunnelFixture>[1]) =>
    openTunnelFixture((close) => cleanup.push(close), options);

  describe("host allowlist", () => {
    let fixture: Awaited<ReturnType<typeof openTunnelFixture>>;
    let close: (() => Promise<void>) | undefined;
    beforeEach(async () => {
      fixture = await openTunnelFixture((dispose) => {
        close = dispose;
      });
    });
    afterEach(async () => {
      const dispose = close;
      close = undefined;
      await dispose?.();
    });

    it("a listed host is reached with the bytes unchanged, and only host, size and answer are logged", async () => {
      const { ask, answers, dialled, lines } = fixture;
      const { socket, status } = await ask();
      if (status !== 200) expect.unreachable();
      const sent = Buffer.concat([await greeting(host), Buffer.from("private body")]);
      // In pieces, since a network may split a greeting anywhere.
      for (const part of [sent.subarray(0, 3), sent.subarray(3, 90), sent.subarray(90)]) socket.write(part);
      let echo = Buffer.alloc(0);
      for await (const chunk of socket) {
        echo = Buffer.concat([echo, chunk]);
        if (echo.length === sent.length) break;
      }
      expect(echo).toStrictEqual(sent);
      expect(await answers(1)).toStrictEqual(["done"]);
      expect(dialled()).toStrictEqual([publicAddress]);
      expect(lines()).toStrictEqual([
        { settings: "applied", runs: 1, closed: 0, ready: true },
        { host, sent: sent.length, received: sent.length, answer: "done" },
      ]);
    });

    // Why: these are the ways out that aren't on the list; none may cause a lookup or a connection.
    it("everything but a listed host on port 443 is refused before a lookup", async () => {
      const { ask, answers, dialled, resolved } = fixture;
      const targets = [
        "example.com:443",
        `sub.${host}:443`,
        `${host}.:443`,
        `${host}:80`,
        "93.184.215.14:443",
        "[::1]:443",
        "localhost:443",
        host,
      ];
      for (const target of targets) expect((await ask(target)).status, target).toBe(403);
      if ((await ask("/", null, "GET")).status !== 405) expect.unreachable();
      await answers(targets.length + 1);
      expect([resolved(), dialled()]).toStrictEqual([[], []]);
    });
  });

  it("an open run reaches an unlisted host on port 443 until a list excludes it", async () => {
    const { ask, tunnel, resolved, dialled, changed, write } = await setup({ runs: [run("any")] });
    expect((await ask(`${host}:80`)).status).toBe(403);
    expect((await ask(`${publicAddress}:443`)).status).toBe(403);
    expect(resolved()).toStrictEqual([]);

    const closed = once(await tunnel(), "close");
    expect(dialled()).toStrictEqual([publicAddress]);
    const report = await changed(() => write([run(["other.example.com"])]));
    expect(report).toMatchObject({ settings: "applied", runs: 1, closed: 1 });
    await closed;
    expect((await ask()).status).toBe(403);
  });

  describe("plain HTTP", () => {
    const page = "http://refused.proxy.invalid/";
    const url = `http://${host}/`;

    it("uses the URL's host and path and passes only end-to-end headers to the checked address", async () => {
      const { ask, dialled, ports, changed, write } = await setup({ runs: [run("any")] });
      const { body, socket } = await ask(`http://${host}:80/file?a=1`, undefined, "GET", undefined, {
        host: "other.example",
        connection: "keep-alive, X-Remove",
        "x-remove": "hidden",
        "proxy-connection": "close",
        "proxy-authenticate": "hidden",
        "keep-alive": "timeout=5",
        te: "trailers",
        trailer: "extra",
        "transfer-encoding": "chunked",
        upgrade: "websocket",
        accept: "text/plain",
      });
      expect(JSON.parse(body)).toStrictEqual({
        path: "/file?a=1",
        headers: { host, connection: "close", accept: "text/plain" },
      });
      expect(dialled()).toStrictEqual([publicAddress]);
      expect(ports).toStrictEqual([80]);
      const closed = once(socket, "close");
      expect(await changed(() => write([run([host])]))).toMatchObject({ closed: 1 });
      await closed;
    });

    it("checks every answer again and explains the private address in both replies and the page", async () => {
      const addresses = { [host]: [publicAddress] };
      const { ask, resolved, dialled } = await setup({ runs: [run("any")], addresses });
      expect((await ask(url, undefined, "GET")).status).toBe(200);
      addresses[host].push("10.0.0.5");
      const line = `403 Refused private address 10.0.0.5 for ${host}`;
      const denied = await ask(url, undefined, "GET");
      expect(denied.text).toStartWith(`HTTP/1.1 ${line}\r\n`);
      expect(denied.body).toBe(`${line}\n`);
      expect((await ask()).text).toStartWith(`HTTP/1.1 ${line}\r\n`);
      expect((await ask(page, undefined, "GET")).body).toBe(`${line}\n${line}\n`);
      expect(resolved()).toStrictEqual([host, host, host]);
      expect(dialled()).toStrictEqual([publicAddress]);
    });

    it("never looks up invalid targets, the local name or requests without a login", async () => {
      const { ask, resolved, dialled } = await setup({ runs: [run("any")] });
      for (const target of [
        "/",
        `https://${host}/`,
        `http://${host}:81/`,
        `http://user@${host}/`,
        `http://${publicAddress}/`,
        "http://[::1]/",
        "http://localhost/",
        `${page}other`,
      ]) {
        expect((await ask(target, undefined, "GET")).status, target).toBe(403);
      }
      expect((await ask("refused.proxy.invalid:443")).status).toBe(403);
      expect((await ask(url, null, "GET")).status).toBe(407);
      expect((await ask(page, undefined, "GET")).body).not.toContain("user@");
      expect([resolved(), dialled()]).toStrictEqual([[], []]);
    });

    it("keeps malformed resolver output out of the status line, body and history", async () => {
      const addresses = { [host]: ["10.0.0.5\r\nX-Bad: value"] };
      const { ask, dialled } = await setup({ runs: [run("any")], addresses });
      const denied = await ask(url, undefined, "GET");
      expect(denied.status).toBe(403);
      expect(denied.text).not.toContain("X-Bad");
      expect((await ask(page, undefined, "GET")).body).toBe(`403 Refused invalid address for ${host}\n`);
      expect(dialled()).toStrictEqual([]);
    });

    it("keeps listed runs at 405 and drains only the calling run's last 20 refusals", async () => {
      const { ask, resolved, dialled, changed, write } = await setup({ second: true });
      expect((await ask(url, undefined, "GET")).status).toBe(405);
      for (let i = 0; i < 21; i++) await ask(`h${i}.example:443`);
      expect((await ask(page, null, "GET")).status).toBe(407);
      expect((await ask(page, "other:", "GET")).body).toBe("");
      const { status, body } = await ask(page, undefined, "GET");
      expect(status).toBe(200);
      expect(body.trim().split("\n")).toHaveLength(20);
      expect(body).not.toContain("h0.example");
      expect(body).toContain("h20.example");
      expect((await ask(page, undefined, "GET")).body).toBe("");
      await ask("another.example:443");
      await changed(() => write([]));
      await changed(() => write([run([host])]));
      expect((await ask(page, undefined, "GET")).body).toBe("");
      expect([resolved(), dialled()]).toStrictEqual([[], []]);
    });
  });

  // Why: the token alone must not work from another run's network, nor the network without the token.
  it("a connection without this run's token or from another run's network is refused", async () => {
    const other = "another-run-token";
    const { ask, answers, resolved } = await setup({
      runs: [run([host]), run([host], { tokenSha256: sha256(other), proxyAddress: "192.168.97.2" })],
    });
    const logins = [null, ":", "wrong:", `:${token}`, `${token}:password`, token, `${other}:`];
    for (const login of logins) expect((await ask(undefined, login)).status, String(login)).toBe(407);
    await answers(logins.length);
    await expect(ask(undefined, `${token}:`, "CONNECT", "192.168.97.3")).rejects.toMatchObject({ code: "ABORT_ERR" });
    expect(resolved()).toStrictEqual([]);
    if ((await ask()).status !== 200) expect.unreachable();
  });

  // Why: an allowed name whose owner points it at this machine or its network would open the inside.
  it.each(["list", "any"])("a host with any private address is refused (%s)", async (mode) => {
    const inside = [
      "127.0.0.1",
      "10.1.2.3",
      "172.16.0.1",
      "172.31.0.1",
      "192.168.1.1",
      "169.254.169.254",
      "100.64.0.1",
      "0.0.0.0",
      "224.0.0.1",
      "255.255.255.255",
      "::1",
      "::ffff:10.0.0.1",
    ];
    const addresses = Object.fromEntries(inside.map((address, i) => [`h${i}.example.com`, [publicAddress, address]]));
    const { ask, answers, dialled } = await setup({
      runs: [run(mode === "any" ? "any" : [...Object.keys(addresses), "none.example.com"])],
      addresses: { ...addresses, "none.example.com": [] },
    });
    for (const [name, [, address]] of Object.entries(addresses))
      expect((await ask(`${name}:443`)).status, address).toBe(403);
    if ((await ask("none.example.com:443")).status !== 502) expect.unreachable();
    expect(await answers(inside.length + 1)).toStrictEqual([...inside.map(() => "private_address"), "name_not_found"]);
    expect(dialled()).toStrictEqual([]);
  });

  it("refuses a public address that this computer acquired since the last request", async () => {
    const own = "93.184.215.15";
    let local = ["127.0.0.1"];
    const { ask, dialled } = await setup({
      runs: [run("any")],
      addresses: { [host]: [publicAddress, own] },
      ownAddresses: () => local,
    });
    const url = `http://${host}/`;
    expect((await ask(url, undefined, "GET")).status).toBe(200);
    local = [...local, own];
    const line = `403 Refused private address ${own} for ${host}`;
    expect((await ask(url, undefined, "GET")).body).toBe(`${line}\n`);
    const denied = await ask();
    expect(denied.text).toStartWith(`HTTP/1.1 ${line}\r\n`);
    expect(denied.text).toContain("X-Proxy-Answer: private_address");
    expect(dialled()).toStrictEqual([publicAddress]);
  });

  // Why: many hosts share one address, so the name in the greeting decides who really answers.
  it("a greeting that doesn't name exactly the requested host never leaves", async () => {
    const { ask, answers, dialled, reached } = await setup();
    const good = await greeting(host);
    const name = Buffer.from(host);
    const second = Buffer.concat([Buffer.from([0, name.length + 3, 0, 0, name.length]), name]);
    const cases: Record<string, Buffer> = {
      "another name": await greeting("example.com"),
      "no name": await greeting(undefined),
      "a second name": withExtension(await greeting("example.com"), 0, second),
      "an encrypted greeting": withExtension(good, 0xfe0d, Buffer.alloc(8)),
      "not TLS": Buffer.from("GET / HTTP/1.1\r\n\r\n"),
      "a field that is too long": Buffer.concat([good.subarray(0, 43), Buffer.from([255]), good.subarray(44)]),
    };
    for (const bytes of Object.values(cases)) {
      const { socket } = await ask();
      socket.write(bytes);
      await once(socket, "close");
    }
    const names = Object.keys(cases);
    const found = await answers(names.length);
    expect(Object.fromEntries(names.map((name, i) => [name, found[i]]))).toStrictEqual(
      Object.fromEntries(names.map((name) => [name, "wrong_greeting"])),
    );
    expect(dialled()).toStrictEqual([]);
    // The same change with a harmless extension passes, so the cases above fail for their own reason.
    const { socket } = await ask();
    socket.write(withExtension(good, 0xabcd, Buffer.alloc(8)));
    await once(socket, "data");
    if (reached.length !== 1) expect.unreachable();
  });

  // Why: such connections would add up until no other run gets one.
  it("a caller that never sends its greeting is closed", async () => {
    const { ask, answers, advance } = await setup({ openingMs: 50 });
    const { socket } = await ask();
    const closed = once(socket, "close");
    advance(50);
    await closed;
    expect(await answers(1)).toStrictEqual(["timed_out"]);
  });

  // Why: a connection that stays open would keep a way out that the settings already took away. With each end once as the
  // last to close, a log line that waits for only some of them comes too early.
  for (const order of [
    [0, 1, 2, 3],
    [3, 2, 1, 0],
  ])
    it(`taking a host off the list closes its open connections before the log says so, order ${order}`, async () => {
      const kept = "kept.example.com";
      const { tunnel, ask, write, line, lines, reached, advance } = await setup({
        runs: [run([host, kept])],
        closeOrder: order,
      });
      const sockets = [await tunnel(), await tunnel()];
      const other = await ask(`${kept}:443`);
      if (reached.length !== 2) expect.unreachable();
      const closed = [...sockets, ...reached].map((socket) => once(socket, "close"));
      write([run([kept])]);
      advance(500);
      const applied = await line({ settings: "applied", closed: 2 });
      expect(applied?.closing, "the log said so while a connection was still closing").toBe(0);
      expect(lines().map(({ answer, settings }) => answer ?? settings)).toStrictEqual([
        "applied",
        "host_removed",
        "host_removed",
        "applied",
      ]);
      await Promise.all(closed);
      if ((await ask()).status !== 403) expect.unreachable();
      if (other.socket.destroyed !== false) expect.unreachable();
      const ended = once(other.socket, "close");
      write([]);
      advance(500);
      await line({ settings: "applied", runs: 0, closed: 1 });
      await ended;
    });

  // Why: a typing mistake must close the way out, not keep or widen the old one.
  it("settings that can't be read allow nothing", async () => {
    const { tunnel, write, line, ask, changed, advance } = await setup();
    const socket = await tunnel();
    const closed = once(socket, "close");
    write("{");
    advance(500);
    await line({ settings: "refused", runs: 0, closed: 1 });
    await closed;
    for (const bad of [
      "",
      [run(["*.example.com"])],
      [run(["REGISTRY.example.com"])],
      [run(["93.184.215.14"])],
      [run([host], { note: "" })],
      [run([host], { tokenSha256: token })],
      [run([host], { proxyAddress: "" })],
      [run([host], { hosts: host })],
    ]) {
      await changed(() => write([run([host])]));
      if ((await ask()).status !== 200) expect.unreachable();
      await changed(() => write(bad));
      expect((await ask()).status, JSON.stringify(bad)).toBe(407);
    }
  });

  // Why: a wrong start must be seen at once, since the runs only notice that nothing gets out.
  it("the process says why it doesn't start", async () => {
    const start = async (args: string[], settings: string) => {
      let stderr = "";
      let status: number | undefined;
      await runProxy(
        args,
        { FACTORY_PROXY_SETTINGS: settings },
        {
          stdout: () => expect.unreachable(),
          stderr: (line) => {
            stderr += line;
          },
          exit: (code) => {
            status = code;
          },
          start: () => expect.unreachable(),
        },
      );
      return { status, stderr };
    };
    expect(await start([], "settings.json")).toStrictEqual({
      status: 1,
      stderr: "Proxy stopped: FACTORY_PROXY_SETTINGS must be an absolute path\n",
    });
    expect(await start(["/settings/other.json"], "/settings")).toStrictEqual({
      status: 1,
      stderr: "Proxy stopped: Unexpected arguments\n",
    });
  });

  it("the process lets the system choose a port of this computer and says if none can be used", async () => {
    const start = async (FACTORY_PROXY_PORT: string) => {
      const said: string[] = [];
      await runProxy(
        [],
        { FACTORY_PROXY_SETTINGS: "/settings", FACTORY_PROXY_PORT },
        {
          stdout: () => expect.unreachable(),
          stderr: (line) => said.push(line),
          exit: (code) => said.push(String(code)),
          start: async ({ host, port }) => {
            expect(host).toBe("127.0.0.1");
            expect(port).toBe(Number(FACTORY_PROXY_PORT));
            throw Object.assign(new Error("listen"), { syscall: "listen", code: "EADDRINUSE" });
          },
        },
      );
      return said;
    };
    expect(await start("0")).toStrictEqual([
      "Proxy stopped: No free port can be used on 127.0.0.1 (EADDRINUSE)\n",
      "1",
    ]);
    expect(await start("9123")).toStrictEqual([
      "Proxy stopped: Port 9123 can't be used on 127.0.0.1 (EADDRINUSE)\n",
      "1",
    ]);
    expect(await start("65536")).toStrictEqual(["Proxy stopped: FACTORY_PROXY_PORT is not a port\n", "1"]);
  });

  // A run can fill its share without ever sending a request.
  it("idle connections count against the run before CONNECT", async () => {
    const { connection, ask } = await setup();
    const idle = Array.from({ length: 256 }, () => connection().socket);
    const { socket: extra } = connection();
    const closed = once(extra, "close");
    const [reply] = await once(extra, "data");
    expect(String(reply)).toMatch(/X-Proxy-Answer: too_many/);
    await closed;
    await Promise.all(
      idle.map(async (socket) => {
        const closed = once(socket, "close");
        socket.destroy();
        await closed;
      }),
    );
    expect((await ask()).status).toBe(200);
  });

  // More callers than a run has places, and each with a login that would wait in the queue on a run's address.
  it("a connection to a closed address ends at once, without an answer or a log line", async () => {
    const { ask, lines, changed, write } = await setup({ closedAddresses: ["127.0.0.1"] });
    const before = lines().length;
    await Promise.all(
      Array.from({ length: 300 }, async () => {
        await expect(ask(undefined, "unknown:")).rejects.toMatchObject({ code: "ABORT_ERR" });
      }),
    );
    const last = await changed(() => write([]));
    expect(lines().slice(before)).toStrictEqual([last]);
  });

  // Even a valid greeting can be split into thousands of tiny records.
  it("a greeting may span at most 16 TLS records", async () => {
    const { ask, answers, dialled } = await setup();
    const hello = await greeting(host);
    const split = (count: number) => {
      const records: Buffer[] = [];
      for (let i = 0; i < count; i++) {
        const part = hello.subarray(5 + i, i === count - 1 ? undefined : 6 + i);
        const header = Buffer.from(hello.subarray(0, 5));
        header.writeUInt16BE(part.length, 3);
        records.push(header, part);
      }
      return Buffer.concat(records);
    };
    const { socket } = await ask();
    const closed = once(socket, "close");
    const received: Buffer[] = [];
    socket.on("data", (chunk: Buffer) => received.push(chunk));
    socket.write(split(17));
    await closed;
    expect(received).toStrictEqual([]);
    expect(await answers(1)).toStrictEqual(["wrong_greeting"]);
    expect(dialled()).toStrictEqual([]);
    const allowed = await ask();
    allowed.socket.write(split(16));
    await once(allowed.socket, "data");
  });

  // Why: one runner's broken, half-written, foreign or unreadable file must withdraw only its own runs and close only its tunnels.
  it("a broken, half-written, unreadable or foreign project file closes only its own tunnels", async () => {
    const { ask, tunnel, write, folder, line, lines, changed, advance } = await setup({ second: true });
    const peer = await tunnel();
    const victim = await tunnel("other:");
    const target = join(folder, projectFile);

    // Half-written JSON closes the second project's open tunnel without disturbing the first.
    const closed = once(victim, "close");
    const mark = lines().length;
    write('{"version":1,"runs":[{"tokenSha256":', projectFile);
    advance(500);
    await line({ settings: "refused", runs: 1, closed: 1 }, mark);
    await closed;
    if ((await ask(undefined, "other:")).status !== 407) expect.unreachable();
    if (peer.destroyed !== false) expect.unreachable();
    if ((await ask()).status !== 200) expect.unreachable();

    // Foreign JSON content is refused for that project only.
    await changed(() => write('{"projectId":"00000000-0000-4000-8000-000000000002"}', projectFile));
    if ((await ask(undefined, "other:")).status !== 407) expect.unreachable();
    if ((await ask()).status !== 200) expect.unreachable();

    // Restoring the project file reopens it.
    await changed(() => write([run([host], { tokenSha256: sha256("other") })], projectFile));
    if ((await ask(undefined, "other:")).status !== 200) expect.unreachable();

    // Unreadable permissions (when non-root) and a non-regular entry both withdraw only that project.
    if (process.getuid?.() !== 0) {
      await changed(() => chmodSync(target, 0o000));
      try {
        if ((await ask(undefined, "other:")).status !== 407) expect.unreachable();
        if ((await ask()).status !== 200) expect.unreachable();
      } finally {
        await changed(() => chmodSync(target, 0o600));
      }
      if ((await ask(undefined, "other:")).status !== 200) expect.unreachable();
    }
    await changed(() => {
      unlinkSync(target);
      mkdirSync(target);
    });
    if ((await ask(undefined, "other:")).status !== 407) expect.unreachable();
    if (peer.destroyed !== false) expect.unreachable();
    if ((await ask()).status !== 200) expect.unreachable();
  });

  // Why: adding a project while the factory runs must open its host promptly, and removing its file must close its tunnels.
  it("a new project file opens its host within a second, and removing it closes its open tunnels", async () => {
    const { ask, tunnel, write, folder, line, lines, advance } = await setup();
    const peer = await tunnel();

    const beforeAdd = lines().length;
    const started = Date.now();
    write([run([host], { tokenSha256: sha256("added") })], projectFile);
    advance(500);
    await line({ settings: "applied", runs: 2, closed: 0 }, beforeAdd);
    if (!(Date.now() - started < 1_000)) expect.unreachable("new project file took at least a second");
    const added = await tunnel("added:");

    const closed = once(added, "close");
    const beforeRemove = lines().length;
    const removed = Date.now();
    unlinkSync(join(folder, projectFile));
    advance(500);
    await line({ settings: "applied", runs: 1, closed: 1 }, beforeRemove);
    await closed;
    if (!(Date.now() - removed < 1_000)) expect.unreachable("removal took at least a second");
    if ((await ask(undefined, "added:")).status !== 407) expect.unreachable();
    if (peer.destroyed !== false) expect.unreachable();
    if ((await ask()).status !== 200) expect.unreachable();
  });

  // Why: the folder is a trust boundary; symbolic links and non-project filenames must never open a host.
  it("symbolic links and names that aren't a project's file are refused", async () => {
    const away = mkdtempSync(join(tmpdir(), "proxy-away-"));
    cleanup.push(() => rmSync(away, { recursive: true, force: true }));
    const sneaky = JSON.stringify({ version: 1, runs: [run([host], { tokenSha256: sha256("sneaky") })] });
    const linkedRun = JSON.stringify({ version: 1, runs: [run([host], { tokenSha256: sha256("linked") })] });
    const outsideFile = join(away, "valid.json");
    writeFileSync(outsideFile, linkedRun);

    const { ask, folder, line, lines, advance } = await setup();
    for (const foreign of [
      "other.json",
      "00000000-0000-4000-8000-00000000000A.json",
      `${projectFile}.partial`,
      ".settings.json",
    ]) {
      writeFileSync(join(folder, foreign), sneaky);
    }
    if ((await ask(undefined, "sneaky:")).status !== 407) expect.unreachable();

    const mark = lines().length;
    symlinkSync(outsideFile, join(folder, projectFile));
    advance(500);
    await line({ settings: "refused", runs: 1, closed: 0 }, mark);
    if ((await ask(undefined, "linked:")).status !== 407) expect.unreachable();
    if ((await ask()).status !== 200) expect.unreachable();

    // A symlinked settings folder itself is also refused.
    const linked = await setup({
      settingsPath: (real) => {
        const link = join(away, "folder-link");
        symlinkSync(real, link);
        return link;
      },
    });
    if ((await linked.line({ settings: "refused", runs: 0, closed: 0 })).ready !== undefined) expect.unreachable();
    if ((await linked.ask()).status !== 407) expect.unreachable();
  });

  // Why: standalone callers may still point FACTORY_PROXY_SETTINGS at a single file created after start.
  it("a single settings file created after start is applied when written and refused if replaced by a link", async () => {
    const away = mkdtempSync(join(tmpdir(), "proxy-file-"));
    cleanup.push(() => rmSync(away, { recursive: true, force: true }));
    const { ask, write, folder, line, lines, advance } = await setup({ singleFile: true, empty: true });
    await line({ settings: "refused", runs: 0, closed: 0 });
    if ((await ask()).status !== 407) expect.unreachable();

    const mark = lines().length;
    write([run([host])]);
    advance(500);
    await line({ settings: "applied", runs: 1, closed: 0 }, mark);
    if ((await ask()).status !== 200) expect.unreachable();

    const outsideFile = join(away, "settings.json");
    writeFileSync(outsideFile, JSON.stringify({ version: 1, runs: [run([host])] }));
    const before = lines().length;
    unlinkSync(join(folder, "settings.json"));
    symlinkSync(outsideFile, join(folder, "settings.json"));
    advance(500);
    await line({ settings: "refused" }, before);
    if ((await ask()).status !== 407) expect.unreachable();
  });

  describe("run ownership", () => {
    let fixture: Awaited<ReturnType<typeof openTunnelFixture>>;
    let close: (() => Promise<void>) | undefined;
    beforeEach(async () => {
      fixture = await openTunnelFixture((dispose) => {
        close = dispose;
      });
    });
    afterEach(async () => {
      const dispose = close;
      close = undefined;
      await dispose?.();
    });

    // A move must not transfer a live tunnel, even if a new connection would be allowed.
    it("moving a run to another file closes its old tunnel", async () => {
      const { folder, tunnel, ask, changed } = fixture;
      const closed = once(await tunnel(), "close");
      const report = await changed(() => renameSync(join(folder, "settings.json"), join(folder, projectFile)));
      if (report.closed !== 1) expect.unreachable();
      await closed;
      if ((await ask()).status !== 200) expect.unreachable();
    });

    // File order must never choose between two host lists for the same login and network.
    it("a duplicate run in two files loses both lists and its tunnel", async () => {
      const { write, tunnel, ask, line, lines, advance } = fixture;
      const closed = once(await tunnel(), "close");
      const mark = lines().length;
      write([run(["other.example.org"]), run([host], { tokenSha256: sha256("peer") })], projectFile);
      advance(500);
      if ((await line({ settings: "refused", closed: 1 }, mark)).runs !== 1) expect.unreachable();
      if ((await ask()).status !== 407) expect.unreachable();
      if ((await ask("other.example.org:443")).status !== 407) expect.unreachable();
      if ((await ask(undefined, "peer:")).status !== 200) expect.unreachable();
      await closed;
    });
  });

  for (const singleFile of [true, false]) {
    it(`replacing the settings ${singleFile ? "file" : "folder"} with the other kind withdraws access`, async () => {
      const { ask, folder, tunnel, line, lines, advance } = await setup({ singleFile });
      const closed = once(await tunnel(), "close");
      const mark = lines().length;
      const file = join(folder, "settings.json");
      const data = JSON.stringify({ version: 1, runs: [run([host])] });
      if (singleFile) {
        unlinkSync(file);
        mkdirSync(file);
        writeFileSync(join(file, "settings.json"), data);
      } else {
        rmSync(folder, { recursive: true });
        writeFileSync(folder, data);
      }
      advance(500);
      if ((await line({ settings: "refused", closed: 1 }, mark)).runs !== 0) expect.unreachable();
      if ((await ask()).status !== 407) expect.unreachable();
      await closed;
    });
  }

  // A partial scan could miss a duplicate in the last file.
  for (const [limit, count, size] of [
    ["64 files", 63, 24],
    ["4 MiB", 3, 1 << 20],
    ["128 entries", 127, 0],
  ] as const) {
    it(`the proxy refuses a folder when adding a file exceeds ${limit}`, async () => {
      const data = '{"version":1,"runs":[]}'.padEnd(size);
      const { ask, write, changed } = await setup({
        settingsPath: (folder) => {
          for (let i = 0; i < count; i++)
            writeFileSync(join(folder, size ? `${randomUUID()}.json` : randomUUID()), data);
          return folder;
        },
      });
      if ((await ask()).status !== 200) expect.unreachable();
      if ((await changed(() => write(data, projectFile))).runs !== 0) expect.unreachable();
      if ((await ask()).status !== 407) expect.unreachable();
    });
  }

  it("missing reports time out and a stopped child ends the wait", async () => {
    const { stop, line, advance } = await setup();
    const missing = line({ runs: 23 });
    advance(1_000);
    await expect(missing).rejects.toThrow(/timed out/);
    const stopped = line({ runs: 23 });
    stop();
    await expect(stopped).rejects.toThrow(/exited/);
  });

  // Simulate growth between fstat and read. An unbounded read would consume a complete valid document.
  it("a file that outgrows its measured size is refused", async () => {
    const { ask } = await setup({
      files: {
        measure: (fd) => {
          const info = fstatSync(fd, { bigint: true });
          info.size--;
          return info;
        },
      },
    });
    if ((await ask()).status !== 407) expect.unreachable();
  });

  it("unchanged settings are read once across polls and unknown connections", async () => {
    const reads: string[] = [];
    const { ask, answers, poll } = await setup({
      manualPoll: true,
      files: {
        read: (fd, bytes) => {
          reads.push("readSync");
          return readSync(fd, bytes);
        },
        open: (path, flags) => {
          reads.push("openSync");
          return openSync(path, flags);
        },
      },
    });
    poll(500);
    expect(reads).toStrictEqual(["openSync", "readSync", "openSync"]);
    const reply = ask(undefined, "unknown:");
    expect(reads).toStrictEqual(["openSync", "readSync", "openSync"]);
    poll(500);
    if ((await reply).status !== 407) expect.unreachable();
    expect(await answers(1)).toStrictEqual(["no_run"]);
    expect(reads.filter((method) => method === "readSync")).toHaveLength(1);
  });

  // A run's container may connect before the next poll has read its settings, and tools don't ask twice.
  it("a run that connects right after its settings were written waits for one poll", async () => {
    const { ask, poll, line, resolved, write } = await setup({ runs: [], manualPoll: true });
    write([run([host])]);
    const reply = ask();
    if ((await line({ request: 1 })).written !== 0) expect.unreachable();
    expect(resolved()).toStrictEqual([]);
    poll(0);
    if ((await reply).status !== 200) expect.unreachable();
  });

  it("a full login queue refuses overflow, leaves room for known runs and frees a slot on close", async () => {
    const { ask, poll, closeFirst, line, write } = await setup({ manualPoll: true });
    const unknown = () => ask(undefined, "added:");
    const first = unknown();
    await line({ request: 1 });
    const limit = 32;
    const waiting = Array.from({ length: limit - 1 }, unknown);
    await line({ request: limit });
    const overflow = unknown();
    await line({ answer: "no_run" });
    if ((await overflow).status !== 407) expect.unreachable();
    if ((await ask()).status !== 200) expect.unreachable();

    closeFirst();
    await expect(first).rejects.toMatchObject({ code: "ABORT_ERR" });
    await line({ answer: "broken" });
    write([run([host], { tokenSha256: sha256("added") })], projectFile);
    waiting.push(unknown());
    await line({ request: limit + 3 }); // Overflow, known run, replacement.
    poll(0);
    for (const reply of waiting) if ((await reply).status !== 200) expect.unreachable();
  });

  it("each unknown login times out after a second even without a poll", async () => {
    const { ask, poll, advance, line, write } = await setup({ runs: [], manualPoll: true });
    const first = ask();
    await line({ request: 1 });
    advance(1);
    const second = ask();
    await line({ request: 2 });
    advance(999);
    await line({ answer: "no_run" });
    if ((await first).status !== 407) expect.unreachable();
    write([run([host])]);
    poll(0);
    if ((await second).status !== 200) expect.unreachable();
  });

  // A slow synchronous scan can finish before the refusal timer gets to run.
  it("a poll that finishes at the login deadline cannot admit the run", async () => {
    const { ask, poll, line, resolved, write } = await setup({ runs: [], manualPoll: true });
    const reply = ask();
    await line({ request: 1 });
    write([run([host])]);
    poll(1000);
    if ((await reply).status !== 407) expect.unreachable();
    expect(resolved()).toStrictEqual([]);
  });

  // Why: polls come every 500 ms and take time. A login that arrives just after one is older than that at the next.
  it("a login that came right after a poll is still there when the next one ends late", async () => {
    const { ask, poll, line, write } = await setup({ runs: [], manualPoll: true });
    const reply = ask();
    await line({ request: 1 });
    write([run([host])]);
    poll(510);
    if ((await reply).status !== 200) expect.unreachable();
  });
});
