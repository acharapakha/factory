// Black-box unit tests for deploy/local/jaeger/trace-gate.mjs.
// Each test drives the real HTTP/1.1 (OTLP/HTTP) and HTTP/2 (OTLP/gRPC) listeners
// against a local stub Jaeger backend and a temp state directory.

import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import http from "node:http";
import http2 from "node:http2";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import { gzipSync } from "node:zlib";
import { startTraceGate } from "../jaeger/trace-gate.mjs";

// Minimal protobuf wire encoder for test fixtures (ExportTraceServiceRequest).
function encodeVarint(value) {
  let n = BigInt(value);
  const out = [];
  while (n >= 0x80n) {
    out.push(Number((n & 0x7fn) | 0x80n));
    n >>= 7n;
  }
  out.push(Number(n));
  return Buffer.from(out);
}

function encodeLenDelim(fieldNumber, payload) {
  const buf = Buffer.isBuffer(payload) ? payload : Buffer.from(payload);
  return Buffer.concat([encodeVarint((fieldNumber << 3) | 2), encodeVarint(buf.length), buf]);
}

function encodeKeyValue(key, strVal) {
  const anyValue = encodeLenDelim(1, strVal); // AnyValue.string_value = 1
  return Buffer.concat([encodeLenDelim(1, key), encodeLenDelim(2, anyValue)]);
}

function encodeOtlpProto({
  serviceName = "test-svc",
  resourceExtra = "",
  scopeExtra = "",
  spanCount = 1,
  spanPayload = "",
}) {
  const resourceAttrs = [encodeKeyValue("service.name", serviceName)];
  if (resourceExtra) resourceAttrs.push(encodeKeyValue("shared.blob", resourceExtra));
  const resource = Buffer.concat(resourceAttrs.map((a) => encodeLenDelim(1, a)));

  const scopeAttrs = scopeExtra ? [encodeLenDelim(3, encodeKeyValue("scope.blob", scopeExtra))] : [];
  const scope = Buffer.concat([encodeLenDelim(1, "test-scope"), ...scopeAttrs]);

  const spans = [];
  for (let i = 0; i < spanCount; i += 1) {
    const traceId = Buffer.alloc(16, (i % 250) + 1);
    const spanId = Buffer.alloc(8, (i % 250) + 1);
    const parts = [encodeLenDelim(1, traceId), encodeLenDelim(2, spanId), encodeLenDelim(5, `span-${i}`)];
    if (spanPayload) parts.push(encodeLenDelim(9, encodeKeyValue("payload", spanPayload)));
    spans.push(encodeLenDelim(2, Buffer.concat(parts)));
  }
  const scopeSpans = Buffer.concat([encodeLenDelim(1, scope), ...spans]);
  const resourceSpans = Buffer.concat([encodeLenDelim(1, resource), encodeLenDelim(2, scopeSpans)]);
  return encodeLenDelim(1, resourceSpans);
}

function encodeOtlpJson({
  serviceName = "test-svc",
  resourceExtra = "",
  scopeExtra = "",
  spanCount = 1,
  spanPayload = "",
}) {
  const resourceAttrs = [{ key: "service.name", value: { stringValue: serviceName } }];
  if (resourceExtra) resourceAttrs.push({ key: "shared.blob", value: { stringValue: resourceExtra } });
  const scope = {
    name: "test-scope",
    ...(scopeExtra ? { attributes: [{ key: "scope.blob", value: { stringValue: scopeExtra } }] } : {}),
  };
  const spans = [];
  for (let i = 0; i < spanCount; i += 1) {
    const hex = ((i % 250) + 1).toString(16).padStart(2, "0");
    spans.push({
      traceId: hex.repeat(16),
      spanId: hex.repeat(8),
      name: `span-${i}`,
      kind: 1,
      startTimeUnixNano: "1700000000000000000",
      endTimeUnixNano: "1700000000001000000",
      ...(spanPayload ? { attributes: [{ key: "payload", value: { stringValue: spanPayload } }] } : {}),
    });
  }
  return JSON.stringify({
    resourceSpans: [{ resource: { attributes: resourceAttrs }, scopeSpans: [{ scope, spans }] }],
  });
}

