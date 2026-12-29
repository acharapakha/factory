import { expect, onTestFinished, test } from "bun:test";
import type { ProjectId } from "@acharapakha/factory-contracts";
import { connectBus, createAccount, issueCredentials } from "@acharapakha/factory-platform/bus";

const topic = "lease.granted";
const first = createAccount("10000000-0000-4000-8000-000000000001" as ProjectId);
const second = createAccount("20000000-0000-4000-8000-000000000002" as ProjectId);

function permissiveBroker(account: string, onPublish?: () => void) {
  return async () => ({
    info: { remote_account: account },
    async *status() {},
    closed: () => new Promise<void>(() => {}),
    flush: async () => {},
    drain: async () => {},
    close: async () => {},
    reconnect: async () => {},
    isClosed: () => false,
    publish: () => {
      if (onPublish) queueMicrotask(onPublish);
    },
    subscribe: () => expect.unreachable(),
  });
}
const servers = "unused";

// A valid credential alone cannot prove which account the server bound.
test("a foreign broker account cannot receive wakes", async () => {
  const config = await issueCredentials(first, "worker", [topic]);
  await expect(connectBus({ servers, ...config }, permissiveBroker(second.account.account))).rejects.toThrow(
    "Bus account not verified",
  );
});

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
  const open = permissiveBroker(first.account.account);
  const reader = await connectBus({ servers, ...(await issueCredentials(first, "api", [topic])) }, open);
  const publisher = await connectBus({ servers, ...(await issueCredentials(first, "worker", [topic])) }, open);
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
  const open = permissiveBroker(first.account.account);
  const bus = await connectBus({ servers, ...(await issueCredentials(first, "api", [topic])) }, open);
  await Promise.all([bus.drain(), bus.drain()]);
  await bus.drain();
});

// A cancelled flush must not be reported as broker confirmation.
test("wake publishing observes cancellation before sending and during the flush", async () => {
  const controller = new AbortController();
  let publishes = 0;
  const open = permissiveBroker(first.account.account, () => {
    publishes++;
    controller.abort();
  });
  const config = await issueCredentials(first, "worker", [topic]);
  const bus = await connectBus({ servers, ...config }, open);
  onTestFinished(() => bus.drain());
  await expect(bus.publishWake(topic, "event", controller.signal)).rejects.toMatchObject({ name: "AbortError" });
  await expect(bus.publishWake(topic, "event", controller.signal)).rejects.toMatchObject({ name: "AbortError" });
  if (publishes !== 1) expect.unreachable();
});

test("bus reports its provisioned project", async () => {
  const open = permissiveBroker(first.account.account);
  const config = await issueCredentials(first, "worker", [topic]);
  const bus = await connectBus({ servers, ...config }, open);
  onTestFinished(() => bus.drain());
  expect(bus.projectId).toBe(config.identity.projectId);
});
