import assert from "node:assert/strict";
import { once } from "node:events";
import { readFileSync } from "node:fs";
import { createServer as createHttpServer } from "node:http";
import { createServer, connect as dial, type Socket } from "node:net";
import { join } from "node:path";
import { text } from "node:stream/consumers";
import { pipeline } from "node:stream/promises";
import { type TestContext, test } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import type { ProjectId } from "@acharapakha/factory-contracts";
import { initTelemetry, withSpan } from "@acharapakha/factory-platform/otel";
import { encodeAccount } from "@nats-io/jwt";
import { connect, credsAuthenticator, headers, type NatsConnection } from "@nats-io/transport-node";
import { type Bus, connectBus } from "../src/index.ts";
import { createAccount, issueCredentials, pushAccount, rotateAccount } from "../src/provision.ts";

const setting = (name: string) => {
  const value = process.env[name];
  assert.ok(value, `${name} is not set`);
  return value;
};
const servers = `127.0.0.1:${setting("NATS_PORT")}`;
const anonymousPort = Number(setting("NATS_ANONYMOUS_PORT"));
const secret = (text: string) => ({ revealText: () => text });
const provisioning = (file: string) => secret(readFileSync(join(setting("NATS_PROVISIONING"), file), "utf8"));
const admin = {
  servers,
  systemCredentials: provisioning("sys.creds"),
  operatorSigningSeed: provisioning("operator-signing.nk"),
};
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
async function open(t: TestContext, issued: Issued, server = servers) {
  const bus = await connectBus({ servers: server, ...issued });
  t.after(() => bus.drain());
  return bus;
}
async function raw(t: TestContext, { credentials }: Pick<Issued, "credentials">) {
  const authenticator = credsAuthenticator(new TextEncoder().encode(credentials.revealText()));
  const nc = await connect({ servers, authenticator });
  t.after(() => nc.close());
  return nc;
}
/** Counts wakes. A test awaits its own wake, never the absence of another. */
async function counter(bus: Bus) {
  const seen = { count: 0, unsubscribe: async () => {}, reaches: async (_: number) => {} };
  seen.unsubscribe = await bus.subscribeWake(topic, () => {
    seen.count++;
  });
  seen.reaches = async (count) => {
    for (const end = Date.now() + 5000; seen.count < count && Date.now() < end; ) await delay(5);
    assert.equal(seen.count, count);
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
async function route(t: TestContext) {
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
  proxy.listen(0, "127.0.0.1");
  await once(proxy, "listening");
  t.after(() => proxy.close());
  const address = proxy.address();
  assert.ok(address && typeof address === "object");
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
async function collector(t: TestContext) {
  const spans: { name: string; attributes: { key: string; value: { stringValue?: string } }[] }[] = [];
  const server = createHttpServer(async (request, response) => {
    const { resourceSpans } = JSON.parse(await text(request));
    for (const { scopeSpans } of resourceSpans) for (const scope of scopeSpans) spans.push(...scope.spans);
    response.end("{}");
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => server.close());
  const address = server.address();
  assert.ok(address && typeof address === "object");
  return { spans, url: `http://127.0.0.1:${address.port}/v1/traces` };
}
async function recovered(bus: Bus) {
  for (const end = Date.now() + 10_000; Date.now() < end; await delay(20)) {
    try {
      return await bus.publishWake(topic);
    } catch {}
  }
  assert.fail("The bus did not recover");
}

// Both accounts use the same subject, so only the account keeps the projects apart.
test("each project receives only its own wake on a shared subject", async (t) => {
  const [first, second] = [await provision(p1), await provision(p2)];
  const reader = await open(t, first.api);
  const [seen1, seen2] = [await counter(reader), await counter(await open(t, second.api))];
  const [bus1, bus2] = [await open(t, first.worker), await open(t, second.worker)];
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
  assert.deepEqual([seen1.count, seen2.count], [2, 1]);
});

// The server answers some system requests inside any account unless the user is denied them.
test("project identities cannot reach system, JetStream, reply, wildcard or undeclared subjects", async (t) => {
  const { api, worker } = await provision(p1);
  const [reader, publisher] = [await raw(t, api), await raw(t, worker)];
  for (const nc of [reader, publisher]) {
    for (const target of [
      "$SYS.REQ.USER.INFO",
      "$SYS.REQ.ACCOUNT.PING.CONNZ",
      "$JS.API.INFO",
      "_INBOX.reply",
      "wake.lease.denied",
    ]) {
      assert.match(await refusal(nc, () => nc.publish(target)), /Permissions Violation for Publish/);
    }
    for (const target of ["$SYS.>", "_INBOX.reply", ">", "wake.>", "wake.*.*", "wake.lease.denied"]) {
      const subscribe = () => nc.subscribe(target, { callback() {} });
      assert.match(await refusal(nc, subscribe), /Permissions Violation for Subscription/);
    }
  }
  // The account caps a payload far below the broker default.
  assert.equal(publisher.info?.max_payload, 1024);
  assert.match(await refusal(reader, () => reader.publish(subject)), /Permissions Violation for Publish/);
});

// The bus parses what the server accepts. A valid credential does not make a payload trustworthy.
test("the wire carries only identifiers and a malformed wake is never handled", async (t) => {
  const { spans, url } = await collector(t);
  const telemetry = initTelemetry({
    serviceName: "worker",
    servingBuild: "build-1.2.3",
    deploymentEnv: "local",
    captureContent: false,
    traces: { mode: "otlp_http", url },
    logs: { mode: "disabled" },
    scanner: { scan: async () => ({ ok: true, value: [] }) },
  });
  assert.ok(telemetry.ok);
  t.after(() => telemetry.value.shutdown());
  const { api, worker } = await provision(p1);
  const [bus, nc] = [await open(t, worker), await raw(t, worker)];
  const seen = await counter(await open(t, api));
  const wire = nc.subscribe(subject, { max: 1 });
  await nc.flush();
  await withSpan("outbox.relay", { projectId: p1 }, () => bus.publishWake(topic, "event-1"));
  for await (const msg of wire) {
    assert.deepEqual(msg.json(), { projectId: p1, topic, eventId: "event-1" });
    assert.deepEqual(msg.headers?.keys(), ["traceparent"]);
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
  assert.equal(rejected.length, 9);
});

// A broker without accounts accepts every credential, so a successful login proves nothing.
test("a broker that does not confirm the account is refused", async (t) => {
  const { api } = await provision(p1);
  await assert.rejects(open(t, api, `127.0.0.1:${anonymousPort}`), /Bus account not verified/);
});

// The client library resubscribes on its own, before the application learns that it reconnected.
test("a reconnected bus serves only its verified account", async (t) => {
  const { worker } = await provision(p1);
  const path = await route(t);
  const bus = await open(t, worker, path.server);
  const seen = await counter(bus);

  path.switchTo(undefined);
  await delay(100);
  // The relay must learn at once that an offline publish failed.
  await assert.rejects(bus.publishWake(topic), /Bus unavailable/);
  path.switchTo(Number(setting("NATS_PORT")));
  await recovered(bus);
  await seen.reaches(1);

  // An unauthenticated broker accepts any credential and could deliver well-formed wakes.
  const hostile = await connect({ servers: `127.0.0.1:${anonymousPort}` });
  t.after(() => hostile.close());
  let closed = false;
  void bus.closed.then(() => {
    closed = true;
  });
  path.switchTo(anonymousPort);
  for (const end = Date.now() + 10_000; !closed && Date.now() < end; await delay(5)) {
    hostile.publish(subject, JSON.stringify({ projectId: p1, topic }));
  }
  assert.ok(closed);
  assert.equal(seen.count, 1);
});

// The client library abandons an unanswered flush when it closes, which would strand the relay.
test("work in flight fails when the bus closes", async (t) => {
  const { worker } = await provision(p1);
  const path = await route(t);
  for (const act of [
    (bus: Bus) => bus.publishWake(topic),
    (bus: Bus) => bus.subscribeWake(topic, () => {}),
    (_: Bus, unsubscribe: () => Promise<void>) => unsubscribe(),
  ]) {
    path.switchTo(Number(setting("NATS_PORT")));
    const bus = await open(t, worker, path.server);
    const pending = act(bus, await bus.subscribeWake(topic, () => {})).then(
      () => "succeeded",
      () => "failed",
    );
    path.switchTo(undefined);
    await delay(100);
    await bus.drain();
    assert.equal(await Promise.race([pending, delay(1000, "still waiting")]), "failed", act.toString());
  }
});

// A crash can resume an older provisioning step after a rotation has finished.
test("rotation ends the old credentials and cannot be undone by a stale retry", async (t) => {
  const { account, api, worker } = await provision(p1);
  const system = await raw(t, { credentials: admin.systemCredentials });
  let writes = 0;
  system.subscribe("$SYS.REQ.CLAIMS.UPDATE", {
    callback() {
      writes++;
    },
  });
  await system.flush();
  // A repeated push that still wrote could overwrite a rotation that finished after its check.
  await pushAccount(admin, account);
  const [reader, publisher] = [await open(t, api), await open(t, worker)];
  const rotated = rotateAccount(account);
  await pushAccount(admin, rotated.account);
  await system.flush();
  assert.equal(writes, 1);
  await Promise.all([reader.closed, publisher.closed]);
  await assert.rejects(pushAccount(admin, account), /Account conflict/);
  await assert.rejects(pushAccount(admin, rotateAccount(account).account), /Account conflict/);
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
    assert.equal(stored.string(), token);
    await assert.rejects(pushAccount(admin, rotateAccount(unclear).account), /Account conflict/);
  }
  const next = await identities(rotated);
  const seen = await counter(await open(t, next.api));
  await (await open(t, next.worker)).publishWake(topic);
  await seen.reaches(1);
});