function grpcFrame(payload, compressed = false) {
  const body = compressed ? gzipSync(payload) : payload;
  const header = Buffer.alloc(5);
  header.writeUInt8(compressed ? 1 : 0, 0);
  header.writeUInt32BE(body.length, 1);
  return Buffer.concat([header, body]);
}

async function startFakeJaeger(initial = {}) {
  const state = {
    startTime: initial.startTime ?? "2026-12-22T12:00:00.000000001Z",
    healthy: initial.healthy ?? true,
    services: initial.services ?? [],
    httpRequests: 0,
    grpcRequests: 0,
  };

  const statusServer = http.createServer((req, res) => {
    if (req.url === "/status") {
      if (!state.healthy) {
        res.writeHead(503, { "content-type": "application/json" });
        res.end(JSON.stringify({ healthy: false }));
        return;
      }
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ start_time: state.startTime, healthy: true, status: "StatusOK" }));
      return;
    }
    res.writeHead(404);
    res.end();
  });

  const queryServer = http.createServer((req, res) => {
    if (req.url === "/api/v3/services") {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ services: state.services }));
      return;
    }
    res.writeHead(404);
    res.end();
  });

  const otlpHttpServer = http.createServer((req, res) => {
    const chunks = [];
    req.on("data", (c) => chunks.push(c));
    req.on("end", () => {
      state.httpRequests += 1;
      res.writeHead(200, { "content-type": "application/json" });
      res.end("{}");
    });
  });

  const otlpGrpcServer = http2.createServer();
  otlpGrpcServer.on("stream", (stream) => {
    const chunks = [];
    stream.on("data", (c) => chunks.push(c));
    stream.on("end", () => {
      state.grpcRequests += 1;
      stream.respond({ ":status": 200, "content-type": "application/grpc" });
      stream.end(grpcFrame(Buffer.alloc(0)), () => {});
    });
    stream.on("wantTrailers", () => {
      stream.sendTrailers({ "grpc-status": "0" });
    });
  });

  const listen = (srv) =>
    new Promise((resolve) => {
      srv.listen(0, "127.0.0.1", () => resolve(srv.address().port));
    });

  const [statusPort, queryPort, otlpHttpPort, otlpGrpcPort] = await Promise.all([
    listen(statusServer),
    listen(queryServer),
    listen(otlpHttpServer),
    listen(otlpGrpcServer),
  ]);

  return {
    state,
    statusPort,
    queryPort,
    otlpHttpPort,
    otlpGrpcPort,
    async close() {
      await Promise.all([
        new Promise((r) => statusServer.close(r)),
        new Promise((r) => queryServer.close(r)),
        new Promise((r) => otlpHttpServer.close(r)),
        new Promise((r) => otlpGrpcServer.close(r)),
      ]);
    },
  };
}

function sendGrpc(port, path, frame, extraHeaders = {}) {
  return new Promise((resolve, reject) => {
    const client = http2.connect(`http://127.0.0.1:${port}`);
    client.on("error", reject);
    const req = client.request({
      ":method": "POST",
      ":path": path,
      "content-type": "application/grpc",
      te: "trailers",
      ...extraHeaders,
    });
    let headers = {};
    let trailers = {};
    const chunks = [];
    req.on("response", (h) => {
      headers = h;
    });
    req.on("data", (c) => chunks.push(c));
    req.on("trailers", (t) => {
      trailers = t;
    });
    req.on("end", () => {
      client.close();
      resolve({
        status: headers[":status"],
        grpcStatus: String(trailers["grpc-status"] ?? headers["grpc-status"] ?? ""),
        grpcMessage: String(trailers["grpc-message"] ?? headers["grpc-message"] ?? ""),
        body: Buffer.concat(chunks),
      });
    });
    req.on("error", (err) => {
      client.close();
      reject(err);
    });
    req.end(frame);
  });
}

