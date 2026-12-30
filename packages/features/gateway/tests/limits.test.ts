import { afterEach, describe, expect, it, mock, spyOn } from "bun:test";
import { createConnection } from "node:net";
import { decodeProblemCore } from "@acharapakha/factory-contracts";
import { ok } from "@acharapakha/factory-contracts/kernel";
import { closeGatewayFixtures, connect, listen, options, run, token } from "./fixture.ts";

async function partial(url: string, extra: string) {
  const { hostname, port } = new URL(url);
  const socket = createConnection(Number(port), hostname);
  socket.setTimeout(30_000, () => socket.destroy(new Error("gateway left request open")));
  socket.write(`POST /mcp/v1 HTTP/1.1\r\nHost: ${hostname}:${port}\r\nAuthorization: Bearer ${token}\r\n${extra}`);
  let reply = "";
  for await (const chunk of socket) reply += chunk;
  expect(reply).toMatch(/cache-control: no-store/i);
  return reply;
}

describe("limits", () => {
  afterEach(async () => {
    try {
      await closeGatewayFixtures();
    } finally {
      mock.restore();
    }
  });

  // Why: an incomplete header block never reaches the ordinary HTTP request listener.
  // The limit runs from the connection on. A shorter one can pass before a busy computer has sent the first bytes.
  it("headers expire even without a complete request", async () => {
    const url = await listen({ ...options(), timeouts: { headers: 250 } });
    expect(await partial(url, "X-Test: ")).toMatch(/"code":"headers_timeout"/);
  });

  // Why: a partial upload must expire before it can hold a live grant.
  it("partial bodies are cut off before admission", async () => {
    const admit = mock(options().admit);
    const url = await listen({ ...options(), admit, timeouts: { body: 10 } });
    expect(await partial(url, "Content-Length: 100\r\n\r\nx")).toMatch(/"code":"body_timeout"/);
    expect(admit.mock.calls.length).toBe(0);
  });

  // Why: even a client that sends no payload should receive an immediate refusal for an oversized request.
  it("reject excessive Content-Length before reading", async () => {
    const admit = mock(options().admit);
    const url = await listen({ ...options(), admit });
    expect(await partial(url, "Content-Length: 1048577\r\n\r\n")).toMatch(/^HTTP\/1.1 413/);
    expect(admit.mock.calls.length).toBe(0);
  });

  // Why: a late grant must not resume discovery or mark a run as connected.
  it("admission expires and ignores a late grant", async () => {
    const pending = Promise.withResolvers<void>();
    const discovered = mock();
    let signal: AbortSignal | undefined;
    const url = await listen({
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
    expect(reply.status).toBe(504);
    expect(reply.headers.get("cache-control")).toBe("no-store");
    expect(decodeProblemCore(await reply.json())?.code).toBe("admission_timeout");
    expect(signal?.aborted).toBe(true);
    pending.resolve();
    await new Promise<void>((resolve) => setImmediate(resolve));
    expect(discovered.mock.calls.length).toBe(0);
  });

  for (const stage of ["input", "tool", "scan"] as const) {
    // Why: a callback can ignore cancellation and resolve later with data that must never be published.
    it(`${stage} timeout discards late results`, async () => {
      // Only the blocked callback should expire. A pause during the first scan must not count against it.
      if (stage === "scan") spyOn(performance, "now").mockReturnValue(0);
      const timeout = stage === "input" ? "scan" : stage;
      const pending = Promise.withResolvers<void>();
      let signal: AbortSignal | undefined;
      let dispatched = false;
      const scan = mock(async (bytes: Uint8Array, cancellation: AbortSignal) => {
        if (stage === "input" || (stage === "scan" && Buffer.from(bytes).includes("private"))) {
          signal = cancellation;
          await pending.promise;
        }
        return ok([]);
      });
      const client = await connect({
        ...options(),
        timeouts: { [timeout]: 100 },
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
      expect(result.isError).toBe(true);
      expect(decodeProblemCore(result.structuredContent)?.code).toBe(`${timeout}_timeout`);
      expect(!JSON.stringify(result).includes("private")).toBeTruthy();
      if (stage !== "tool") expect(decodeProblemCore(result.structuredContent)?.retryable).toBe(true);
      expect(signal?.aborted).toBe(true);
      pending.resolve();
      await new Promise<void>((resolve) => setImmediate(resolve));
      expect(dispatched).toBe(stage !== "input");
      expect(scan.mock.calls.length).toBe(stage === "scan" ? 2 : 1);
    });
  }

  // Why: a client that leaves during an input scan must not leave the scanner or a write running.
  it("disconnect cancels the input scan before dispatch", async () => {
    const started = Promise.withResolvers<AbortSignal>();
    const read = mock(options().handlers.evidence_read);
    const url = await listen({
      ...options(),
      timeouts: { scan: 60_000 },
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
    await expect(reply).rejects.toMatchObject({ name: "AbortError" });
    await aborted;
    await new Promise<void>((resolve) => setImmediate(resolve));
    expect(read.mock.calls.length).toBe(0);
  });
});
