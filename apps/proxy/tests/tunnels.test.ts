// The proxy as a run's container uses it, on loopback. Names resolve to made-up addresses, and every connection to
// the outside goes to a local listener that keeps what it got.
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { once } from "node:events";
import { chmodSync, mkdirSync, mkdtempSync, renameSync, rmSync, symlinkSync, unlinkSync, writeFileSync } from "node:fs";
import { connect, createServer, type Socket } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Duplex } from "node:stream";
import { type TestContext, test } from "node:test";
import { connect as connectTls } from "node:tls";

const token = "made-up-run-token";
const host = "registry.example.com";
const publicAddress = "93.184.215.14";
const sha256 = (text: string) => createHash("sha256").update(text).digest("hex");
const run = (hosts: readonly string[], more: object = {}) => ({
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

/** Runs in the proxy's own process. It reports every lookup, connection and log line in order. */
const program = `
  import { connect } from "node:net";
  import { startProxy } from "./src/bindings/tunnels.ts";
  const { addresses, outside, ...options } = JSON.parse(process.argv[1]);
  const proxy = await startProxy({
    ...options,
    host: "127.0.0.1",
    port: 0,
    log: (entry) => process.send({ entry }),
    resolve: async (name) => {
      process.send({ resolved: name });
      return addresses[name] ?? ["${publicAddress}"];
    },
    dial: (address) => {
      process.send({ dialled: address });
      return connect(outside, "127.0.0.1");
    },
  });
  process.send({ port: proxy.address().port });
`;
interface Message {
  readonly entry?: Readonly<Record<string, unknown>>;
  readonly resolved?: string;
  readonly dialled?: string;
  readonly port?: number;
}

const projectFile = "00000000-0000-4000-8000-000000000002.json";

async function setup(
  t: TestContext,
  options: {
    beforeStart?: string;
    second?: boolean;
    singleFile?: boolean;
    settingsPath?: (folder: string) => string;
    empty?: boolean;
    runs?: unknown;
    addresses?: Record<string, readonly string[]>;
    openingMs?: number;
    closedAddresses?: readonly string[];
    closedNetworks?: readonly string[];
  } = {},
) {
  const folder = mkdtempSync(join(tmpdir(), "proxy-"));
  const write = (runs: unknown, name = "settings.json") => {
    const target = join(folder, name);
    writeFileSync(`${target}.new`, typeof runs === "string" ? runs : JSON.stringify({ version: 1, runs }));
    renameSync(`${target}.new`, target);
  };
  if (!options.empty) write(options.runs ?? [run([host])]);
  if (options.second) write([run([host], { tokenSha256: sha256("other") })], projectFile);

  const reached: Socket[] = [];
  const outside = createServer((socket) => {
    socket.on("error", () => {});
    reached.push(socket);
    socket.pipe(socket);
  });
  outside.listen(0, "127.0.0.1");
  await once(outside, "listening");
  const address = outside.address();
  assert.ok(address !== null && typeof address === "object");

  const { addresses = {}, openingMs, closedAddresses, closedNetworks } = options;
  const settingsFile = options.settingsPath
    ? options.settingsPath(folder)
    : options.singleFile
      ? join(folder, "settings.json")
      : folder;
  const child = spawn(
    process.execPath,
    [
      "--input-type=module",
      "--eval",
      (options.beforeStart ?? "") + program,
      JSON.stringify({
        settingsFile,
        addresses,
        outside: address.port,
        ...(openingMs && { openingMs }),
        closedAddresses,
        closedNetworks,
      }),
    ],
    { cwd: new URL("../", import.meta.url), env: {}, stdio: ["ignore", "ignore", "inherit", "ipc"] },
  );
  const messages: Message[] = [];
  const waiting = new Set<() => void>();
  const closed = once(child, "close");
  child.on("exit", () => {
    for (const check of waiting) check();
  });
  child.on("message", (message: Message) => {
    messages.push(message);
    for (const check of waiting) check();
  });
  t.after(async () => {
    child.kill();
    await closed;
    for (const socket of reached) socket.destroy();
    outside.close();
    rmSync(folder, { recursive: true });
  });

  /** The first value that `find` gives, from what has been reported or will be. */
  const reported = <T>(find: () => T | undefined, ms = 1_000) =>
    new Promise<T>((done, reject) => {
      const timeout = setTimeout(() => {
        waiting.delete(check);
        reject(new Error("Proxy report timed out"));
      }, ms);
      const check = () => {
        const found = find();
        if (found === undefined && child.exitCode === null && child.signalCode === null) return;
        clearTimeout(timeout);
        waiting.delete(check);
        if (found === undefined) reject(new Error("Proxy exited"));
        else done(found);
      };
      waiting.add(check);
      check();
    });
  const lines = () => messages.flatMap(({ entry }) => (entry ? [entry] : []));
  /** The answers so far, once there are this many. Every lookup and connection before them is reported by then. */
  const answers = (count: number) =>
    reported(() => {
      const found = lines().flatMap(({ answer }) => (answer === undefined ? [] : [answer]));
      return found.length >= count ? found : undefined;
    });
  const line = (part: Readonly<Record<string, unknown>>, after = 0) =>
    reported(() =>
      lines()
        .slice(after)
        .find((entry) => Object.entries(part).every(([key, value]) => entry[key] === value)),
    );
  const changed = (change: () => void) => {
    const mark = lines().length;
    change();
    return reported(() =>
      lines()
        .slice(mark)
        .find(({ settings }) => settings !== undefined),
    );
  };
  const port = await reported(() => messages.find((message) => message.port !== undefined)?.port, 10_000);
  const resolved = () => messages.flatMap((message) => message.resolved ?? []);
  const dialled = () => messages.flatMap((message) => message.dialled ?? []);

  async function ask(target = `${host}:443`, login: string | null = `${token}:`) {
    const socket = connect(port, "127.0.0.1");
    socket.on("error", () => {});
    const auth = login === null ? "" : `Proxy-Authorization: Basic ${Buffer.from(login).toString("base64")}\r\n`;
    socket.write(`CONNECT ${target} HTTP/1.1\r\nHost: ${target}\r\n${auth}\r\n`);
    t.after(() => socket.destroy());
    const waiting = new AbortController();
    socket.once("close", () => waiting.abort());
    const [reply] = await once(socket, "data", { signal: waiting.signal });
    return { socket, status: Number(/^HTTP\/1\.1 (\d+)/.exec(String(reply))?.[1]) };
  }
  /** A tunnel that is open and has carried the greeting both ways. */
  async function tunnel(login = `${token}:`) {
    const { socket, status } = await ask(undefined, login);
    assert.equal(status, 200);
    socket.write(await greeting(host));
    await once(socket, "data");
    return socket;
  }
  return { changed, child, ask, tunnel, write, folder, answers, line, lines, dialled, resolved, reached, port };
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

test("a listed host is reached with the bytes unchanged, and only host, size and answer are logged", async (t) => {
  const { ask, answers, dialled, lines } = await setup(t);
  const { socket, status } = await ask();
  assert.equal(status, 200);
  const sent = Buffer.concat([await greeting(host), Buffer.from("private body")]);
  // In pieces, since a network may split a greeting anywhere.
  for (const part of [sent.subarray(0, 3), sent.subarray(3, 90), sent.subarray(90)]) socket.write(part);
  let echo = Buffer.alloc(0);
  for await (const chunk of socket) {
    echo = Buffer.concat([echo, chunk]);
    if (echo.length === sent.length) break;
  }
  assert.deepEqual(echo, sent);
  assert.deepEqual(await answers(1), ["done"]);
  assert.deepEqual(dialled(), [publicAddress]);
  assert.deepEqual(lines(), [
    { settings: "applied", runs: 1, closed: 0, ready: true },
    { host, sent: sent.length, received: sent.length, answer: "done" },
  ]);
});

// Why: these are the ways out that aren't on the list; none may cause a lookup or a connection.
test("everything but a listed host on port 443 is refused before a lookup", async (t) => {
  const { ask, answers, dialled, resolved, port } = await setup(t);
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
  for (const target of targets) assert.equal((await ask(target)).status, 403, target);
  assert.equal((await fetch(`http://127.0.0.1:${port}/`)).status, 405);
  await answers(targets.length + 1);
  assert.deepEqual([resolved(), dialled()], [[], []]);
});

// Why: the token alone must not work from another run's network, nor the network without the token.
test("a connection without this run's token or from another run's network is refused", async (t) => {
  const other = "another-run-token";
  const { ask, answers, resolved } = await setup(t, {
    runs: [run([host]), run([host], { tokenSha256: sha256(other), proxyAddress: "192.168.97.2" })],
  });
  const logins = [null, ":", "wrong:", `:${token}`, `${token}:password`, token, `${other}:`];
  for (const login of logins) assert.equal((await ask(undefined, login)).status, 407, String(login));
  await answers(logins.length);
  assert.deepEqual(resolved(), []);
  assert.equal((await ask()).status, 200);
});

// Why: a listed name whose owner points it at this machine or its network would open the inside.
test("a host with any private address is refused", async (t) => {
  const inside = [
    "127.0.0.1",
    "10.1.2.3",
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
  const { ask, answers, dialled } = await setup(t, {
    runs: [run([...Object.keys(addresses), "none.example.com"])],
    addresses: { ...addresses, "none.example.com": [] },
  });
  for (const [name, [, address]] of Object.entries(addresses))
    assert.equal((await ask(`${name}:443`)).status, 403, address);
  assert.equal((await ask("none.example.com:443")).status, 502);
  await answers(inside.length + 1);
  assert.deepEqual(dialled(), []);
});

// Why: many hosts share one address, so the name in the greeting decides who really answers.
test("a greeting that doesn't name exactly the requested host never leaves", async (t) => {
  const { ask, answers, dialled, reached } = await setup(t);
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
  assert.deepEqual(
    Object.fromEntries(names.map((name, i) => [name, found[i]])),
    Object.fromEntries(names.map((name) => [name, "wrong_greeting"])),
  );
  assert.deepEqual(dialled(), []);
  // The same change with a harmless extension passes, so the cases above fail for their own reason.
  const { socket } = await ask();
  socket.write(withExtension(good, 0xabcd, Buffer.alloc(8)));
  await once(socket, "data");
  assert.equal(reached.length, 1);
});

// Why: such connections would add up until no other run gets one.
test("a caller that never sends its greeting is closed", async (t) => {
  const { ask, answers } = await setup(t, { openingMs: 50 });
  const { socket } = await ask();
  await once(socket, "close");
  assert.deepEqual(await answers(1), ["timed_out"]);
});

/**
 * Holds the four ends of two tunnels that are closed in one update, then lets them close one after the other. They
 * count in the order they were closed in: client and outside of the first, then of the second. Each log line tells
 * how many connections were still closing.
 */
const holdClosing = (order: readonly number[]) => `
  import { Socket } from "node:net";
  const held = [];
  const closing = new Set();
  const { _destroy } = Socket.prototype;
  const next = (order) => {
    if (!order.length) return;
    const { socket, close } = held[order[0]];
    socket.once("close", () => setImmediate(next, order.slice(1)));
    close();
  };
  Socket.prototype._destroy = function (error, done) {
    closing.add(this);
    this.once("close", () => closing.delete(this));
    const close = () => _destroy.call(this, error, done);
    if (held.length === 4) return close();
    held.push({ socket: this, close });
    if (held.length === 4) setImmediate(next, ${JSON.stringify(order)});
  };
  const send = process.send.bind(process);
  process.send = (message) =>
    send(message.entry ? { entry: { ...message.entry, closing: closing.size } } : message);
`;

// Why: a connection that stays open would keep a way out that the settings already took away. With each end once as the
// last to close, a log line that waits for only some of them comes too early.
for (const order of [
  [0, 1, 2, 3],
  [3, 2, 1, 0],
])
  test(`taking a host off the list closes its open connections before the log says so, order ${order}`, async (t) => {
    const kept = "kept.example.com";
    const { tunnel, ask, write, line, lines, reached } = await setup(t, {
      runs: [run([host, kept])],
      beforeStart: holdClosing(order),
    });
    const sockets = [await tunnel(), await tunnel()];
    const other = await ask(`${kept}:443`);
    assert.equal(reached.length, 2);
    const closed = [...sockets, ...reached].map((socket) => once(socket, "close"));
    write([run([kept])]);
    const applied = await line({ settings: "applied", closed: 2 });
    assert.equal(applied?.closing, 0, "the log said so while a connection was still closing");
    assert.deepEqual(
      lines().map(({ answer, settings }) => answer ?? settings),
      ["applied", "host_removed", "host_removed", "applied"],
    );
    await Promise.all(closed);
    assert.equal((await ask()).status, 403);
    assert.equal(other.socket.destroyed, false);
    const ended = once(other.socket, "close");
    write([]);
    await line({ settings: "applied", runs: 0, closed: 1 });
    await ended;
  });

// Why: a typing mistake must close the way out, not keep or widen the old one.
test("settings that can't be read allow nothing", async (t) => {
  const { tunnel, write, line, ask, changed } = await setup(t);
  const socket = await tunnel();
  const closed = once(socket, "close");
  write("{");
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
    assert.equal((await ask()).status, 200);
    await changed(() => write(bad));
    assert.equal((await ask()).status, 407, JSON.stringify(bad));
  }
});

// Why: a wrong start must be seen at once, since the runs only notice that nothing gets out.
test("the process says why it doesn't start", () => {
  const { status, stderr } = spawnSync(process.execPath, ["src/main.ts"], {
    cwd: new URL("../", import.meta.url),
    env: { FACTORY_PROXY_SETTINGS: "settings.json" },
    encoding: "utf8",
  });
  assert.equal(stderr, "Proxy stopped: FACTORY_PROXY_SETTINGS must be an absolute path\n");
  assert.equal(status, 1);
  const extra = spawnSync(process.execPath, ["src/main.ts", "/settings/other.json"], {
    cwd: new URL("../", import.meta.url),
    env: { FACTORY_PROXY_SETTINGS: "/settings" },
    encoding: "utf8",
    timeout: 5_000,
  });
  assert.equal(extra.stderr, "Proxy stopped: Unexpected arguments\n");
  assert.equal(extra.status, 1);
});

// A run can fill its share without ever sending a request.
test("idle connections count against the run before CONNECT", { timeout: 30_000 }, async (t) => {
  const { port, ask } = await setup(t);
  const idle: Socket[] = [];
  t.after(() => {
    for (const socket of idle) socket.destroy();
  });
  for (let i = 0; i < 256; i++) {
    const socket = connect(port, "127.0.0.1");
    idle.push(socket);
    await once(socket, "connect");
  }
  const extra = connect(port, "127.0.0.1");
  t.after(() => extra.destroy());
  const [reply] = await once(extra, "data", { signal: AbortSignal.timeout(2000) });
  assert.match(String(reply), /X-Proxy-Answer: too_many/);
  await once(extra, "close");
  for (const socket of idle) socket.destroy();
  // The proxy learns of each close on its own time. The test's own limit ends the wait.
  for (;;) {
    // A refusal can close before its reply reaches us, with or without a socket error.
    const asked = await ask().catch(({ code }: NodeJS.ErrnoException) =>
      assert.match(code ?? "", /^(ECONNRESET|EPIPE|ABORT_ERR)$/),
    );
    if (!asked) continue;
    if (asked.status === 200) break;
    assert.equal(asked.status, 503);
    asked.socket.destroy();
  }
});

// More callers than a run has places, and each with a login that would wait in the queue on a run's address.
for (const [what, closed] of [
  ["to a closed address", { closedAddresses: ["127.0.0.1"] }],
  ["from a closed network", { closedNetworks: ["127.0.0.0/8"] }],
] as const)
  test(`a connection ${what} ends at once, without an answer, a log line or a place`, {
    timeout: 30_000,
  }, async (t) => {
    const { port, lines, changed, write } = await setup(t, closed);
    const before = lines().length;
    const login = Buffer.from("unknown:").toString("base64");
    const received = await Promise.all(
      Array.from({ length: 300 }, async () => {
        const socket = connect(port, "127.0.0.1");
        t.after(() => socket.destroy());
        let bytes = 0;
        socket.on("data", (part) => {
          bytes += part.length;
        });
        socket.on("error", () => {});
        socket.write(`CONNECT ${host}:443 HTTP/1.1\r\nProxy-Authorization: Basic ${login}\r\n\r\n`);
        await new Promise((done) => socket.once("close", done));
        return bytes;
      }),
    );
    assert.deepEqual(new Set(received), new Set([0]));
    // Anything said about them comes before this line.
    const last = await changed(() => write([]));
    assert.deepEqual(lines().slice(before), [last]);
  });

// Even a valid greeting can be split into thousands of tiny records.
test("a greeting may span at most 16 TLS records", async (t) => {
  const { ask, answers, dialled } = await setup(t);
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
  socket.write(split(17));
  for await (const _chunk of socket) assert.fail("greeting reached the upstream");
  assert.deepEqual(await answers(1), ["wrong_greeting"]);
  assert.deepEqual(dialled(), []);
  const allowed = await ask();
  allowed.socket.write(split(16));
  await once(allowed.socket, "data");
});

// Why: one runner's broken, half-written, foreign or unreadable file must withdraw only its own runs and close only its tunnels.
test("a broken, half-written, unreadable or foreign project file closes only its own tunnels", async (t) => {
  const { ask, tunnel, write, folder, line, lines, changed } = await setup(t, { second: true });
  const peer = await tunnel();
  const victim = await tunnel("other:");
  const target = join(folder, projectFile);

  // Half-written JSON closes the second project's open tunnel without disturbing the first.
  const closed = once(victim, "close");
  const mark = lines().length;
  write('{"version":1,"runs":[{"tokenSha256":', projectFile);
  await line({ settings: "refused", runs: 1, closed: 1 }, mark);
  await closed;
  assert.equal((await ask(undefined, "other:")).status, 407);
  assert.equal(peer.destroyed, false);
  assert.equal((await ask()).status, 200);

  // Foreign JSON content is refused for that project only.
  await changed(() => write('{"projectId":"00000000-0000-4000-8000-000000000002"}', projectFile));
  assert.equal((await ask(undefined, "other:")).status, 407);
  assert.equal((await ask()).status, 200);

  // Restoring the project file reopens it.
  await changed(() => write([run([host], { tokenSha256: sha256("other") })], projectFile));
  assert.equal((await ask(undefined, "other:")).status, 200);

  // Unreadable permissions (when non-root) and a non-regular entry both withdraw only that project.
  if (process.getuid?.() !== 0) {
    await changed(() => chmodSync(target, 0o000));
    try {
      assert.equal((await ask(undefined, "other:")).status, 407);
      assert.equal((await ask()).status, 200);
    } finally {
      await changed(() => chmodSync(target, 0o600));
    }
    assert.equal((await ask(undefined, "other:")).status, 200);
  }
  await changed(() => {
    unlinkSync(target);
    mkdirSync(target);
  });
  assert.equal((await ask(undefined, "other:")).status, 407);
  assert.equal(peer.destroyed, false);
  assert.equal((await ask()).status, 200);
});

// Why: adding a project while the factory runs must open its host promptly, and removing its file must close its tunnels.
test("a new project file opens its host within a second, and removing it closes its open tunnels", async (t) => {
  const { ask, tunnel, write, folder, line, lines } = await setup(t);
  const peer = await tunnel();

  const beforeAdd = lines().length;
  const started = Date.now();
  write([run([host], { tokenSha256: sha256("added") })], projectFile);
  await line({ settings: "applied", runs: 2, closed: 0 }, beforeAdd);
  assert.ok(Date.now() - started < 1_000, "new project file took at least a second");
  const added = await tunnel("added:");

  const closed = once(added, "close");
  const beforeRemove = lines().length;
  const removed = Date.now();
  unlinkSync(join(folder, projectFile));
  await line({ settings: "applied", runs: 1, closed: 1 }, beforeRemove);
  await closed;
  assert.ok(Date.now() - removed < 1_000, "removal took at least a second");
  assert.equal((await ask(undefined, "added:")).status, 407);
  assert.equal(peer.destroyed, false);
  assert.equal((await ask()).status, 200);
});

// Why: the folder is a trust boundary; symbolic links and non-project filenames must never open a host.
test("symbolic links and names that aren't a project's file are refused", async (t) => {
  const away = mkdtempSync(join(tmpdir(), "proxy-away-"));
  t.after(() => rmSync(away, { recursive: true, force: true }));
  const sneaky = JSON.stringify({ version: 1, runs: [run([host], { tokenSha256: sha256("sneaky") })] });
  const linkedRun = JSON.stringify({ version: 1, runs: [run([host], { tokenSha256: sha256("linked") })] });
  const outsideFile = join(away, "valid.json");
  writeFileSync(outsideFile, linkedRun);

  const { ask, folder, line, lines } = await setup(t);
  for (const foreign of [
    "other.json",
    "00000000-0000-4000-8000-00000000000A.json",
    `${projectFile}.partial`,
    ".settings.json",
  ]) {
    writeFileSync(join(folder, foreign), sneaky);
  }
  assert.equal((await ask(undefined, "sneaky:")).status, 407);

  const mark = lines().length;
  symlinkSync(outsideFile, join(folder, projectFile));
  await line({ settings: "refused", runs: 1, closed: 0 }, mark);
  assert.equal((await ask(undefined, "linked:")).status, 407);
  assert.equal((await ask()).status, 200);

  // A symlinked settings folder itself is also refused.
  const linked = await setup(t, {
    settingsPath: (real) => {
      const link = join(away, "folder-link");
      symlinkSync(real, link);
      return link;
    },
  });
  assert.equal((await linked.line({ settings: "refused", runs: 0, closed: 0 })).ready, undefined);
  assert.equal((await linked.ask()).status, 407);
});

// Why: standalone callers may still point FACTORY_PROXY_SETTINGS at a single file created after start.
test("a single settings file created after start is applied when written and refused if replaced by a link", async (t) => {
  const away = mkdtempSync(join(tmpdir(), "proxy-file-"));
  t.after(() => rmSync(away, { recursive: true, force: true }));
  const { ask, write, folder, line, lines } = await setup(t, { singleFile: true, empty: true });
  await line({ settings: "refused", runs: 0, closed: 0 });
  assert.equal((await ask()).status, 407);

  const mark = lines().length;
  write([run([host])]);
  await line({ settings: "applied", runs: 1, closed: 0 }, mark);
  assert.equal((await ask()).status, 200);

  const outsideFile = join(away, "settings.json");
  writeFileSync(outsideFile, JSON.stringify({ version: 1, runs: [run([host])] }));
  const before = lines().length;
  unlinkSync(join(folder, "settings.json"));
  symlinkSync(outsideFile, join(folder, "settings.json"));
  await line({ settings: "refused" }, before);
  assert.equal((await ask()).status, 407);
});

// A move must not transfer a live tunnel, even if a new connection would be allowed.
test("moving a run to another file closes its old tunnel", async (t) => {
  const { folder, tunnel, ask, changed } = await setup(t);
  const closed = once(await tunnel(), "close");
  const report = await changed(() => renameSync(join(folder, "settings.json"), join(folder, projectFile)));
  assert.equal(report.closed, 1);
  await closed;
  assert.equal((await ask()).status, 200);
});

// File order must never choose between two host lists for the same login and network.
test("a duplicate run in two files loses both lists and its tunnel", async (t) => {
  const { write, tunnel, ask, line, lines } = await setup(t);
  const closed = once(await tunnel(), "close");
  const mark = lines().length;
  write([run(["other.example.org"]), run([host], { tokenSha256: sha256("peer") })], projectFile);
  assert.equal((await line({ settings: "refused", closed: 1 }, mark)).runs, 1);
  assert.equal((await ask()).status, 407);
  assert.equal((await ask("other.example.org:443")).status, 407);
  assert.equal((await ask(undefined, "peer:")).status, 200);
  await closed;
});

for (const singleFile of [true, false]) {
  test(`replacing the settings ${singleFile ? "file" : "folder"} with the other kind withdraws access`, async (t) => {
    const { ask, folder, tunnel, line, lines } = await setup(t, { singleFile });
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
    assert.equal((await line({ settings: "refused", closed: 1 }, mark)).runs, 0);
    assert.equal((await ask()).status, 407);
    await closed;
  });
}

// A partial scan could miss a duplicate in the last file.
for (const [limit, count, size] of [
  ["64 files", 63, 24],
  ["4 MiB", 3, 1 << 20],
  ["128 entries", 127, 0],
] as const) {
  test(`the proxy refuses a folder when adding a file exceeds ${limit}`, async (t) => {
    const data = '{"version":1,"runs":[]}'.padEnd(size);
    const { ask, write, changed } = await setup(t, {
      settingsPath: (folder) => {
        for (let i = 0; i < count; i++) writeFileSync(join(folder, size ? `${randomUUID()}.json` : randomUUID()), data);
        return folder;
      },
    });
    assert.equal((await ask()).status, 200);
    assert.equal((await changed(() => write(data, projectFile))).runs, 0);
    assert.equal((await ask()).status, 407);
  });
}

test("missing reports time out and a stopped child ends the wait", async (t) => {
  const { child, line } = await setup(t);
  await assert.rejects(line({ runs: 23 }), /timed out/);
  const stopped = line({ runs: 23 });
  child.kill();
  await assert.rejects(stopped, /exited/);
});

// Simulate growth between fstat and read. An unbounded read would consume a complete valid document.
test("a file that outgrows its measured size is refused", async (t) => {
  const { ask } = await setup(t, {
    beforeStart: `
    import fs from "node:fs";
    import { syncBuiltinESMExports } from "node:module";
    const stat = fs.fstatSync;
    fs.fstatSync = (...args) => { const info = stat(...args); info.size--; return info; };
    syncBuiltinESMExports();`,
  });
  assert.equal((await ask()).status, 407);
});

// Trigger one poll before CONNECT and count file reads in the child.
test("unchanged settings are read once across polls and unknown connections", async (t) => {
  const { ask, answers } = await setup(t, {
    beforeStart: `
    import fs from "node:fs";
    import { syncBuiltinESMExports } from "node:module";
    let polling = true;
    const observe = (method, always) => {
      const call = fs[method];
      fs[method] = (...args) => {
        if (always || !polling) process.send({entry:{answer:method}});
        return call(...args);
      };
      syncBuiltinESMExports();
    };
    observe("readSync", true);
    observe("readFileSync", true);
    observe("openSync", false);
    const every = globalThis.setInterval;
    globalThis.setInterval = (poll, ms) => {
      polling = false;
      return every(() => { polling = true; poll(); polling = false; }, ms);
    };`,
  });
  assert.equal((await ask(undefined, "unknown:")).status, 407);
  assert.deepEqual(await answers(2), ["readSync", "no_run"]);
});

// Hold the poll and the refusal timers separately. Report each CONNECT after the proxy has handled it.
const holdPoll = `
  import { Server } from "node:http";
  import { mock } from "node:test";
  mock.timers.enable({ apis: ["setTimeout"] });
  let now = 0, requests = 0, first;
  performance.now = () => now;
  const listen = Server.prototype.listen;
  Server.prototype.listen = function (...args) {
    this.on("connect", (_, socket) => {
      first ??= socket;
      process.send({ entry: { request: ++requests, written: socket.bytesWritten } });
    });
    return listen.apply(this, args);
  };
  globalThis.setInterval = (poll) => process.on("message", (action) => {
    if (action === "close") return first.destroy();
    if (action.poll !== undefined) {
      now += action.poll;
      return poll();
    }
    now += action;
    mock.timers.tick(action);
    process.send({ entry: { now } });
  });
`;

// A run's container may connect before the next poll has read its settings, and tools don't ask twice.
test("a run that connects right after its settings were written waits for one poll", async (t) => {
  const { ask, child, line, resolved, write } = await setup(t, { runs: [], beforeStart: holdPoll });
  write([run([host])]);
  const reply = ask();
  assert.equal((await line({ request: 1 })).written, 0);
  assert.deepEqual(resolved(), []);
  child.send({ poll: 0 });
  assert.equal((await reply).status, 200);
});

test("a full login queue refuses overflow, leaves room for known runs and frees a slot on close", async (t) => {
  const { ask, child, line, write } = await setup(t, { beforeStart: holdPoll });
  const unknown = () => ask(undefined, "added:");
  const first = unknown();
  await line({ request: 1 });
  const limit = 32;
  const waiting = Array.from({ length: limit - 1 }, unknown);
  await line({ request: limit });
  const overflow = unknown();
  await line({ answer: "no_run" });
  assert.equal((await overflow).status, 407);
  assert.equal((await ask()).status, 200);

  child.send("close");
  await assert.rejects(first, { code: "ABORT_ERR" });
  await line({ answer: "broken" });
  write([run([host], { tokenSha256: sha256("added") })], projectFile);
  waiting.push(unknown());
  await line({ request: limit + 3 }); // Overflow, known run, replacement.
  child.send({ poll: 0 });
  for (const reply of waiting) assert.equal((await reply).status, 200);
});

test("each unknown login times out after a second even without a poll", async (t) => {
  const { ask, child, line, write } = await setup(t, { runs: [], beforeStart: holdPoll });
  const first = ask();
  await line({ request: 1 });
  child.send(1);
  await line({ now: 1 });
  const second = ask();
  await line({ request: 2 });
  child.send(999);
  await line({ answer: "no_run" });
  assert.equal((await first).status, 407);
  write([run([host])]);
  child.send({ poll: 0 });
  assert.equal((await second).status, 200);
});

// A slow synchronous scan can finish before the refusal timer gets to run.
test("a poll that finishes at the login deadline cannot admit the run", async (t) => {
  const { ask, child, line, resolved, write } = await setup(t, { runs: [], beforeStart: holdPoll });
  const reply = ask();
  await line({ request: 1 });
  write([run([host])]);
  child.send({ poll: 1000 });
  assert.equal((await reply).status, 407);
  assert.deepEqual(resolved(), []);
});

// Why: polls come every 500 ms and take time. A login that arrives just after one is older than that at the next.
test("a login that came right after a poll is still there when the next one ends late", async (t) => {
  const { ask, child, line, write } = await setup(t, { runs: [], beforeStart: holdPoll });
  const reply = ask();
  await line({ request: 1 });
  write([run([host])]);
  child.send({ poll: 510 });
  assert.equal((await reply).status, 200);
});
