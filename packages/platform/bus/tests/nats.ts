import { afterEach, beforeAll, describe, expect, it } from "bun:test";
import { once } from "node:events";
import { readFileSync } from "node:fs";
import { createServer as createHttpServer } from "node:http";
import { createServer, connect as dial, type Socket } from "node:net";
import { join } from "node:path";
import { text } from "node:stream/consumers";
import { pipeline } from "node:stream/promises";
import { setTimeout as delay } from "node:timers/promises";
import type { ProjectId } from "@acharapakha/factory-contracts";
import { initTelemetry, withSpan } from "@acharapakha/factory-platform/otel";
import { encodeAccount } from "@nats-io/jwt";
import { connect, credsAuthenticator, headers, type NatsConnection } from "@nats-io/transport-node";
import { type Bus, connectBus, createAccount, issueCredentials, pushAccount, rotateAccount } from "../src/index.ts";

const setting = (name: string) => {
  const value = process.env[name];
  if (!value) expect.unreachable(`${name} is not set`);
  return value;
};
const secret = (text: string) => ({ revealText: () => text });
const provisioning = (file: string) => secret(readFileSync(join(setting("NATS_PROVISIONING"), file), "utf8"));
let servers: string;
let anonymousPort: number;
let admin: Parameters<typeof pushAccount>[0];
const topic = "lease.granted";
const subject = `wake.${topic}`;
const p1 = "10000000-0000-4000-8000-000000000001" as ProjectId;
const p2 = "20000000-0000-4000-8000-000000000002" as ProjectId;

type Issued = Awaited<ReturnType<typeof issueCredentials>>;
type Keys = ReturnType<typeof createAccount>;

async function provision(projectId: Keys["account"]["projectId"]) {
  const keys = createAccount(projectId);
  await pushAccount(admin, keys.account);
  return { account: keys.account, ...(await identities(keys)) };
}
async function identities(keys: Keys) {
  return {
    api: await issueCredentials(keys, "api", [topic]),
    worker: await issueCredentials(keys, "worker", [topic]),
  };
}
const cleanups: (() => unknown)[] = [];

async function cleanNats() {
  const errors: unknown[] = [];
  for (const cleanup of cleanups.splice(0).reverse()) {
    try {
      await cleanup();
    } catch (error) {
      errors.push(error);
    }
  }
  if (errors.length) throw new AggregateError(errors, "Test cleanup failed");
}

