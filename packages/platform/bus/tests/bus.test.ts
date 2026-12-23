import assert from "node:assert/strict";
import { once } from "node:events";
import { createServer } from "node:net";
import { type TestContext, test } from "node:test";
import type { ProjectId } from "@acharapakha/factory-contracts";
import { connectBus } from "../src/index.ts";
import { createAccount, issueCredentials } from "../src/provision.ts";

const topic = "lease.granted";
const first = createAccount("10000000-0000-4000-8000-000000000001" as ProjectId);
const second = createAccount("20000000-0000-4000-8000-000000000002" as ProjectId);

/** Speaks enough of the protocol to confirm an account. It enforces nothing, so refusals come from the bus. */
async function permissiveBroker(t: TestContext, account: string, onPublish?: () => void) {
  const info = (fields: object) => `INFO ${JSON.stringify({ version: "2.15.4", max_payload: 1024, ...fields })}\r\n`;
  const server = createServer((socket) => {
    socket.on("error", () => {}).write(info({ nonce: "nonce" }));
    socket.on("data", (data) => {
      if (data.toString().includes("PUB wake.")) onPublish?.();
      for (const _ of data.toString().matchAll(/^PING\r\n/gm))
        socket.write(`PONG\r\n${info({ remote_account: account })}`);
    });
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => server.close());
  const address = server.address();
  assert.ok(address && typeof address === "object");
  return `127.0.0.1:${address.port}`;
}

// Crossed secrets authenticate correctly on the server, so only the provisioned identity exposes them.
test("refuses a swapped credential before connecting", async () => {
  const { identity } = await issueCredentials(first, "api", [topic]);
  for (const { credentials } of [
    await issueCredentials(second, "api", [topic]),
    await issueCredentials(first, "worker", [topic]),
  ]) {
    await assert.rejects(connectBus({ servers: "127.0.0.1:1", credentials, identity }), /Unexpected bus identity/);
  }
});

// A broker reports a refused publish out of band, so the bus must reject it for the relay to notice.
test("rejects topics outside the signed credential", async (t) => {
  const servers = await permissiveBroker(t, first.account.account);
  const reader = await connectBus({ servers, ...(await issueCredentials(first, "api", [topic])) });
  const publisher = await connectBus({ servers, ...(await issueCredentials(first, "worker", [topic])) });
  t.after(() => Promise.all([reader.drain(), publisher.drain()]));
  await assert.rejects(reader.publishWake(topic), { message: "Wake topic not permitted", nonRetryable: true });
  await assert.rejects(publisher.publishWake("lease.denied"), /Wake topic not permitted/);
  await assert.rejects(
    reader.subscribeWake("lease.*", () => {}),
    /Wake topic not permitted/,
  );
});

// Shutdown and rotation can both drain the same bus.
test("draining twice succeeds", async (t) => {
  const servers = await permissiveBroker(t, first.account.account);
  const bus = await connectBus({ servers, ...(await issueCredentials(first, "api", [topic])) });
  await Promise.all([bus.drain(), bus.drain()]);
  await bus.drain();
});

// A cancelled flush must not be reported as broker confirmation.
test("wake publishing observes cancellation before sending and during the flush", async (t) => {
  const controller = new AbortController();
  let publishes = 0;
  const servers = await permissiveBroker(t, first.account.account, () => {
    publishes++;
    controller.abort();
  });
  const config = await issueCredentials(first, "worker", [topic]);
  const bus = await connectBus({ servers, ...config });
  t.after(() => bus.drain());
  await assert.rejects(bus.publishWake(topic, "event", controller.signal), { name: "AbortError" });
  await assert.rejects(bus.publishWake(topic, "event", controller.signal), { name: "AbortError" });
  assert.equal(publishes, 1);
});

test("bus reports its provisioned project", async (t) => {
  const servers = await permissiveBroker(t, first.account.account);
  const config = await issueCredentials(first, "worker", [topic]);
  const bus = await connectBus({ servers, ...config });
  t.after(() => bus.drain());
  assert.equal(bus.projectId, config.identity.projectId);
});