async function createHarness(opts = {}) {
  const dir = opts.stateDir ?? mkdtempSync(join(tmpdir(), "trace-gate-test-"));
  const jaeger = opts.jaeger ?? (await startFakeJaeger(opts.jaegerInit));
  const gate = await startTraceGate({
    host: "127.0.0.1",
    httpPort: 0,
    grpcPort: 0,
    healthPort: 0,
    upstreamHost: "127.0.0.1",
    upstreamHttpPort: jaeger.otlpHttpPort,
    upstreamGrpcPort: jaeger.otlpGrpcPort,
    jaegerStatusUrl: `http://127.0.0.1:${jaeger.statusPort}/status`,
    jaegerServicesUrl: `http://127.0.0.1:${jaeger.queryPort}/api/v3/services`,
    stateFile: join(dir, "budget.json"),
    maxSpans: opts.maxSpans ?? 20_000,
    maxBytes: opts.maxBytes ?? 32 * 1024 * 1024,
    maxRequestBytes: opts.maxRequestBytes ?? 1024 * 1024,
  });
  return {
    dir,
    jaeger,
    gate,
    async cleanup(removeDir = true) {
      await gate.close();
      if (!opts.jaeger) await jaeger.close();
      if (removeDir && !opts.stateDir) rmSync(dir, { recursive: true, force: true });
    },
  };
}