async function open(issued: Issued, server = servers) {
  const bus = await connectBus({ servers: server, ...issued });
  cleanups.push(() => bus.drain());
  return bus;
}
async function raw({ credentials }: Pick<Issued, "credentials">) {
  const authenticator = credsAuthenticator(new TextEncoder().encode(credentials.revealText()));
  const nc = await connect({ servers, authenticator });
  cleanups.push(() => nc.close());
  return nc;
}
/** Counts wakes. A test awaits its own wake, never the absence of another. */
async function counter(bus: Bus) {
  const seen = { count: 0, unsubscribe: async () => {}, reaches: async (_: number) => {} };
  seen.unsubscribe = await bus.subscribeWake(topic, () => {
    seen.count++;
  });
  seen.reaches = async (count) => {
    for (const end = Date.now() + 30_000; seen.count < count && Date.now() < end; ) await delay(5);
    if (seen.count !== count) expect.unreachable();
  };
  return seen;
}
/** Resolves once the server refuses the operation. */
async function refusal(nc: NatsConnection, act: () => void) {
  const status = nc.status();
  act();
  await nc.flush();
  for await (const event of status) if (event.type === "error") return event.error.message;
  return "connection closed";
}
async function* pauseAfterSubscribe(source: AsyncIterable<Buffer>) {
  for await (const chunk of source) {
    for (const line of chunk.toString().split(/(?<=\r\n)/)) {
      yield line;
      if (line.startsWith("SUB ")) await delay(100);
    }
  }
}
/** A severable path to a real broker, so a test controls when the client is offline and where it returns. */
async function route() {
  const sockets = new Set<Socket>();
  let target: number | undefined = Number(setting("NATS_PORT"));
  const proxy = createServer((client) => {
    if (target === undefined) return client.destroy();
    const upstream = dial(target, "127.0.0.1");
    for (const socket of [client, upstream]) sockets.add(socket);
    // Pausing after a subscription lets wakes arrive before the client can check who sent them.
    pipeline(client, pauseAfterSubscribe, upstream).catch(() => {});
    pipeline(upstream, client).catch(() => {});
  });
  cleanups.push(
    () =>
      new Promise<void>((resolve, reject) => {
        proxy.close((error) => (error ? reject(error) : resolve()));
        for (const socket of sockets) socket.destroy();
      }),
  );
  proxy.listen(0, "127.0.0.1");
  await once(proxy, "listening");
  const address = proxy.address();
  if (!(address && typeof address === "object")) expect.unreachable();
  return {
    server: `127.0.0.1:${address.port}`,
    switchTo(port: number | undefined) {
      target = port;
      for (const socket of sockets) socket.destroy();
      sockets.clear();
    },
  };
}
/** The names and error codes of exported spans. */
async function collector() {
  const spans: { name: string; attributes: { key: string; value: { stringValue?: string } }[] }[] = [];
  const server = createHttpServer(async (request, response) => {
    const { resourceSpans } = JSON.parse(await text(request));
    for (const { scopeSpans } of resourceSpans) for (const scope of scopeSpans) spans.push(...scope.spans);
    response.end("{}");
  });
  cleanups.push(
    () =>
      new Promise<void>((resolve, reject) => {
        server.close((error) => (error ? reject(error) : resolve()));
      }),
  );
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  if (!(address && typeof address === "object")) expect.unreachable();
  return { spans, url: `http://127.0.0.1:${address.port}/v1/traces` };
}
async function recovered(bus: Bus) {
  for (const end = Date.now() + 30_000; Date.now() < end; await delay(20)) {
    try {
      return await bus.publishWake(topic);
    } catch {}
  }
  expect.unreachable("The bus did not recover");
}

