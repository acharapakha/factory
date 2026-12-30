// Black-box unit tests for deploy/local/jaeger/trace-gate.mjs.
// Each test drives the real HTTP/1.1 (OTLP/HTTP) and HTTP/2 (OTLP/gRPC) listeners
// against a local stub Jaeger backend and a temp state directory.

import assert from "node:assert/strict";
import { once } from "node:events";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import http from "node:http";
import http2 from "node:http2";
import { connect } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, test } from "node:test";
import { gzipSync } from "node:zlib";
import { startTraceGate } from "../jaeger/trace-gate.mjs";

const it = (name, fn) => test(name, { timeout: 30_000 }, fn);
const exportPath = "/opentelemetry.proto.collector.trace.v1.TraceService/Export";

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

async function startFakeJaeger(t, initial = {}) {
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
      state.lastBody = Buffer.concat(chunks).toString();
      res.writeHead(200, { "content-type": "application/json" });
      res.end("{}");
    });
  });

  const otlpGrpcServer = http2.createServer();
  otlpGrpcServer.on("stream", (stream) => {
    stream.resume();
    stream.on("end", () => {
      state.grpcRequests += 1;
      stream.respond({ ":status": 200, "content-type": "application/grpc" }, { waitForTrailers: !initial.omitStatus });
      if (initial.stall) {
        initial.stall(stream);
        return;
      }
      stream.end(grpcFrame(Buffer.alloc(0)), () => {});
    });
    stream.on("wantTrailers", () => {
      stream.sendTrailers({ "grpc-status": "0" });
    });
  });

  const sessions = new Set();
  otlpGrpcServer.on("session", (session) => {
    sessions.add(session);
    session.once("close", () => sessions.delete(session));
  });
  t.after(async () => {
    for (const session of sessions) session.destroy();
    const servers = [statusServer, queryServer, otlpHttpServer, otlpGrpcServer];
    await Promise.all(
      servers.map(
        (server) =>
          new Promise((resolve) => {
            server.close(resolve);
            server.closeAllConnections?.();
          }),
      ),
    );
  });
  const listen = (srv) =>
    new Promise((resolve, reject) => {
      srv.once("error", reject);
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
  };
}

function sendGrpc(port, path, frame, extraHeaders = {}) {
  return new Promise((resolve, reject) => {
    const client = http2.connect(`http://127.0.0.1:${port}`);
    client.setTimeout(30_000, () => client.destroy(new Error("gRPC export timed out")));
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
    req.on("close", () => {
      client.destroy();
      reject(new Error("gRPC stream closed before response"));
    });
    req.end(frame);
  });
}

async function createHarness(t, opts = {}) {
  const dir = opts.stateDir ?? mkdtempSync(join(tmpdir(), "trace-gate-test-"));
  const jaeger = opts.jaeger ?? (await startFakeJaeger(t, opts.jaegerInit));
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
    maxInFlight: opts.maxInFlight,
    sessionTimeout: opts.sessionTimeout,
    streamTimeout: opts.streamTimeout,
    requestTimeout: opts.requestTimeout,
    headersTimeout: opts.headersTimeout,
  });
  // A test timeout can leave the test body suspended inside a try block.
  t.after(async () => {
    await gate.close();
    if (!opts.stateDir) rmSync(dir, { recursive: true, force: true });
  });
  return { gate, jaeger };
}

function grpcClient(t, gate) {
  const client = http2.connect(`http://127.0.0.1:${gate.grpcPort}`);
  t.after(() => client.destroy());
  return client;
}

function openExport(client) {
  const stream = client.request({ ":method": "POST", ":path": exportPath, "content-type": "application/grpc" });
  stream.resume();
  return stream;
}

// Keep the write side open until the gate ends the connection.
async function partialHttp(port, request) {
  const socket = connect(port, "127.0.0.1");
  let response = "";
  socket.setEncoding("utf8").on("data", (chunk) => {
    response += chunk;
  });
  try {
    socket.write(request);
    await once(socket, "end", { signal: AbortSignal.timeout(30_000) });
    return response;
  } finally {
    socket.destroy();
  }
}

const partialHeaders = "POST /v1/traces HTTP/1.1\r\nHost: localhost\r\nContent-Type: application/json\r\n";
const partialBody = `${partialHeaders}Content-Length: 10000\r\n\r\n{`;

