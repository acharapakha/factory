// Admission gate for local Jaeger OTLP ingestion (gRPC 4317 and HTTP 4318).
// Bounds per-request decoded size and shared store-lifetime span/byte budgets
// across both protocols so Badger's ephemeral tmpfs cannot fill and crash.

import { closeSync, fsyncSync, mkdirSync, openSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import http from "node:http";
import http2 from "node:http2";
import { dirname } from "node:path";
import { promisify } from "node:util";
import { gunzip } from "node:zlib";

const GRPC_EXPORT_PATH = "/opentelemetry.proto.collector.trace.v1.TraceService/Export";
const DEFAULT_MAX_SPANS = 20_000;
const DEFAULT_MAX_BYTES = 32 * 1024 * 1024;
const DEFAULT_MAX_REQUEST_BYTES = 1024 * 1024;

class GateError extends Error {
  constructor(kind, message) {
    super(message);
    this.kind = kind;
  }
}

// Inspect OTLP framing and the fields needed for admission. Jaeger still
// decodes span contents. The gate runs in the stock Node container.

function readVarint(buf, offset, end) {
  let value = 0n;
  let shift = 0n;
  let pos = offset;
  while (pos < end) {
    const byte = buf[pos];
    pos += 1;
    if (shift === 63n && byte > 1) throw new GateError("malformed", "protobuf varint overflow");
    value |= BigInt(byte & 0x7f) << shift;
    if ((byte & 0x80) === 0) return { value, next: pos };
    shift += 7n;
  }
  throw new GateError("malformed", "truncated protobuf varint");
}

function walkMessage(buf, start, end, onField) {
  let pos = start;
  while (pos < end) {
    const tag = readVarint(buf, pos, end);
    pos = tag.next;
    const fieldNumber = Number(tag.value >> 3n);
    const wireType = Number(tag.value & 7n);
    if (fieldNumber <= 0 || fieldNumber > 0x1fffffff) throw new GateError("malformed", "invalid protobuf field number");

    if (wireType === 0) {
      const v = readVarint(buf, pos, end);
      onField(fieldNumber, wireType, pos, v.next);
      pos = v.next;
    } else if (wireType === 1) {
      if (pos + 8 > end) throw new GateError("malformed", "truncated 64-bit field");
      onField(fieldNumber, wireType, pos, pos + 8);
      pos += 8;
    } else if (wireType === 2) {
      const len = readVarint(buf, pos, end);
      const byteLen = Number(len.value);
      if (!Number.isSafeInteger(byteLen) || byteLen < 0 || len.next + byteLen > end) {
        throw new GateError("malformed", "truncated length-delimited field");
      }
      onField(fieldNumber, wireType, len.next, len.next + byteLen);
      pos = len.next + byteLen;
    } else if (wireType === 5) {
      if (pos + 4 > end) throw new GateError("malformed", "truncated 32-bit field");
      onField(fieldNumber, wireType, pos, pos + 4);
      pos += 4;
    } else {
      throw new GateError("malformed", `unsupported protobuf wire type ${wireType}`);
    }
  }
}

function validateSpanProto(buf, start, end) {
  let traceId = false;
  let spanId = false;
  walkMessage(buf, start, end, (field, wireType, from, to) => {
    if (field !== 1 && field !== 2) return;
    if (wireType !== 2 || to - from !== (field === 1 ? 16 : 8) || !buf.subarray(from, to).some(Boolean)) {
      throw new GateError("malformed", "invalid trace or span ID");
    }
    if (field === 1) traceId = true;
    else spanId = true;
  });
  if (!traceId || !spanId) throw new GateError("malformed", "missing trace or span ID");
}

// Count the complete decoded request once. Jaeger copies resource and scope
// metadata onto each span, so charge the remaining copies separately.
function accountOtlpProtobuf(buf) {
  let spans = 0;
  let expandedBytes = buf.length;
  walkMessage(buf, 0, buf.length, (reqField, reqWire, start, end) => {
    if (reqField !== 1) return;
    if (reqWire !== 2) throw new GateError("malformed", "invalid resource_spans");
    let resourceBytes = 0;
    let resourceSpans = 0;
    walkMessage(buf, start, end, (field, wire, from, to) => {
      if (field > 3) return;
      if (wire !== 2) throw new GateError("malformed", "invalid ResourceSpans field");
      if (field !== 2) {
        if (field === 1) walkMessage(buf, from, to, () => {});
        resourceBytes += to - from;
        return;
      }

      let scopeBytes = 0;
      let scopeSpans = 0;
      walkMessage(buf, from, to, (key, type, a, b) => {
        if (key > 3) return;
        if (type !== 2) throw new GateError("malformed", "invalid ScopeSpans field");
        if (key === 2) {
          validateSpanProto(buf, a, b);
          scopeSpans++;
        } else {
          if (key === 1) walkMessage(buf, a, b, () => {});
          scopeBytes += b - a;
        }
      });
      resourceSpans += scopeSpans;
      expandedBytes += Math.max(0, scopeSpans - 1) * scopeBytes;
    });
    spans += resourceSpans;
    expandedBytes += Math.max(0, resourceSpans - 1) * resourceBytes;
  });
  return { spans, expandedBytes };
}

function checkObject(value, fields) {
  if (
    !value ||
    typeof value !== "object" ||
    Array.isArray(value) ||
    JSON.isRawJSON(value) ||
    (fields && Object.keys(value).some((key) => !fields.includes(key)))
  ) {
    throw new GateError("malformed", "invalid OTLP JSON object");
  }
}

function list(value = []) {
  if (!Array.isArray(value)) throw new GateError("malformed", "expected an OTLP array");
  return value;
}

function extraBytes(count, shared, schemaUrl = "") {
  if (shared !== undefined) checkObject(shared);
  if (typeof schemaUrl !== "string") throw new GateError("malformed", "invalid schemaUrl");
  return (
    Math.max(0, count - 1) * (Buffer.byteLength(schemaUrl) + (shared ? Buffer.byteLength(JSON.stringify(shared)) : 0))
  );
}

function accountOtlpJson(buf, maxBytes) {
  // Collector also accepts snake_case and appends repeated JSON keys. Only
  // forward the camelCase object we charged, preserving numeric literals.
  const parsed = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(buf), (_, value, context) =>
    typeof value === "number" ? JSON.rawJSON(context.source) : value,
  );
  checkObject(parsed, ["resourceSpans"]);
  const body = Buffer.from(JSON.stringify(parsed));
  if (body.length > maxBytes) throw new GateError("too_large", "JSON exceeds request limit");
  let spans = 0;
  let expandedBytes = Math.max(body.length, buf.length);
  for (const rs of list(parsed.resourceSpans)) {
    checkObject(rs, ["resource", "scopeSpans", "schemaUrl"]);
    let count = 0;
    for (const ss of list(rs.scopeSpans)) {
      checkObject(ss, ["scope", "spans", "schemaUrl"]);
      const batch = list(ss.spans);
      for (const span of batch) {
        checkObject(span);
        if (
          typeof span.traceId !== "string" ||
          !/^(?!0{32})[a-f0-9]{32}$/i.test(span.traceId) ||
          typeof span.spanId !== "string" ||
          !/^(?!0{16})[a-f0-9]{16}$/i.test(span.spanId) ||
          "trace_id" in span ||
          "span_id" in span
        ) {
          throw new GateError("malformed", "invalid trace or span ID");
        }
      }
      count += batch.length;
      expandedBytes += extraBytes(batch.length, ss.scope, ss.schemaUrl);
    }
    spans += count;
    expandedBytes += extraBytes(count, rs.resource, rs.schemaUrl);
  }
  return { spans, expandedBytes, body };
}