describe("NATS bus", () => {
  beforeAll(() => {
    servers = `127.0.0.1:${setting("NATS_PORT")}`;
    anonymousPort = Number(setting("NATS_ANONYMOUS_PORT"));
    admin = {
      servers,
      systemCredentials: provisioning("sys.creds"),
      operatorSigningSeed: provisioning("operator-signing.nk"),
    };
  });

  afterEach(cleanNats);

  // Both accounts use the same subject, so only the account keeps the projects apart.
  it("each project receives only its own wake on a shared subject", async () => {
    const [first, second] = [await provision(p1), await provision(p2)];
    const reader = await open(first.api);
    const [seen1, seen2] = [await counter(reader), await counter(await open(second.api))];
    const [bus1, bus2] = [await open(first.worker), await open(second.worker)];
    // The publisher is flushed before the other project publishes, so a leak would arrive first.
    await bus1.publishWake(topic);
    await bus2.publishWake(topic);
    await seen2.reaches(1);
    await bus1.publishWake(topic);
    await seen1.reaches(2);
    // Unsubscribing ends one handler and leaves the bus open for the next.
    await seen1.unsubscribe();
    const next = await counter(reader);
    await bus1.publishWake(topic);
    await next.reaches(1);
    expect([seen1.count, seen2.count]).toStrictEqual([2, 1]);
  });

  // The server answers some system requests inside any account unless the user is denied them.
  it("project identities cannot reach system, JetStream, reply, wildcard or undeclared subjects", async () => {
    const { api, worker } = await provision(p1);
    const [reader, publisher] = [await raw(api), await raw(worker)];
    for (const nc of [reader, publisher]) {
      for (const target of [
        "$SYS.REQ.USER.INFO",
        "$SYS.REQ.ACCOUNT.PING.CONNZ",
        "$JS.API.INFO",
        "_INBOX.reply",
        "wake.lease.denied",
      ]) {
        expect(await refusal(nc, () => nc.publish(target))).toMatch(/Permissions Violation for Publish/);
      }
      for (const target of ["$SYS.>", "_INBOX.reply", ">", "wake.>", "wake.*.*", "wake.lease.denied"]) {
        const subscribe = () => nc.subscribe(target, { callback() {} });
        expect(await refusal(nc, subscribe)).toMatch(/Permissions Violation for Subscription/);
      }
    }
    // The account caps a payload far below the broker default.
    if (publisher.info?.max_payload !== 1024) expect.unreachable();
    expect(await refusal(reader, () => reader.publish(subject))).toMatch(/Permissions Violation for Publish/);
  });

  // The bus parses what the server accepts. A valid credential does not make a payload trustworthy.
  it("the wire carries only identifiers and a malformed wake is never handled", async () => {
    const { spans, url } = await collector();
    const telemetry = initTelemetry({
      serviceName: "worker",
      servingBuild: "build-1.2.3",
      deploymentEnv: "local",
      captureContent: false,
      traces: { mode: "otlp_http", url },
      logs: { mode: "disabled" },
      scanner: { scan: async () => ({ ok: true, value: [] }) },
    });
    if (!telemetry.ok) expect.unreachable();
    cleanups.push(() => telemetry.value.shutdown());
    const { api, worker } = await provision(p1);
    const [bus, nc] = [await open(worker), await raw(worker)];
    const seen = await counter(await open(api));
    const wire = nc.subscribe(subject, { max: 1 });
    await nc.flush();
    await withSpan("outbox.relay", { projectId: p1 }, () => bus.publishWake(topic, "event-1"));
    for await (const msg of wire) {
      expect(msg.json()).toStrictEqual({ projectId: p1, topic, eventId: "event-1" });
      expect(msg.headers?.keys()).toStrictEqual(["traceparent"]);
    }
    await seen.reaches(1);

    const traceparent = `00-${"a".repeat(32)}-${"b".repeat(16)}-01`;
    const valid = JSON.stringify({ projectId: p1, topic });
    for (const payload of [
      "not json",
      JSON.stringify({ projectId: p1, topic, revision: 1 }),
      JSON.stringify({ projectId: p2, topic }),
      JSON.stringify({ projectId: p1, topic: "lease.denied" }),
    ]) {
      nc.publish(subject, payload);
    }
    nc.publish(subject, valid, { reply: subject });
    for (const [status, ...entries] of [
      [headers(), ["baggage", "customer=1"]],
      [headers(), ["traceparent", "customer"]],
      [headers(), ["traceparent", traceparent], ["traceparent", "customer"]],
      [headers(503, "customer"), ["traceparent", traceparent]],
    ] as const) {
      for (const [name, value] of entries) status.append(name, value);
      nc.publish(subject, valid, { headers: status });
    }
    await nc.flush();
    await bus.publishWake(topic);
    await seen.reaches(2);
    await telemetry.value.forceFlush();
    const rejected = spans.filter(({ name, attributes }) => {
      const error = attributes.find(({ key }) => key === "error.type");
      return name === "bus.wake.handle" && error?.value.stringValue === "invalid_request";
    });
    if (rejected.length !== 9) expect.unreachable();
  });

  // A broker without accounts accepts every credential, so a successful login proves nothing.
  it("a broker that does not confirm the account is refused", async () => {
    const { api } = await provision(p1);
    await expect(open(api, `127.0.0.1:${anonymousPort}`)).rejects.toThrow(/Bus account not verified/);
  });

  // The client library resubscribes on its own, before the application learns that it reconnected.
  it("a reconnected bus serves only its verified account", async () => {
    const { worker } = await provision(p1);
    const path = await route();
    const bus = await open(worker, path.server);
    const seen = await counter(bus);

    path.switchTo(undefined);
    await delay(100);
    // The relay must learn at once that an offline publish failed.
    await expect(bus.publishWake(topic)).rejects.toThrow(/Bus unavailable/);
    path.switchTo(Number(setting("NATS_PORT")));
    await recovered(bus);
    await seen.reaches(1);

    // An unauthenticated broker accepts any credential and could deliver well-formed wakes.
    const hostile = await connect({ servers: `127.0.0.1:${anonymousPort}` });
    cleanups.push(() => hostile.close());
    let closed = false;
    void bus.closed.then(() => {
      closed = true;
    });
    path.switchTo(anonymousPort);
    for (const end = Date.now() + 30_000; !closed && Date.now() < end; await delay(5)) {
      hostile.publish(subject, JSON.stringify({ projectId: p1, topic }));
    }
    if (!closed) expect.unreachable();
    if (seen.count !== 1) expect.unreachable();
  });

  // The client library abandons an unanswered flush when it closes, which would strand the relay.
  it("work in flight fails when the bus closes", async () => {
    const { worker } = await provision(p1);
    const path = await route();
    for (const act of [
      (bus: Bus) => bus.publishWake(topic),
      (bus: Bus) => bus.subscribeWake(topic, () => {}),
      (_: Bus, unsubscribe: () => Promise<void>) => unsubscribe(),
    ]) {
      path.switchTo(Number(setting("NATS_PORT")));
      const bus = await open(worker, path.server);
      const pending = act(bus, await bus.subscribeWake(topic, () => {})).then(
        () => "succeeded",
        () => "failed",
      );
      path.switchTo(undefined);
      await delay(100);
      await bus.drain();
      expect(await Promise.race([pending, delay(30_000, "still waiting", { ref: false })]), act.toString()).toBe(
        "failed",
      );
    }
  });

  // A crash can resume an older provisioning step after a rotation has finished.
  it("rotation ends the old credentials and cannot be undone by a stale retry", async () => {
    const { account, api, worker } = await provision(p1);
    const system = await raw({ credentials: admin.systemCredentials });
    let writes = 0;
    system.subscribe("$SYS.REQ.CLAIMS.UPDATE", {
      callback() {
        writes++;
      },
    });
    await system.flush();
    // A repeated push that still wrote could overwrite a rotation that finished after its check.
    await pushAccount(admin, account);
    const [reader, publisher] = [await open(api), await open(worker)];
    const rotated = rotateAccount(account);
    await pushAccount(admin, rotated.account);
    await system.flush();
    if (writes !== 1) expect.unreachable();
    await Promise.all([reader.closed, publisher.closed]);
    await expect(pushAccount(admin, account)).rejects.toThrow(/Account conflict/);
    await expect(pushAccount(admin, rotateAccount(account).account)).rejects.toThrow(/Account conflict/);
    // Stored claims that do not state one revision and one signing key are not safe to replace.
    for (const claims of [
      { tags: [], signing_keys: [account.signingKey] },
      { tags: ["revision:"], signing_keys: [account.signingKey] },
      { tags: ["revision:1"], signing_keys: [account.signingKey, rotated.account.signingKey] },
    ]) {
      const unclear = createAccount(p1).account;
      const signer = admin.operatorSigningSeed.revealText().trim();
      const token = await encodeAccount(p1, unclear.account, claims, { signer });
      await system.request("$SYS.REQ.CLAIMS.UPDATE", token);
      const stored = await system.request(`$SYS.REQ.ACCOUNT.${unclear.account}.CLAIMS.LOOKUP`);
      expect(stored.string()).toBe(token);
      await expect(pushAccount(admin, rotateAccount(unclear).account)).rejects.toThrow(/Account conflict/);
    }
    const next = await identities(rotated);
    const seen = await counter(await open(next.api));
    await (await open(next.worker)).publishWake(topic);
    await seen.reaches(1);
  });
});
