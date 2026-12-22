// Runs inside check-network.ts's temporary containers, which stand in for the future
// services. Modes: `probe <json>` answers each question from where the container sits,
// `listen` is something to connect to, and `proxy` adds a stand-in egress proxy.
import { lookup } from "node:dns/promises";
import { createServer, connect as open, type Socket } from "node:net";

export type Probe =
  | { kind: "tcp"; host: string; port: number }
  | { kind: "resolve"; host: string }
  | { kind: "tunnel"; proxy: string; token: string; target: string }
  | { kind: "postgres"; host: string; port: number; database: string }
  | { kind: "nats"; host: string; port: number };

/** Sends `hello` once connected; resolves with what came back up to `done`, or "" on failure. */
function talk(host: string, port: number, hello: Buffer | string, done: (reply: string) => boolean) {
  return new Promise<string>((resolve) => {
    let reply = "";
    const socket = open({ host, port }, () => socket.write(hello));
    const finish = () => {
      socket.destroy();
      resolve(reply);
    };
    socket.setTimeout(1500, finish).on("error", finish).on("close", finish);
    socket.on("data", (chunk) => {
      reply += chunk.toString("latin1");
      if (done(reply)) finish();
    });
  });
}

// A protocol 3.0 startup message that names a real role and offers no password.
function startup(database: string) {
  const body = Buffer.from(`user\0factory_app\0database\0${database}\0\0`);
  const head = Buffer.alloc(8);
  head.writeInt32BE(body.length + 8, 0);
  head.writeInt32BE(196608, 4);
  return Buffer.concat([head, body]);
}

export async function answer(probe: Probe): Promise<boolean | string> {
  if (probe.kind === "tcp") {
    return new Promise((resolve) => {
      const socket = open(probe);
      const finish = (opened: boolean) => {
        socket.destroy();
        resolve(opened);
      };
      socket.setTimeout(1500, () => finish(false));
      socket.on("connect", () => finish(true)).on("error", () => finish(false));
    });
  }
  if (probe.kind === "resolve") {
    return lookup(probe.host, 4).then(
      (found) => found.address,
      () => "",
    );
  }
  if (probe.kind === "tunnel") {
    const request = `CONNECT ${probe.target} HTTP/1.1\r\nProxy-Authorization: ${probe.token}\r\n\r\n`;
    const reply = await talk(probe.proxy, 3128, request, (text) => text.endsWith("stub\n") || /^HTTP\S+ 4/.test(text));
    const status = reply.split(" ")[1] ?? "";
    return status === "200" && !reply.endsWith("stub\n") ? "200 without the destination's greeting" : status;
  }
  // True only when the server itself says that a login is missing.
  if (probe.kind === "postgres") {
    const reply = await talk(probe.host, probe.port, startup(probe.database), (text) => text.length >= 9);
    return reply.startsWith("R") && reply.charCodeAt(8) !== 0;
  }
  const reply = await talk(probe.host, probe.port, "CONNECT {}\r\nPING\r\n", (text) => /-ERR|PONG/.test(text));
  return reply.includes("Authorization Violation");
}

// The stand-in refuses what the real proxy must: a wrong token, a revoked run and a
// destination off the allowlist.
function tunnel(client: Socket, [allow, valid, revoked]: string[]) {
  client.once("data", (chunk) => {
    const [line = "", ...headers] = chunk.toString("latin1").split("\r\n");
    const target = line.split(" ")[1] ?? "";
    const token = headers.find((h) => h.startsWith("Proxy-Authorization: "))?.slice(21);
    const refuse = (status: number) => client.end(`HTTP/1.1 ${status} Refused\r\n\r\n`);
    if (token !== valid && token !== revoked) return refuse(407);
    if (token === revoked || target !== allow) return refuse(403);
    const [host = "", port] = target.split(":");
    const upstream = open({ host, port: Number(port) }, () => {
      client.write("HTTP/1.1 200 OK\r\n\r\n");
      upstream.pipe(client).pipe(upstream);
    });
    upstream.on("error", () => refuse(502));
  });
  client.on("error", () => {});
}

if (import.meta.main) {
  const [mode, ...rest] = process.argv.slice(2);
  if (mode === "probe") {
    console.log(JSON.stringify(await Promise.all((JSON.parse(rest[0] ?? "[]") as Probe[]).map(answer))));
  } else {
    createServer((socket) => socket.on("error", () => {}).end("stub\n")).listen(9000);
    if (mode === "proxy") createServer((client) => tunnel(client, rest)).listen(3128);
  }
}