async function readStreamBounded(stream, maxBytes) {
  const chunks = [];
  let total = 0;
  // Destroying the request here would also destroy our refusal response.
  for await (const chunk of stream.iterator({ destroyOnReturn: false })) {
    total += chunk.length;
    if (total > maxBytes) {
      stream.resume();
      throw new GateError("too_large", "request exceeds byte limit");
    }
    chunks.push(chunk);
  }
  return Buffer.concat(chunks, total);
}

const decompress = promisify(gunzip);
async function gunzipBounded(compressed, maxOutputLength) {
  try {
    return await decompress(compressed, { maxOutputLength });
  } catch (err) {
    if (err.code === "ERR_BUFFER_TOO_LARGE") throw new GateError("too_large", "decoded payload exceeds byte limit");
    throw new GateError("malformed", "invalid gzip payload");
  }
}

// --- Persistent budget state ---

function persistStateAtomic(stateFile, data) {
  mkdirSync(dirname(stateFile), { recursive: true });
  const tmpFile = `${stateFile}.tmp.${process.pid}`;
  const payload = `${JSON.stringify(data)}\n`;
  writeFileSync(tmpFile, payload, { mode: 0o600, flush: true });
  renameSync(tmpFile, stateFile);
  const fd = openSync(dirname(stateFile), "r");
  try {
    fsyncSync(fd);
  } finally {
    closeSync(fd);
  }
}