describe("trace-gate", () => {
  it("advertises a finite stream limit per gRPC session", async (t) => {
    const { gate } = await createHarness(t);
    const [settings] = await once(grpcClient(t, gate), "remoteSettings");
    assert.equal(settings.maxConcurrentStreams, 64);
  });

  it("closes idle gRPC sessions", async (t) => {
    const { gate } = await createHarness(t, { sessionTimeout: 40 });
    const client = grpcClient(t, gate);
    await once(client, "remoteSettings");
    await once(client, "close", { signal: AbortSignal.timeout(30_000) });
  });

  it("expires an unfinished gRPC export even if bytes keep arriving", async (t) => {
    const { gate, jaeger } = await createHarness(t, { streamTimeout: 60 });
    const client = grpcClient(t, gate);
    const stream = openExport(client);
    const trickle = setInterval(() => stream.write("x"), 5);
    try {
      await once(stream, "close", { signal: AbortSignal.timeout(30_000) });
    } finally {
      clearInterval(trickle);
    }
    assert.equal(client.closed, false);
    assert.equal(jaeger.state.grpcRequests, 0);
  });

  it("closes oversized gRPC uploads after the refusal without waiting for END_STREAM", async (t) => {
    const { gate } = await createHarness(t, { maxRequestBytes: 16, streamTimeout: 60_000 });
    const stream = openExport(grpcClient(t, gate));
    const closed = once(stream, "close", { signal: AbortSignal.timeout(30_000) });
    stream.write(grpcFrame(Buffer.alloc(17)));
    const [headers] = await once(stream, "response");
    assert.equal(headers["grpc-status"], "8");
    await closed;
  });

  it("bounds unfinished exports across sessions and HTTP, then reuses capacity after cancellation", async (t) => {
    const { gate, jaeger } = await createHarness(t, { maxInFlight: 1 });
    const client = grpcClient(t, gate);
    const pending = openExport(client);
    pending.write("x");
    // A round trip on the same connection puts the partial upload ahead of both probes.
    await once(pending, "ready");
    await new Promise((resolve) => client.ping(resolve));
    const post = () =>
      fetch(`http://127.0.0.1:${gate.httpPort}/v1/traces`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: "{}",
      });
    assert.equal((await post()).status, 503);
    assert.equal((await sendGrpc(gate.grpcPort, exportPath, grpcFrame(Buffer.alloc(0)))).grpcStatus, "14");
    assert.equal(jaeger.state.httpRequests + jaeger.state.grpcRequests, 0);
    pending.close(http2.constants.NGHTTP2_CANCEL);
    await once(pending, "close");
    await new Promise((resolve) => client.ping(resolve));
    assert.equal((await post()).status, 200);
  });

  it("expires incomplete HTTP headers before the body deadline", async (t) => {
    const { gate } = await createHarness(t, { headersTimeout: 40, requestTimeout: 60_000 });
    assert.match(await partialHttp(gate.httpPort, partialHeaders), /^HTTP\/1.1 408 /);
  });

  it("expires incomplete HTTP bodies", async (t) => {
    const { gate } = await createHarness(t, { headersTimeout: 30, requestTimeout: 60 });
    assert.match(await partialHttp(gate.httpPort, partialBody), /^HTTP\/1.1 408 /);
  });

  it("closes HTTP after 413 while the sender still has bytes outstanding", async (t) => {
    const { gate } = await createHarness(t, { maxRequestBytes: 16 });
    const response = await partialHttp(gate.httpPort, partialBody + "x".repeat(16));
    assert.match(response, /^HTTP\/1.1 413 /);
    assert.match(response, /\r\nconnection: close\r\n/i);
  });

  it("closes a stalled upstream gRPC session on shutdown even after headers", async (t) => {
    const { promise, resolve } = Promise.withResolvers();
    const h = await createHarness(t, { jaegerInit: { stall: resolve } });
    const client = http2.connect(`http://127.0.0.1:${h.gate.grpcPort}`);
    const request = client.request({
      ":method": "POST",
      ":path": "/opentelemetry.proto.collector.trace.v1.TraceService/Export",
      "content-type": "application/grpc",
    });
    request.on("error", () => {});
    request.end(grpcFrame(encodeOtlpProto({})));
    const upstream = await promise;
    const closed = once(upstream.session, "close", { signal: AbortSignal.timeout(30_000) });
    try {
      await h.gate.close();
      await closed;
    } finally {
      client.destroy();
      upstream.session?.destroy();
    }
  });

  it("keeps an unacknowledged gRPC reservation when the same export retries over HTTP", async (t) => {
    const h = await createHarness(t, { maxSpans: 1, jaegerInit: { omitStatus: true } });
    const batch = encodeOtlpProto({});
    const first = await sendGrpc(
      h.gate.grpcPort,
      "/opentelemetry.proto.collector.trace.v1.TraceService/Export",
      grpcFrame(batch),
    );
    assert.equal(first.grpcStatus, "14");
    const retry = await fetch(`http://127.0.0.1:${h.gate.httpPort}/v1/traces`, {
      method: "POST",
      headers: { "content-type": "application/x-protobuf", "content-encoding": "gzip" },
      body: gzipSync(batch),
    });
    assert.equal(retry.status, 429);
    assert.equal(retry.headers.get("content-type"), "application/x-protobuf");
    assert.deepEqual(
      Buffer.from(await retry.arrayBuffer()),
      Buffer.concat([Buffer.from([8, 8]), encodeLenDelim(2, "trace budget exhausted")]),
    );
    assert.equal(h.jaeger.state.grpcRequests, 1);
    assert.equal(h.jaeger.state.httpRequests, 0);
  });

  it("refuses oversized wire bodies with protocol errors before forwarding", async (t) => {
    const h = await createHarness(t, { maxRequestBytes: 4096 });
    const grpc = await sendGrpc(
      h.gate.grpcPort,
      "/opentelemetry.proto.collector.trace.v1.TraceService/Export",
      grpcFrame(Buffer.alloc(4097)),
    );
    assert.equal(grpc.grpcStatus, "8");
    const res = await fetch(`http://127.0.0.1:${h.gate.httpPort}/v1/traces`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: " ".repeat(4097),
    });
    assert.equal(res.status, 413);
    assert.deepEqual(await res.json(), { code: 8, message: "request too large" });
    assert.equal(h.jaeger.state.grpcRequests + h.jaeger.state.httpRequests, 0);
  });

  it("cannot retry refused spans through JSON aliases or gzip", async (t) => {
    const h = await createHarness(t, { maxSpans: 1 });
    const json = encodeOtlpJson({ spanCount: 2 });
    for (const body of [
      json,
      json.replace("resourceSpans", "resource_spans"),
      json.replace("scopeSpans", "scope_spans"),
    ]) {
      const res = await fetch(`http://127.0.0.1:${h.gate.httpPort}/v1/traces`, {
        method: "POST",
        headers: { "content-type": "application/json", "content-encoding": "gzip" },
        body: gzipSync(body),
      });
      assert.ok([400, 429].includes(res.status), `unexpected HTTP ${res.status}`);
    }
    const grpc = await sendGrpc(
      h.gate.grpcPort,
      "/opentelemetry.proto.collector.trace.v1.TraceService/Export",
      grpcFrame(encodeOtlpProto({ spanCount: 2 }), true),
      { "grpc-encoding": "gzip" },
    );
    assert.equal(grpc.grpcStatus, "8");
    assert.equal(h.jaeger.state.grpcRequests + h.jaeger.state.httpRequests, 0);
  });

  it("forwards only the JSON fields that were charged when keys repeat", async (t) => {
    const h = await createHarness(t, { maxSpans: 1 });
    const charged = encodeOtlpJson({});
    const body = `${encodeOtlpJson({ spanCount: 2 }).slice(0, -1)},${charged.slice(1)}`;
    const res = await fetch(`http://127.0.0.1:${h.gate.httpPort}/v1/traces`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body,
    });
    assert.equal(res.status, 200);
    assert.equal(h.jaeger.state.lastBody, charged);
    assert.equal(h.gate.snapshot().spansUsed, 1);
  });

  it("charges the entire decoded request including envelope bytes", async (t) => {
    const body = encodeOtlpProto({});
    const h = await createHarness(t, { maxBytes: body.length - 1 });
    const grpc = await sendGrpc(
      h.gate.grpcPort,
      "/opentelemetry.proto.collector.trace.v1.TraceService/Export",
      grpcFrame(body, true),
      { "grpc-encoding": "gzip" },
    );
    assert.equal(grpc.grpcStatus, "8");
    assert.equal(h.jaeger.state.grpcRequests, 0);
  });

  it("forwards valid OTLP/HTTP (JSON, protobuf, gzip) and OTLP/gRPC (plain, gzip) and accounts in one shared budget", async (t) => {
    const h = await createHarness(t);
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
  });

  it("rejects malformed payloads and >1 MiB decoded requests (including gzip bombs) before forwarding", async (t) => {
    const h = await createHarness(t, { maxRequestBytes: 4096 });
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
  });

  it("rejects malformed span identifiers before spending any budget", async (t) => {
    const h = await createHarness(t);
    const res = await fetch(`http://127.0.0.1:${h.gate.httpPort}/v1/traces`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: encodeOtlpJson({}).replace("01".repeat(16), "bad"),
    });
    const invalid = encodeLenDelim(1, encodeLenDelim(2, encodeLenDelim(2, Buffer.from([8, 1]))));
    const grpc = await sendGrpc(
      h.gate.grpcPort,
      "/opentelemetry.proto.collector.trace.v1.TraceService/Export",
      grpcFrame(invalid),
    );
    assert.equal(res.status, 400);
    assert.equal(grpc.grpcStatus, "3");
    assert.equal(h.jaeger.state.grpcRequests + h.jaeger.state.httpRequests, 0);
    assert.equal(h.gate.snapshot().spansUsed, 0);
  });

  it("charges shared scope attributes on every span, including on compressed retries", async (t) => {
    const h = await createHarness(t, { maxBytes: 10000 });
    const payload = { scopeExtra: "s".repeat(2048), spanCount: 5 };
    const response = await fetch(`http://127.0.0.1:${h.gate.httpPort}/v1/traces`, {
      method: "POST",
      headers: { "content-type": "application/x-protobuf", "content-encoding": "gzip" },
      body: gzipSync(encodeOtlpProto(payload)),
    });
    assert.equal(response.status, 429);
    const grpc = await sendGrpc(
      h.gate.grpcPort,
      "/opentelemetry.proto.collector.trace.v1.TraceService/Export",
      grpcFrame(encodeOtlpProto(payload), true),
      { "grpc-encoding": "gzip" },
    );
    assert.equal(grpc.grpcStatus, "8");
    assert.equal(h.jaeger.state.grpcRequests + h.jaeger.state.httpRequests, 0);
  });

  it("expands shared resource and scope attributes per span when charging the byte budget", async (t) => {
    // 10 KiB byte budget; send 10 spans sharing a 2 KiB resource attribute (~20 KiB expanded, ~2.5 KiB on wire).
    const h = await createHarness(t, { maxBytes: 10_000 });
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
  });

  it("enforces shared span cap across concurrent HTTP and gRPC floods and reports degraded status", async (t) => {
    const h = await createHarness(t, { maxSpans: 10 });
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
  });

  it("persists budget across gate restarts (no TTL refund) and resets only on a verified fresh store", async (t) => {
    const dir = mkdtempSync(join(tmpdir(), "trace-gate-persist-"));
    const jaeger = await startFakeJaeger(t);
    try {
      const h1 = await createHarness(t, { stateDir: dir, jaeger, maxSpans: 5 });
      const r1 = await fetch(`http://127.0.0.1:${h1.gate.httpPort}/v1/traces`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: encodeOtlpJson({ spanCount: 5 }),
      });
      assert.equal(r1.status, 200);
      await h1.gate.close();

      // Restart gate while Jaeger has the SAME start_time (even with empty services, simulating TTL expiry).
      const h2 = await createHarness(t, { stateDir: dir, jaeger, maxSpans: 5 });
      const r2 = await fetch(`http://127.0.0.1:${h2.gate.httpPort}/v1/traces`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: encodeOtlpJson({ spanCount: 1 }),
      });
      assert.equal(r2.status, 429);
      await h2.gate.close();

      // A lost budget and an empty index after TTL are not proof of a restart.
      rmSync(join(dir, "budget.json"));
      const active = await createHarness(t, { stateDir: dir, jaeger, maxSpans: 5 });
      assert.equal((await fetch(`http://127.0.0.1:${active.gate.healthPort}/healthz`)).status, 503);
      await active.gate.close();

      // Now simulate Jaeger restart: new start_time and empty services (verified fresh store).
      jaeger.state.startTime = "2026-12-22T13:00:00.000000002Z";
      jaeger.state.services = [];
      const h3 = await createHarness(t, { stateDir: dir, jaeger, maxSpans: 5 });
      const r3 = await fetch(`http://127.0.0.1:${h3.gate.httpPort}/v1/traces`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: encodeOtlpJson({ spanCount: 1 }),
      });
      assert.equal(r3.status, 200);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("fails closed on corrupt state file or non-empty Jaeger store without matching state", async (t) => {
    const dir = mkdtempSync(join(tmpdir(), "trace-gate-failclosed-"));
    try {
      // 1. Corrupt state file
      writeFileSync(join(dir, "budget.json"), "{corrupt");
      const h1 = await createHarness(t, { stateDir: dir });
      try {
        const res = await fetch(`http://127.0.0.1:${h1.gate.httpPort}/v1/traces`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: encodeOtlpJson({ spanCount: 1 }),
        });
        assert.equal(res.status, 503);
        assert.deepEqual(await res.json(), { code: 14, message: "trace gate unavailable" });
        const health = await fetch(`http://127.0.0.1:${h1.gate.healthPort}/healthz`);
        assert.equal(health.status, 503);
      } finally {
        await h1.gate.close();
      }

      // 2. Missing state file, but Jaeger already has services (not a verified fresh store)
      rmSync(join(dir, "budget.json"), { force: true });
      const h2 = await createHarness(t, { stateDir: dir, jaegerInit: { services: ["already-present"] } });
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
        await h2.gate.close();
      }
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
