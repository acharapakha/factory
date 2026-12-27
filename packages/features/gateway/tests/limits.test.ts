import assert from "node:assert/strict";
import { createConnection } from "node:net";
import { test } from "node:test";
import { decodeProblemCore } from "@acharapakha/factory-contracts";
import { ok } from "@acharapakha/factory-contracts/kernel";
import { connect, listen, options, run, token } from "./fixture.ts";

async function partial(url: string, extra: string) {
  const { hostname, port } = new URL(url);
  const socket = createConnection(Number(port), hostname);
  socket.setTimeout(5000, () => socket.destroy(new Error("gateway left request open")));
  socket.write(`POST /mcp/v1 HTTP/1.1\r\nHost: ${hostname}:${port}\r\nAuthorization: Bearer ${token}\r\n${extra}`);
  let reply = "";
  for await (const chunk of socket) reply += chunk;
  assert.match(reply, /cache-control: no-store/i);
  return reply;
}

// Why: an incomplete header block never reaches the ordinary HTTP request listener.
// The limit runs from the connection on. A shorter one can pass before a busy computer has sent the first bytes.
test("headers expire even without a complete request", async (t) => {
  const url = await listen(t, { ...options(), timeouts: { headers: 250 } });
  assert.match(await partial(url, "X-Test: "), /"code":"headers_timeout"/);
});

// Why: a partial upload must expire before it can hold a live grant.
test("partial bodies are cut off before admission", async (t) => {
  const admit = t.mock.fn(options().admit);
  const url = await listen(t, { ...options(), admit, timeouts: { body: 10 } });
  assert.match(await partial(url, "Content-Length: 100\r\n\r\nx"), /"code":"body_timeout"/);
  assert.equal(admit.mock.callCount(), 0);
});

// Why: even a client that sends no payload should receive an immediate refusal for an oversized request.
test("reject excessive Content-Length before reading", async (t) => {
  const admit = t.mock.fn(options().admit);
  const url = await listen(t, { ...options(), admit });
  assert.match(await partial(url, "Content-Length: 1048577\r\n\r\n"), /^HTTP\/1.1 413/);
  assert.equal(admit.mock.callCount(), 0);
});

// Why: a late grant must not resume discovery or mark a run as connected.
test("admission expires and ignores a late grant", { timeout: 1000 }, async (t) => {
  const pending = Promise.withResolvers<void>();
  const discovered = t.mock.fn();
  let signal: AbortSignal | undefined;
  const url = await listen(t, {
    ...options(),
    discovered,
    timeouts: { admission: 10 },
    async admit(_hash, cancellation) {
      signal = cancellation;
      await pending.promise;
      return ok(run());
    },
  });
  const reply = await fetch(url, {
    method: "POST",
    headers: {
      authorization: `Bearer ${token}`,
      "content-type": "application/json",
      accept: "application/json, text/event-stream",
    },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
  });
  assert.equal(reply.status, 504);
  assert.equal(reply.headers.get("cache-control"), "no-store");
  assert.equal(decodeProblemCore(await reply.json())?.code, "admission_timeout");
  assert.equal(signal?.aborted, true);
  pending.resolve();
  await new Promise<void>((resolve) => setImmediate(resolve));
  assert.equal(discovered.mock.callCount(), 0);
});

for (const stage of ["input", "tool", "scan"] as const) {
  // Why: a callback can ignore cancellation and resolve later with data that must never be published.
  test(`${stage} timeout discards late results`, { timeout: 1500 }, async (t) => {
    const timeout = stage === "input" ? "scan" : stage;
    const pending = Promise.withResolvers<void>();
    let signal: AbortSignal | undefined;
    let dispatched = false;
    const scan = t.mock.fn(async (bytes: Uint8Array, cancellation: AbortSignal) => {
      if (stage === "input" || (stage === "scan" && Buffer.from(bytes).includes("private"))) {
        signal = cancellation;
        await pending.promise;
      }
      return ok([]);
    });
    const client = await connect(t, {
      ...options(),
      timeouts: { [timeout]: 10 },
      scanner: { scan },
      handlers: {
        async evidence_read(_run, _input, cancellation) {
          dispatched = true;
          signal = cancellation;
          if (stage === "tool") await pending.promise;
          return ok({ entries: [], citations: [], nextCursor: "private" });
        },
      },
    });
    const result = await client.callTool({ name: "evidence_read", arguments: { text: "find" } });
    assert.equal(result.isError, true);
    assert.equal(decodeProblemCore(result.structuredContent)?.code, `${timeout}_timeout`);
    assert.ok(!JSON.stringify(result).includes("private"));
    if (stage !== "tool") assert.equal(decodeProblemCore(result.structuredContent)?.retryable, true);
    assert.equal(signal?.aborted, true);
    pending.resolve();
    await new Promise<void>((resolve) => setImmediate(resolve));
    assert.equal(dispatched, stage !== "input");
    assert.equal(scan.mock.callCount(), stage === "scan" ? 2 : 1);
  });
}

// Why: a client that leaves during an input scan must not leave the scanner or a write running.
test("disconnect cancels the input scan before dispatch", { timeout: 3000 }, async (t) => {
  const started = Promise.withResolvers<AbortSignal>();
  const read = t.mock.fn(options().handlers.evidence_read);
  const url = await listen(t, {
    ...options(),
    handlers: { evidence_read: read },
    scanner: {
      async scan(_bytes, signal) {
        started.resolve(signal);
        await new Promise<void>((resolve) => signal.addEventListener("abort", () => resolve(), { once: true }));
        return ok([]);
      },
    },
  });
  const controller = new AbortController();
  const reply = fetch(url, {
    method: "POST",
    signal: controller.signal,
    headers: {
      authorization: `Bearer ${token}`,
      accept: "application/json, text/event-stream",
      "content-type": "application/json",
    },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: 1,
      method: "tools/call",
      params: { name: "evidence_read", arguments: { text: "test" } },
    }),
  });
  const signal = await started.promise;
  const aborted = new Promise<void>((resolve) => signal.addEventListener("abort", () => resolve(), { once: true }));
  controller.abort();
  await assert.rejects(reply, { name: "AbortError" });
  await aborted;
  await new Promise<void>((resolve) => setImmediate(resolve));
  assert.equal(read.mock.callCount(), 0);
});