function readJsonIfPresent(path) {
  try {
    return JSON.parse(readFileSync(path, "utf8"));
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }
}

function validTime(value) {
  return typeof value === "string" && Number.isFinite(Date.parse(value));
}

async function fetchJson(url) {
  const res = await fetch(url, { signal: AbortSignal.timeout(3000), redirect: "error" });
  if (!res.ok) {
    await res.body?.cancel();
    throw new Error(`HTTP ${res.status}`);
  }
  return res.json();
}

async function initializeBudget({ stateFile, jaegerStatusUrl, jaegerServicesUrl }) {
  const status = await fetchJson(jaegerStatusUrl);
  if (status?.healthy !== true || !validTime(status.start_time)) {
    throw new Error("jaeger is unhealthy or missing start_time");
  }

  // TTL can empty the index. Losing budget.json alone must never refund
  // reservations for this Jaeger run.
  const identity = `${stateFile}.store`;
  const previous = readJsonIfPresent(identity);
  const budget = readJsonIfPresent(stateFile);
  if (previous !== undefined && !validTime(previous)) throw new Error("invalid store identity");
  if (budget !== undefined) {
    if (
      budget?.version !== 1 ||
      !validTime(budget.storeStartTime) ||
      ![budget.spansUsed, budget.bytesUsed, budget.refusals].every((n) => Number.isSafeInteger(n) && n >= 0)
    ) {
      throw new Error("invalid trace budget");
    }
    if (budget.storeStartTime === status.start_time) return budget;
  }
  if (previous === status.start_time) throw new Error("missing or mismatched budget for current store");

  const index = await fetchJson(jaegerServicesUrl);
  if (!Array.isArray(index?.services) || index.services.length !== 0) {
    throw new Error("could not verify empty Jaeger store");
  }
  const fresh = { version: 1, storeStartTime: status.start_time, spansUsed: 0, bytesUsed: 0, refusals: 0 };
  persistStateAtomic(identity, status.start_time);
  persistStateAtomic(stateFile, fresh);
  return fresh;
}

// --- Gate server ---

