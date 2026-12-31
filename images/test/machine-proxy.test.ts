// The factory's proxy as a real process on this computer, started and stopped by the factory's supervisor. It needs
// neither Docker nor the internet: a preload answers for the resolver, and leads the one public address to a server here.
import { afterEach, expect, it } from "bun:test";
import { createHash } from "node:crypto";
import { once } from "node:events";
import { mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { createServer, request } from "node:http";
import { type AddressInfo, connect } from "node:net";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { machineProxy } from "../../deploy/local/gate.ts";
import { type Program, supervise } from "../../deploy/local/supervisor.ts";

const root = resolve(import.meta.dirname, "../..");
const token = "a-run";
const addresses = {
  "allowed.example.org": "93.184.215.14",
  "lan.example.org": "192.168.1.1",
  "factory.example.org": "127.0.0.1",
  "metadata.example.org": "169.254.169.254",
};
const cleanup: (() => unknown)[] = [];
afterEach(async () => {
  for (const step of cleanup.splice(0).reverse()) await step();
});

const outside = (port: number) =>
  `data:text/javascript,${encodeURIComponent(`
  import dns from "node:dns/promises";
  import { syncBuiltinESMExports } from "node:module";
  import net from "node:net";
  const { connect } = net;
  dns.lookup = async (host) => [{ address: ${JSON.stringify(addresses)}[host], family: 4 }];
  net.connect = ({ host }) => {
    if (host !== "${addresses["allowed.example.org"]}") throw new Error("The proxy dialled " + host);
    return connect(${port}, "127.0.0.1");
  };
  syncBuiltinESMExports();
`)}`;

/** One factory's proxy: starts it and gives its port and process, and a stop that settles once everything has ended. */
async function start(server: number) {
  const settings = realpathSync(mkdtempSync(join(tmpdir(), "machine-proxy-")));
  cleanup.push(() => rmSync(settings, { recursive: true, force: true }));
  const tokenSha256 = createHash("sha256").update(token).digest("hex");
  writeFileSync(
    join(settings, "settings.json"),
    JSON.stringify({ version: 1, runs: [{ tokenSha256, proxyAddress: "127.0.0.1", hosts: "any" }] }),
  );
  const runner = mkdtempSync(join(tmpdir(), "machine-runner-"));
  cleanup.push(() => rmSync(runner, { recursive: true, force: true }));
  const portFile = join(runner, "port");
  const program = machineProxy(root, settings, {}, portFile);
  const [, ...args] = program.command;
  const stop = new AbortController();
  const ready = Promise.withResolvers<void>();
  let pid = 0;
  let port = 0;
  const over = supervise({
    programs: [
      {
        ...program,
        command: ["node", "--import", outside(server), ...args],
        env: { ...program.env, PATH: process.env.PATH ?? "" },
        onLine: (line) => {
          port ||= JSON.parse(line).port;
        },
      } satisfies Program,
    ],
    signal: stop.signal,
    report: () => {},
    running: (all) => {
      pid ||= all[0]?.pid ?? 0;
    },
    onReady: () => ready.resolve(),
  });
  const end = () => {
    stop.abort();
    return over;
  };
  cleanup.push(() => end().catch(() => {}));
  await Promise.race([ready.promise, over]);
  return { pid, port, portFile, settings, end };
}

const ask = async (port: number, url: string) => {
  const headers = { "proxy-authorization": `Basic ${Buffer.from(`${token}:`).toString("base64")}` };
  const sent = request({ host: "127.0.0.1", port, path: url, headers, agent: false }).end();
  const [reply] = await once(sent, "response");
  let body = "";
  for await (const chunk of reply) body += chunk;
  return [reply.statusCode, body.trim()];
};

const connects = (port: number) =>
  new Promise<boolean>((done) => {
    const socket = connect(port, "127.0.0.1");
    socket.on("connect", () => done(true)).on("error", () => done(false));
    socket.on("connect", () => socket.destroy());
  });

it("lets a run out to an allowed address, refuses private ones and leaves nothing behind", async () => {
  const server = createServer((_, response) => response.end("the outside"));
  await once(server.listen(0, "127.0.0.1"), "listening");
  cleanup.push(() => server.close());
  const there = (server.address() as AddressInfo).port;

  const [one, two] = await Promise.all([start(there), start(there)]);
  expect(one.port).toBeGreaterThan(0);
  expect(one.port).not.toBe(two.port);
  // The runner reads the port from here.
  expect(readFileSync(one.portFile, "utf8")).toBe(String(one.port));
  expect(await ask(one.port, "http://allowed.example.org/")).toStrictEqual([200, "the outside"]);
  for (const host of ["lan.example.org", "factory.example.org", "metadata.example.org"] as const)
    expect(await ask(one.port, `http://${host}/`)).toStrictEqual([
      403,
      `403 Refused private address ${addresses[host]} for ${host}`,
    ]);

  await one.end();
  expect(() => process.kill(-one.pid, 0)).toThrow("ESRCH");
  expect(await connects(one.port)).toBe(false);
  expect(readdirSync(one.settings)).toStrictEqual(["settings.json"]);
  // The other factory's proxy goes on.
  expect(await ask(two.port, "http://allowed.example.org/")).toStrictEqual([200, "the outside"]);
});
