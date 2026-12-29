import { expect, onTestFinished, test } from "bun:test";
import { once } from "node:events";
import { createServer } from "node:net";
import type { ProjectId } from "@acharapakha/factory-contracts";
import { connectBus } from "../src/index.ts";
import { createAccount, issueCredentials } from "../src/provision.ts";

const topic = "lease.granted";
const first = createAccount("10000000-0000-4000-8000-000000000001" as ProjectId);
const second = createAccount("20000000-0000-4000-8000-000000000002" as ProjectId);

/** Speaks enough of the protocol to confirm an account. It enforces nothing, so refusals come from the bus. */
async function permissiveBroker(account: string, onPublish?: () => void) {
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
  onTestFinished(() => server.close());
  const address = server.address();
  if (!(address && typeof address === "object")) expect.unreachable();
  return `127.0.0.1:${address.port}`;
}

// Crossed secrets authenticate correctly on the server, so only the provisioned identity exposes them.
test("refuses a swapped credential before connecting", async () => {
  const { identity } = await issueCredentials(first, "api", [topic]);
  for (const { credentials } of [
    await issueCredentials(second, "api", [topic]),
    await issueCredentials(first, "worker", [topic]),
  ]) {
    await expect(connectBus({ servers: "127.0.0.1:1", credentials, identity })).rejects.toThrow(
      /Unexpected bus identity/,
    );
  }
});

// A broker reports a refused publish out of band, so the bus must reject it for the relay to notice.
test("rejects topics outside the signed credential", async () => {
  const servers = await permissiveBroker(first.account.account);
  const reader = await connectBus({ servers, ...(await issueCredentials(first, "api", [topic])) });
  const publisher = await connectBus({ servers, ...(await issueCredentials(first, "worker", [topic])) });
  onTestFinished(() => Promise.all([reader.drain(), publisher.drain()]));
  await expect(reader.publishWake(topic)).rejects.toMatchObject({
    message: "Wake topic not permitted",
    nonRetryable: true,
  });
  await expect(publisher.publishWake("lease.denied")).rejects.toThrow(/Wake topic not permitted/);
  await expect(reader.subscribeWake("lease.*", () => {})).rejects.toThrow(/Wake topic not permitted/);
});

// Shutdown and rotation can both drain the same bus.
test("draining twice succeeds", async () => {
  const servers = await permissiveBroker(first.account.account);
  const bus = await connectBus({ servers, ...(await issueCredentials(first, "api", [topic])) });
  await Promise.all([bus.drain(), bus.drain()]);
  await bus.drain();
});

// A cancelled flush must not be reported as broker confirmation.
test("wake publishing observes cancellation before sending and during the flush", async () => {
  const controller = new AbortController();
  let publishes = 0;
  const servers = await permissiveBroker(first.account.account, () => {
    publishes++;
    controller.abort();
  });
  const config = await issueCredentials(first, "worker", [topic]);
  const bus = await connectBus({ servers, ...config });
  onTestFinished(() => bus.drain());
  await expect(bus.publishWake(topic, "event", controller.signal)).rejects.toMatchObject({ name: "AbortError" });
  await expect(bus.publishWake(topic, "event", controller.signal)).rejects.toMatchObject({ name: "AbortError" });
  if (publishes !== 1) expect.unreachable();
});

test("bus reports its provisioned project", async () => {
  const servers = await permissiveBroker(first.account.account);
  const config = await issueCredentials(first, "worker", [topic]);
  const bus = await connectBus({ servers, ...config });
  onTestFinished(() => bus.drain());
  expect(bus.projectId).toBe(config.identity.projectId);
});