export async function startTraceGate(options = {}) {
  const {
    host = "127.0.0.1",
    httpPort = 4318,
    grpcPort = 4317,
    healthPort = 14319,
    upstreamHost = "127.0.0.1",
    upstreamHttpPort = 14318,
    upstreamGrpcPort = 14317,
    jaegerStatusUrl = "http://127.0.0.1:13133/status",
    jaegerServicesUrl = "http://127.0.0.1:16686/api/v3/services",
    stateFile = "/state/budget.json",
    maxSpans = DEFAULT_MAX_SPANS,
    maxBytes = DEFAULT_MAX_BYTES,
    maxRequestBytes = DEFAULT_MAX_REQUEST_BYTES,
  } = options;

  let failure;
  const state = await initializeBudget({ stateFile, jaegerStatusUrl, jaegerServicesUrl }).catch((err) => {
    failure = `budget initialization failed: ${err.message}`;
  });

  function snapshot() {
    if (failure) {
      return { status: "unavailable", degraded: true, reason: failure };
    }
    const degraded = state.refusals > 0 || state.spansUsed >= maxSpans || state.bytesUsed >= maxBytes;
    return {
      status: degraded ? "degraded" : "ok",
      degraded,
      storeStartTime: state.storeStartTime,
      spansUsed: state.spansUsed,
      maxSpans,
      bytesUsed: state.bytesUsed,
      maxBytes,
      refusals: state.refusals,
    };
  }

  function reserve(spans, bytes) {
    if (failure) {
      return { ok: false, kind: "unavailable", reason: failure };
    }
    const nextSpans = state.spansUsed + spans;
    const nextBytes = state.bytesUsed + bytes;
    const refused = nextSpans > maxSpans || nextBytes > maxBytes;
    if (refused) state.refusals++;
    else {
      state.spansUsed = nextSpans;
      state.bytesUsed = nextBytes;
    }
    try {
      persistStateAtomic(stateFile, state);
    } catch (err) {
      failure = `state persistence failed: ${err.message}`;
      return { ok: false, kind: "unavailable", reason: failure };
    }
    return refused ? { ok: false, kind: "quota", reason: "trace budget exhausted" } : { ok: true };
  }

  // --- OTLP/HTTP server ---

  const agent = new http.Agent({ keepAlive: true });
  const httpServer = http.createServer(async (req, res) => {
    function reject(status, error) {
      res.writeHead(status, { "content-type": "application/json" });
      res.end(JSON.stringify({ error }));
    }
    if (req.url?.split("?")[0] !== "/v1/traces") return reject(404, "not found");
    if (req.method !== "POST") return reject(405, "method not allowed");

    const contentType = String(req.headers["content-type"] ?? "")
      .split(";")[0]
      .trim()
      .toLowerCase();
    if (contentType !== "application/json" && contentType !== "application/x-protobuf") {
      return reject(415, "unsupported content-type");
    }

    const encoding = String(req.headers["content-encoding"] ?? "")
      .trim()
      .toLowerCase();
    if (encoding !== "" && encoding !== "gzip" && encoding !== "identity") {
      return reject(415, "unsupported content-encoding");
    }

    let rawBody;
    let decoded;
    let cost;
    try {
      rawBody = await readStreamBounded(req, maxRequestBytes);
      decoded = encoding === "gzip" ? await gunzipBounded(rawBody, maxRequestBytes) : rawBody;
      cost =
        contentType === "application/json" ? accountOtlpJson(decoded, maxRequestBytes) : accountOtlpProtobuf(decoded);
      decoded = cost.body ?? decoded;
    } catch (err) {
      const status = err instanceof GateError && err.kind === "too_large" ? 413 : 400;
      return reject(status, err instanceof GateError ? err.message : "invalid request");
    }

    if (res.destroyed) return;
    const admission = reserve(cost.spans, cost.expandedBytes);
    if (!admission.ok) {
      const status = admission.kind === "quota" ? 429 : 503;
      return reject(status, admission.reason);
    }

    const forwardHeaders = {
      "content-type": contentType,
      "content-length": String(decoded.length),
    };
    const upstreamReq = http.request(
      {
        agent,
        hostname: upstreamHost,
        port: upstreamHttpPort,
        method: "POST",
        path: "/v1/traces",
        headers: forwardHeaders,
        timeout: 10_000,
      },
      (upstreamRes) => {
        res.writeHead(upstreamRes.statusCode ?? 502, {
          "content-type": upstreamRes.headers["content-type"] ?? "application/json",
        });
        upstreamRes.on("error", () => res.destroy());
        upstreamRes.pipe(res);
      },
    );
    upstreamReq.on("error", () => {
      if (!res.headersSent) reject(502, "upstream jaeger unavailable");
      else res.destroy();
    });
    upstreamReq.on("timeout", () => {
      upstreamReq.destroy(new Error("upstream timeout"));
    });
    res.on("close", () => upstreamReq.destroy());
    upstreamReq.end(decoded);
  });

  // --- OTLP/gRPC (HTTP/2) server ---

  let upstreamH2 = null;
  function getUpstreamH2() {
    if (upstreamH2 && !upstreamH2.closed && !upstreamH2.destroyed) return upstreamH2;
    const session = http2.connect(`http://${upstreamHost}:${upstreamGrpcPort}`);
    upstreamH2 = session;
    grpcSessions.add(session);
    session.on("error", () => session.destroy());
    session.on("close", () => grpcSessions.delete(session));
    return session;
  }

  function respondGrpcError(stream, grpcStatus, message) {
    if (stream.closed || stream.destroyed) return;
    stream.respond(
      {
        ":status": 200,
        "content-type": "application/grpc",
        "grpc-status": String(grpcStatus),
        "grpc-message": encodeURIComponent(message),
      },
      { endStream: true },
    );
  }

  const grpcSessions = new Set();
  const grpcServer = http2.createServer();
  grpcServer.on("session", (session) => {
    grpcSessions.add(session);
    session.on("close", () => grpcSessions.delete(session));
  });
  grpcServer.on("stream", async (stream, headers) => {
    stream.on("error", () => stream.destroy());
    const path = String(headers[":path"] ?? "");
    if (path !== GRPC_EXPORT_PATH) {
      respondGrpcError(stream, 12, `unimplemented path: ${path}`);
      return;
    }

    const contentType = String(headers["content-type"] ?? "").toLowerCase();
    if (headers[":method"] !== "POST" || !["application/grpc", "application/grpc+proto"].includes(contentType)) {
      respondGrpcError(stream, 3, "unsupported content-type");
      return;
    }

    const grpcEncoding = String(headers["grpc-encoding"] ?? "")
      .trim()
      .toLowerCase();

    let rawFrame;
    let decoded;
    let cost;
    try {
      rawFrame = await readStreamBounded(stream, maxRequestBytes + 5);
      if (rawFrame.length < 5) throw new GateError("malformed", "truncated gRPC frame header");
      const compressedFlag = rawFrame.readUInt8(0);
      const frameLen = rawFrame.readUInt32BE(1);
      if (compressedFlag !== 0 && compressedFlag !== 1) {
        throw new GateError("malformed", "invalid gRPC compression flag");
      }
      if (5 + frameLen !== rawFrame.length) {
        throw new GateError("malformed", "gRPC frame length mismatch");
      }

      const framePayload = rawFrame.subarray(5);
      if (compressedFlag === 1) {
        if (grpcEncoding !== "gzip") {
          throw new GateError("malformed", `unsupported grpc-encoding: ${grpcEncoding || "none"}`);
        }
        decoded = await gunzipBounded(framePayload, maxRequestBytes);
      } else {
        decoded = framePayload;
      }
      cost = accountOtlpProtobuf(decoded);
    } catch (err) {
      const code = err instanceof GateError && err.kind === "too_large" ? 8 : 3;
      respondGrpcError(stream, code, err.message);
      return;
    }

    if (stream.closed || stream.destroyed) return;
    const admission = reserve(cost.spans, cost.expandedBytes);
    if (!admission.ok) {
      const code = admission.kind === "quota" ? 8 : 14;
      respondGrpcError(stream, code, admission.reason);
      return;
    }

    const forwardHeader = Buffer.alloc(5);
    forwardHeader.writeUInt8(0, 0);
    forwardHeader.writeUInt32BE(decoded.length, 1);
    const forwardFrame = Buffer.concat([forwardHeader, decoded]);

    const client = getUpstreamH2();
    const upStream = client.request({
      ":method": "POST",
      ":path": GRPC_EXPORT_PATH,
      "content-type": "application/grpc",
      te: "trailers",
    });
    let trailers = { "grpc-status": "14" };
    function statusFrom(h) {
      trailers = {
        "grpc-status": String(h["grpc-status"] ?? "14"),
        ...(h["grpc-message"] ? { "grpc-message": String(h["grpc-message"]) } : {}),
      };
    }
    function finish() {
      if (stream.closed || stream.destroyed || stream.writableEnded) return;
      if (!stream.headersSent) return respondGrpcError(stream, 14, "upstream jaeger unavailable");
      stream.once("wantTrailers", () => {
        if (!stream.closed && !stream.destroyed) stream.sendTrailers(trailers);
      });
      stream.end();
    }
    stream.once("close", () => upStream.destroy());
    upStream.setTimeout(10_000, () => upStream.destroy());
    upStream.on("response", (h) => {
      if (stream.closed || stream.destroyed) return;
      statusFrom(h);
      stream.respond({ ":status": 200, "content-type": "application/grpc" }, { waitForTrailers: true });
    });
    upStream.on("data", (chunk) => {
      if (!stream.closed && !stream.destroyed) stream.write(chunk);
    });
    upStream.on("trailers", statusFrom);
    upStream.on("end", finish);
    upStream.on("error", finish);
    upStream.on("close", finish);
    upStream.end(forwardFrame);
  });

  // --- Health / status server (loopback only) ---

  const healthServer = http.createServer((req, res) => {
    const urlPath = (req.url ?? "").split("?")[0];
    if (urlPath !== "/healthz") {
      res.writeHead(404);
      res.end();
      return;
    }
    const snap = snapshot();
    res.writeHead(failure ? 503 : 200, { "content-type": "application/json" });
    res.end(`${JSON.stringify(snap)}\n`);
  });

  const listen = (srv, port, bindHost) =>
    new Promise((resolve, reject) => {
      srv.once("error", reject);
      srv.listen(port, bindHost, () => {
        srv.off("error", reject);
        resolve(srv.address().port);
      });
    });

  const [boundHttpPort, boundGrpcPort, boundHealthPort] = await Promise.all([
    listen(httpServer, httpPort, host),
    listen(grpcServer, grpcPort, host),
    listen(healthServer, healthPort, "127.0.0.1"),
  ]).catch((err) => {
    httpServer.close();
    grpcServer.close();
    healthServer.close();
    throw err;
  });

  return {
    httpPort: boundHttpPort,
    grpcPort: boundGrpcPort,
    healthPort: boundHealthPort,
    snapshot,
    async close() {
      agent.destroy();
      httpServer.closeAllConnections();
      healthServer.closeAllConnections();
      for (const session of grpcSessions) session.destroy();
      await Promise.all([
        new Promise((r) => httpServer.close(r)),
        new Promise((r) => grpcServer.close(r)),
        new Promise((r) => healthServer.close(r)),
      ]);
    },
  };
}

if (import.meta.main) {
  const gate = await startTraceGate({ host: process.argv.includes("--container") ? "0.0.0.0" : "127.0.0.1" });
  const snap = gate.snapshot();
  console.log(
    `trace-gate listening (http=${gate.httpPort}, grpc=${gate.grpcPort}, health=127.0.0.1:${gate.healthPort}, status=${snap.status})`,
  );
  const shutdown = async () => {
    await gate.close();
    process.exit(0);
  };
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}