describe("trace-gate", () => {
  it("forwards valid OTLP/HTTP (JSON, protobuf, gzip) and OTLP/gRPC (plain, gzip) and accounts in one shared budget", async () => {
    const h = await createHarness();
    try {
      const jsonRes = await fetch(`http://127.0.0.1:${h.gate.httpPort}/v1/traces`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: encodeOtlpJson({ spanCount: 2 }),
      });
      assert.equal(jsonRes.status, 200);

      const protoBuf = encodeOtlpProto({ spanCount: 3 });
      const protoRes = await fetch(`http://127.0.0.1:${h.gate.httpPort}/v1/traces`, {
        method: "POST",
        headers: { "content-type": "application/x-protobuf", "content-encoding": "gzip" },
        body: gzipSync(protoBuf),
      });
      assert.equal(protoRes.status, 200);

      const grpcPlain = await sendGrpc(
        h.gate.grpcPort,
        "/opentelemetry.proto.collector.trace.v1.TraceService/Export",
        grpcFrame(encodeOtlpProto({ spanCount: 4 }), false),
      );
      assert.equal(grpcPlain.grpcStatus, "0");

      const grpcGzip = await sendGrpc(
        h.gate.grpcPort,
        "/opentelemetry.proto.collector.trace.v1.TraceService/Export",
        grpcFrame(encodeOtlpProto({ spanCount: 5 }), true),
        { "grpc-encoding": "gzip" },
      );
      assert.equal(grpcGzip.grpcStatus, "0");

      assert.equal(h.jaeger.state.httpRequests, 2);
      assert.equal(h.jaeger.state.grpcRequests, 2);

      const health = await (await fetch(`http://127.0.0.1:${h.gate.healthPort}/healthz`)).json();
      assert.equal(health.spansUsed, 14);
      assert.ok(health.bytesUsed > 0);
      assert.equal(health.refusals, 0);
      assert.equal(health.degraded, false);
    } finally {
      await h.cleanup();
    }
  });

  it("rejects malformed payloads and >1 MiB decoded requests (including gzip bombs) before forwarding", async () => {
    const h = await createHarness({ maxRequestBytes: 4096 });
    try {
      // Malformed JSON
      const badJson = await fetch(`http://127.0.0.1:${h.gate.httpPort}/v1/traces`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: "{not-json",
      });
      assert.equal(badJson.status, 400);

      // Unsupported content-type
      const badCt = await fetch(`http://127.0.0.1:${h.gate.httpPort}/v1/traces`, {
        method: "POST",
        headers: { "content-type": "text/plain" },
        body: "hello",
      });
      assert.equal(badCt.status, 415);

      // Gzip bomb: compresses to < 200 bytes, expands to > 4096 bytes
      const bigJson = encodeOtlpJson({ spanPayload: "a".repeat(20_000) });
      const zipped = gzipSync(Buffer.from(bigJson));
      assert.ok(zipped.length < 4096);
      const bombRes = await fetch(`http://127.0.0.1:${h.gate.httpPort}/v1/traces`, {
        method: "POST",
        headers: { "content-type": "application/json", "content-encoding": "gzip" },
        body: zipped,
      });
      assert.equal(bombRes.status, 413);

      // Malformed gRPC protobuf
      const badGrpc = await sendGrpc(
        h.gate.grpcPort,
        "/opentelemetry.proto.collector.trace.v1.TraceService/Export",
        grpcFrame(Buffer.from([0xff, 0xff, 0xff, 0xff, 0xff])),
      );
      assert.equal(badGrpc.grpcStatus, "3"); // INVALID_ARGUMENT

      // Unknown gRPC path
      const badPath = await sendGrpc(h.gate.grpcPort, "/unknown.Service/Call", grpcFrame(Buffer.alloc(0)));
      assert.equal(badPath.grpcStatus, "12"); // UNIMPLEMENTED

      // Oversized gRPC gzip bomb
      const bigProto = encodeOtlpProto({ spanPayload: "z".repeat(20_000) });
      const grpcBomb = await sendGrpc(
        h.gate.grpcPort,
        "/opentelemetry.proto.collector.trace.v1.TraceService/Export",
        grpcFrame(bigProto, true),
        { "grpc-encoding": "gzip" },
      );
      assert.equal(grpcBomb.grpcStatus, "8"); // RESOURCE_EXHAUSTED

      assert.equal(h.jaeger.state.httpRequests, 0);
      assert.equal(h.jaeger.state.grpcRequests, 0);
    } finally {
      await h.cleanup();
    }
  });

  it("expands shared resource and scope attributes per span when charging the byte budget", async () => {
    // 10 KiB byte budget; send 10 spans sharing a 2 KiB resource attribute (~20 KiB expanded, ~2.5 KiB on wire).
    const h = await createHarness({ maxBytes: 10_000 });
    try {
      const httpBody = encodeOtlpJson({ resourceExtra: "r".repeat(2048), spanCount: 10 });
      assert.ok(Buffer.byteLength(httpBody) < 5000);
      const httpRes = await fetch(`http://127.0.0.1:${h.gate.httpPort}/v1/traces`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: httpBody,
      });
      assert.equal(httpRes.status, 429);

      const grpcBody = encodeOtlpProto({ resourceExtra: "r".repeat(2048), spanCount: 10 });
      assert.ok(grpcBody.length < 5000);
      const grpcRes = await sendGrpc(
        h.gate.grpcPort,
        "/opentelemetry.proto.collector.trace.v1.TraceService/Export",
        grpcFrame(grpcBody),
      );
      assert.equal(grpcRes.grpcStatus, "8"); // RESOURCE_EXHAUSTED
      assert.equal(h.jaeger.state.httpRequests, 0);
      assert.equal(h.jaeger.state.grpcRequests, 0);
    } finally {
      await h.cleanup();
    }
  });

  it("enforces shared span cap across concurrent HTTP and gRPC floods and reports degraded status", async () => {
    const h = await createHarness({ maxSpans: 10 });
    try {
      const tasks = [];
      for (let i = 0; i < 10; i += 1) {
        tasks.push(
          fetch(`http://127.0.0.1:${h.gate.httpPort}/v1/traces`, {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: encodeOtlpJson({ spanCount: 2 }),
          }).then((r) => ({ proto: "http", ok: r.status === 200, rejected: r.status === 429 })),
        );
        tasks.push(
          sendGrpc(
            h.gate.grpcPort,
            "/opentelemetry.proto.collector.trace.v1.TraceService/Export",
            grpcFrame(encodeOtlpProto({ spanCount: 2 })),
          ).then((r) => ({ proto: "grpc", ok: r.grpcStatus === "0", rejected: r.grpcStatus === "8" })),
        );
      }
      const results = await Promise.all(tasks);
      const accepted = results.filter((r) => r.ok).length;
      const rejected = results.filter((r) => r.rejected).length;
      assert.equal(accepted, 5); // 5 batches * 2 spans = 10 spans exact
      assert.equal(rejected, 15);
      assert.equal(h.jaeger.state.httpRequests + h.jaeger.state.grpcRequests, 5);

      const health = await (await fetch(`http://127.0.0.1:${h.gate.healthPort}/healthz`)).json();
      assert.equal(health.spansUsed, 10);
      assert.equal(health.refusals, 15);
      assert.equal(health.degraded, true);
    } finally {
      await h.cleanup();
    }
  });

  it("persists budget across gate restarts (no TTL refund) and resets only on a verified fresh store", async () => {
    const dir = mkdtempSync(join(tmpdir(), "trace-gate-persist-"));
    const jaeger = await startFakeJaeger();
    try {
      const h1 = await createHarness({ stateDir: dir, jaeger, maxSpans: 5 });
      const r1 = await fetch(`http://127.0.0.1:${h1.gate.httpPort}/v1/traces`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: encodeOtlpJson({ spanCount: 5 }),
      });
      assert.equal(r1.status, 200);
      await h1.cleanup(false);

      // Restart gate while Jaeger has the SAME start_time (even with empty services, simulating TTL expiry).
      const h2 = await createHarness({ stateDir: dir, jaeger, maxSpans: 5 });
      const r2 = await fetch(`http://127.0.0.1:${h2.gate.httpPort}/v1/traces`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: encodeOtlpJson({ spanCount: 1 }),
      });
      assert.equal(r2.status, 429);
      await h2.cleanup(false);

      // Now simulate Jaeger restart: new start_time and empty services (verified fresh store).
      jaeger.state.startTime = "2026-12-22T13:00:00.000000002Z";
      jaeger.state.services = [];
      const h3 = await createHarness({ stateDir: dir, jaeger, maxSpans: 5 });
      const r3 = await fetch(`http://127.0.0.1:${h3.gate.httpPort}/v1/traces`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: encodeOtlpJson({ spanCount: 1 }),
      });
      assert.equal(r3.status, 200);
      await h3.cleanup(false);
    } finally {
      await jaeger.close();
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("fails closed on corrupt state file or non-empty Jaeger store without matching state", async () => {
    const dir = mkdtempSync(join(tmpdir(), "trace-gate-failclosed-"));
    try {
      // 1. Corrupt state file
      writeFileSync(join(dir, "budget.json"), "{corrupt");
      const h1 = await createHarness({ stateDir: dir });
      try {
        const res = await fetch(`http://127.0.0.1:${h1.gate.httpPort}/v1/traces`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: encodeOtlpJson({ spanCount: 1 }),
        });
        assert.equal(res.status, 503);
        const health = await fetch(`http://127.0.0.1:${h1.gate.healthPort}/healthz`);
        assert.equal(health.status, 503);
      } finally {
        await h1.cleanup(false);
      }

      // 2. Missing state file, but Jaeger already has services (not a verified fresh store)
      rmSync(join(dir, "budget.json"), { force: true });
      const h2 = await createHarness({ stateDir: dir, jaegerInit: { services: ["already-present"] } });
      try {
        const res = await fetch(`http://127.0.0.1:${h2.gate.httpPort}/v1/traces`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: encodeOtlpJson({ spanCount: 1 }),
        });
        assert.equal(res.status, 503);
        const grpcRes = await sendGrpc(
          h2.gate.grpcPort,
          "/opentelemetry.proto.collector.trace.v1.TraceService/Export",
          grpcFrame(encodeOtlpProto({ spanCount: 1 })),
        );
        assert.equal(grpcRes.grpcStatus, "14"); // UNAVAILABLE
      } finally {
        await h2.cleanup(false);
      }
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
