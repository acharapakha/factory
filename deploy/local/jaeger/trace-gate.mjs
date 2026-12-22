// Admission gate for local Jaeger OTLP ingestion (gRPC 4317 and HTTP 4318).
// Bounds per-request decoded size and shared store-lifetime span/byte budgets
// across both protocols so Badger's ephemeral tmpfs cannot fill and crash.

import { closeSync, fsyncSync, mkdirSync, openSync, readFileSync, renameSync, writeSync } from "node:fs";
import http from "node:http";
import http2 from "node:http2";
import { dirname } from "node:path";
import { createGunzip } from "node:zlib";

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

// --- Protobuf wire parser (strict, zero dependencies) ---

function readVarint(buf, offset, end) {
  let value = 0n;
  let shift = 0n;
  let pos = offset;
  while (pos < end) {
    const byte = buf[pos];
    pos += 1;
    value |= BigInt(byte & 0x7f) << shift;
    if ((byte & 0x80) === 0) return { value, next: pos };
    shift += 7n;
    if (shift > 63n) throw new GateError("malformed", "protobuf varint overflow");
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
    if (fieldNumber <= 0) throw new GateError("malformed", "invalid protobuf field number");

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
  walkMessage(buf, start, end, (field, wireType, fStart, fEnd) => {
    if (field === 1 && wireType === 2 && fEnd - fStart !== 16 && fEnd - fStart !== 0) {
      throw new GateError("malformed", "invalid span trace_id length");
    }
    if (field === 2 && wireType === 2 && fEnd - fStart !== 8 && fEnd - fStart !== 0) {
      throw new GateError("malformed", "invalid span span_id length");
    }
  });
}

function accountOtlpProtobuf(buf) {
  let spans = 0;
  let expandedBytes = 0;

  walkMessage(buf, 0, buf.length, (reqField, reqWire, rsStart, rsEnd) => {
    if (reqField !== 1) return;
    if (reqWire !== 2) throw new GateError("malformed", "resource_spans must be length-delimited");

    let resourceBytes = 0;
    const scopeRanges = [];

    walkMessage(buf, rsStart, rsEnd, (rsField, rsWire, fStart, fEnd) => {
      if (rsField === 1) {
        if (rsWire !== 2) throw new GateError("malformed", "resource must be length-delimited");
        walkMessage(buf, fStart, fEnd, () => {});
        resourceBytes += fEnd - fStart;
      } else if (rsField === 2) {
        if (rsWire !== 2) throw new GateError("malformed", "scope_spans must be length-delimited");
        scopeRanges.push([fStart, fEnd]);
      } else if (rsField === 3 && rsWire === 2) {
        resourceBytes += fEnd - fStart;
      }
    });

    for (const [ssStart, ssEnd] of scopeRanges) {
      let scopeBytes = 0;
      const spanRanges = [];

      walkMessage(buf, ssStart, ssEnd, (ssField, ssWire, fStart, fEnd) => {
        if (ssField === 1) {
          if (ssWire !== 2) throw new GateError("malformed", "scope must be length-delimited");
          walkMessage(buf, fStart, fEnd, () => {});
          scopeBytes += fEnd - fStart;
        } else if (ssField === 2) {
          if (ssWire !== 2) throw new GateError("malformed", "span must be length-delimited");
          spanRanges.push([fStart, fEnd]);
        } else if (ssField === 3 && ssWire === 2) {
          scopeBytes += fEnd - fStart;
        }
      });

      for (const [spStart, spEnd] of spanRanges) {
        validateSpanProto(buf, spStart, spEnd);
        spans += 1;
        expandedBytes += spEnd - spStart + resourceBytes + scopeBytes;
      }
    }
  });

  return { spans, expandedBytes };
}

function accountOtlpJson(buf) {
  let parsed;
  try {
    parsed = JSON.parse(buf.toString("utf8"));
  } catch {
    throw new GateError("malformed", "invalid JSON payload");
  }
  if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new GateError("malformed", "OTLP JSON root must be an object");
  }
  const resourceSpans = parsed.resourceSpans ?? [];
  if (!Array.isArray(resourceSpans)) {
    throw new GateError("malformed", "resourceSpans must be an array");
  }

  let spans = 0;
  let expandedBytes = 0;

  for (const rs of resourceSpans) {
    if (rs === null || typeof rs !== "object" || Array.isArray(rs)) {
      throw new GateError("malformed", "resourceSpans entry must be an object");
    }
    const resourceBytes =
      (rs.resource !== undefined ? Buffer.byteLength(JSON.stringify(rs.resource)) : 0) +
      (typeof rs.schemaUrl === "string" ? Buffer.byteLength(rs.schemaUrl) : 0);
    const scopeSpans = rs.scopeSpans ?? [];
    if (!Array.isArray(scopeSpans)) {
      throw new GateError("malformed", "scopeSpans must be an array");
    }
    for (const ss of scopeSpans) {
      if (ss === null || typeof ss !== "object" || Array.isArray(ss)) {
        throw new GateError("malformed", "scopeSpans entry must be an object");
      }
      const scopeBytes =
        (ss.scope !== undefined ? Buffer.byteLength(JSON.stringify(ss.scope)) : 0) +
        (typeof ss.schemaUrl === "string" ? Buffer.byteLength(ss.schemaUrl) : 0);
      const list = ss.spans ?? [];
      if (!Array.isArray(list)) {
        throw new GateError("malformed", "spans must be an array");
      }
      for (const span of list) {
        if (span === null || typeof span !== "object" || Array.isArray(span)) {
          throw new GateError("malformed", "span entry must be an object");
        }
        spans += 1;
        expandedBytes += Buffer.byteLength(JSON.stringify(span)) + resourceBytes + scopeBytes;
      }
    }
  }

  return { spans, expandedBytes };
}

// --- Bounded stream reading and decompression ---

function readStreamBounded(stream, maxBytes) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    let settled = false;
    const fail = (err) => {
      if (settled) return;
      settled = true;
      stream.destroy();
      reject(err);
    };
    stream.on("data", (chunk) => {
      if (settled) return;
      total += chunk.length;
      if (total > maxBytes) {
        fail(new GateError("too_large", `request exceeds ${maxBytes} byte limit`));
        return;
      }
      chunks.push(chunk);
    });
    stream.on("end", () => {
      if (settled) return;
      settled = true;
      resolve(Buffer.concat(chunks, total));
    });
    stream.on("error", (err) => fail(err));
  });
}

function gunzipBounded(compressed, maxBytes) {
  return new Promise((resolve, reject) => {
    const gunzip = createGunzip({ maxOutputLength: maxBytes + 1 });
    const chunks = [];
    let total = 0;
    let settled = false;
    const fail = (err) => {
      if (settled) return;
      settled = true;
      gunzip.destroy();
      reject(err);
    };
    gunzip.on("data", (chunk) => {
      if (settled) return;
      total += chunk.length;
      if (total > maxBytes) {
        fail(new GateError("too_large", `decoded payload exceeds ${maxBytes} byte limit`));
        return;
      }
      chunks.push(chunk);
    });
    gunzip.on("end", () => {
      if (settled) return;
      settled = true;
      resolve(Buffer.concat(chunks, total));
    });
    gunzip.on("error", (err) => {
      if (err && err.code === "ERR_BUFFER_TOO_LARGE") {
        fail(new GateError("too_large", `decoded payload exceeds ${maxBytes} byte limit`));
        return;
      }
      fail(new GateError("malformed", `invalid gzip payload: ${err.message}`));
    });
    gunzip.end(compressed);
  });
}

// --- Persistent budget state ---

function persistStateAtomic(stateFile, data) {
  mkdirSync(dirname(stateFile), { recursive: true });
  const tmpFile = `${stateFile}.tmp.${process.pid}`;
  const payload = `${JSON.stringify(data)}\n`;
  const fd = openSync(tmpFile, "w", 0o600);
  try {
    writeSync(fd, payload, 0, "utf8");
    fsyncSync(fd);
  } finally {
    closeSync(fd);
  }
  renameSync(tmpFile, stateFile);
}

function readPersistedState(stateFile) {
  let raw;
  try {
    raw = readFileSync(stateFile, "utf8");
  } catch (err) {
    if (err && err.code === "ENOENT") return { status: "missing" };
    return { status: "corrupt", reason: `could not read state file: ${err.message}` };
  }
  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return { status: "corrupt", reason: "state file is not valid JSON" };
  }
  const valid =
    parsed !== null &&
    typeof parsed === "object" &&
    parsed.version === 1 &&
    typeof parsed.storeStartTime === "string" &&
    parsed.storeStartTime.length > 0 &&
    Number.isSafeInteger(parsed.spansUsed) &&
    parsed.spansUsed >= 0 &&
    Number.isSafeInteger(parsed.bytesUsed) &&
    parsed.bytesUsed >= 0 &&
    Number.isSafeInteger(parsed.refusals) &&
    parsed.refusals >= 0;
  if (!valid) return { status: "corrupt", reason: "state file failed schema validation" };
  return { status: "ok", data: parsed };
}

async function fetchJson(url, timeoutMs = 3000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { signal: controller.signal });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

async function initializeBudget({ stateFile, jaegerStatusUrl, jaegerServicesUrl }) {
  let status;
  try {
    status = await fetchJson(jaegerStatusUrl);
  } catch (err) {
    return { ready: false, reason: `jaeger status unreachable: ${err.message}` };
  }
  if (status?.healthy !== true || typeof status.start_time !== "string" || status.start_time.length === 0) {
    return { ready: false, reason: "jaeger status is not healthy or missing start_time" };
  }

  const existing = readPersistedState(stateFile);
  if (existing.status === "corrupt") {
    return { ready: false, reason: existing.reason };
  }
  if (existing.status === "ok" && existing.data.storeStartTime === status.start_time) {
    return { ready: true, ...existing.data };
  }

  // Either missing state or Jaeger restarted with a new start_time:
  // initialize a new budget ONLY for a verified fresh (empty) store.
  let servicesBody;
  try {
    servicesBody = await fetchJson(jaegerServicesUrl);
  } catch (err) {
    return { ready: false, reason: `jaeger services check failed: ${err.message}` };
  }
  if (!servicesBody || !Array.isArray(servicesBody.services) || servicesBody.services.length !== 0) {
    return { ready: false, reason: "refusing to initialize budget on non-empty Jaeger store" };
  }

  const fresh = {
    version: 1,
    storeStartTime: status.start_time,
    spansUsed: 0,
    bytesUsed: 0,
    refusals: 0,
  };
  try {
    persistStateAtomic(stateFile, fresh);
  } catch (err) {
    return { ready: false, reason: `could not persist fresh budget state: ${err.message}` };
  }
  return { ready: true, ...fresh };
}

// --- Gate server ---

export async function startTraceGate(options = {}, env = process.env) {
  const host = options.host ?? env.TRACE_GATE_HOST ?? "0.0.0.0";
  const httpPort = options.httpPort ?? Number(env.TRACE_GATE_HTTP_PORT ?? 4318);
  const grpcPort = options.grpcPort ?? Number(env.TRACE_GATE_GRPC_PORT ?? 4317);
  const healthPort = options.healthPort ?? Number(env.TRACE_GATE_HEALTH_PORT ?? 14319);
  const upstreamHost = options.upstreamHost ?? env.JAEGER_UPSTREAM_HOST ?? "127.0.0.1";
  const upstreamHttpPort = options.upstreamHttpPort ?? Number(env.JAEGER_UPSTREAM_HTTP_PORT ?? 14318);
  const upstreamGrpcPort = options.upstreamGrpcPort ?? Number(env.JAEGER_UPSTREAM_GRPC_PORT ?? 14317);
  const jaegerStatusUrl = options.jaegerStatusUrl ?? env.JAEGER_STATUS_URL ?? "http://127.0.0.1:13133/status";
  const jaegerServicesUrl =
    options.jaegerServicesUrl ?? env.JAEGER_SERVICES_URL ?? "http://127.0.0.1:16686/api/v3/services";
  const stateFile = options.stateFile ?? env.TRACE_GATE_STATE_FILE ?? "/state/budget.json";
  const maxSpans = options.maxSpans ?? Number(env.TRACE_GATE_MAX_SPANS ?? DEFAULT_MAX_SPANS);
  const maxBytes = options.maxBytes ?? Number(env.TRACE_GATE_MAX_BYTES ?? DEFAULT_MAX_BYTES);
  const maxRequestBytes =
    options.maxRequestBytes ?? Number(env.TRACE_GATE_MAX_REQUEST_BYTES ?? DEFAULT_MAX_REQUEST_BYTES);

  const state = await initializeBudget({ stateFile, jaegerStatusUrl, jaegerServicesUrl });

  function snapshot() {
    if (!state.ready) {
      return { status: "unavailable", degraded: true, reason: state.reason };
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
    if (!state.ready) {
      return { ok: false, kind: "unavailable", reason: state.reason };
    }
    const nextSpans = state.spansUsed + spans;
    const nextBytes = state.bytesUsed + bytes;
    if (nextSpans > maxSpans || nextBytes > maxBytes) {
      state.refusals += 1;
      try {
        persistStateAtomic(stateFile, {
          version: 1,
          storeStartTime: state.storeStartTime,
          spansUsed: state.spansUsed,
          bytesUsed: state.bytesUsed,
          refusals: state.refusals,
        });
      } catch (err) {
        state.ready = false;
        state.reason = `state persistence failed: ${err.message}`;
        return { ok: false, kind: "unavailable", reason: state.reason };
      }
      return {
        ok: false,
        kind: "quota",
        reason: `trace budget exhausted (${state.spansUsed}/${maxSpans} spans, ${state.bytesUsed}/${maxBytes} bytes)`,
      };
    }

    const updated = {
      version: 1,
      storeStartTime: state.storeStartTime,
      spansUsed: nextSpans,
      bytesUsed: nextBytes,
      refusals: state.refusals,
    };
    try {
      persistStateAtomic(stateFile, updated);
    } catch (err) {
      state.ready = false;
      state.reason = `state persistence failed: ${err.message}`;
      return { ok: false, kind: "unavailable", reason: state.reason };
    }
    state.spansUsed = nextSpans;
    state.bytesUsed = nextBytes;
    return { ok: true };
  }

  // --- OTLP/HTTP server ---

  const httpServer = http.createServer(async (req, res) => {
    const urlPath = (req.url ?? "").split("?")[0];
    if (urlPath !== "/v1/traces") {
      res.writeHead(404, { "content-type": "application/json" });
      res.end(JSON.stringify({ error: "not found" }));
      return;
    }
    if (req.method !== "POST") {
      res.writeHead(405, { "content-type": "application/json" });
      res.end(JSON.stringify({ error: "method not allowed" }));
      return;
    }

    const contentType = String(req.headers["content-type"] ?? "")
      .split(";")[0]
      .trim()
      .toLowerCase();
    if (contentType !== "application/json" && contentType !== "application/x-protobuf") {
      res.writeHead(415, { "content-type": "application/json" });
      res.end(JSON.stringify({ error: "unsupported content-type" }));
      return;
    }

    const encoding = String(req.headers["content-encoding"] ?? "")
      .trim()
      .toLowerCase();
    if (encoding !== "" && encoding !== "gzip" && encoding !== "identity") {
      res.writeHead(415, { "content-type": "application/json" });
      res.end(JSON.stringify({ error: "unsupported content-encoding" }));
      return;
    }

    let rawBody;
    let decoded;
    let cost;
    try {
      rawBody = await readStreamBounded(req, maxRequestBytes);
      decoded = encoding === "gzip" ? await gunzipBounded(rawBody, maxRequestBytes) : rawBody;
      cost = contentType === "application/json" ? accountOtlpJson(decoded) : accountOtlpProtobuf(decoded);
    } catch (err) {
      const status = err instanceof GateError && err.kind === "too_large" ? 413 : 400;
      res.writeHead(status, { "content-type": "application/json" });
      res.end(JSON.stringify({ error: err.message }));
      return;
    }

    const admission = reserve(cost.spans, cost.expandedBytes);
    if (!admission.ok) {
      const status = admission.kind === "quota" ? 429 : 503;
      res.writeHead(status, { "content-type": "application/json" });
      res.end(JSON.stringify({ error: admission.reason }));
      return;
    }

    const forwardHeaders = {
      "content-type": contentType,
      "content-length": String(decoded.length),
    };
    const upstreamReq = http.request(
      {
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
        upstreamRes.pipe(res);
      },
    );
    upstreamReq.on("error", (err) => {
      if (!res.headersSent) {
        res.writeHead(502, { "content-type": "application/json" });
        res.end(JSON.stringify({ error: `upstream jaeger error: ${err.message}` }));
      }
    });
    upstreamReq.on("timeout", () => {
      upstreamReq.destroy(new Error("upstream timeout"));
    });
    upstreamReq.end(decoded);
  });

  // --- OTLP/gRPC (HTTP/2) server ---

  let upstreamH2 = null;
  function getUpstreamH2() {
    if (upstreamH2 && !upstreamH2.closed && !upstreamH2.destroyed) return upstreamH2;
    upstreamH2 = http2.connect(`http://${upstreamHost}:${upstreamGrpcPort}`);
    upstreamH2.on("error", () => {
      upstreamH2 = null;
    });
    upstreamH2.on("close", () => {
      upstreamH2 = null;
    });
    return upstreamH2;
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
    const path = String(headers[":path"] ?? "");
    if (path !== GRPC_EXPORT_PATH) {
      respondGrpcError(stream, 12, `unimplemented path: ${path}`);
      return;
    }

    const contentType = String(headers["content-type"] ?? "").toLowerCase();
    if (!contentType.startsWith("application/grpc")) {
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
      if (frameLen > maxRequestBytes) {
        throw new GateError("too_large", `gRPC frame exceeds ${maxRequestBytes} byte limit`);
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
    upStream.setTimeout(10_000, () => {
      upStream.close(http2.constants.NGHTTP2_CANCEL);
      respondGrpcError(stream, 4, "upstream jaeger timeout");
    });

    let trailers = { "grpc-status": "0" };
    let responded = false;
    upStream.on("response", (upHeaders) => {
      if (stream.closed || stream.destroyed) return;
      responded = true;
      if (upHeaders["grpc-status"] !== undefined) {
        trailers = {
          "grpc-status": String(upHeaders["grpc-status"]),
          ...(upHeaders["grpc-message"] ? { "grpc-message": String(upHeaders["grpc-message"]) } : {}),
        };
      }
      stream.respond(
        {
          ":status": 200,
          "content-type": "application/grpc",
        },
        { waitForTrailers: true },
      );
    });
    upStream.on("data", (chunk) => {
      if (!stream.closed && !stream.destroyed) stream.write(chunk);
    });
    upStream.on("trailers", (upTrailers) => {
      trailers = {
        "grpc-status": String(upTrailers["grpc-status"] ?? "0"),
        ...(upTrailers["grpc-message"] ? { "grpc-message": String(upTrailers["grpc-message"]) } : {}),
      };
    });
    upStream.on("end", () => {
      if (stream.closed || stream.destroyed) return;
      if (!responded) {
        respondGrpcError(stream, 13, "upstream closed without response");
        return;
      }
      stream.on("wantTrailers", () => {
        if (!stream.closed && !stream.destroyed) stream.sendTrailers(trailers);
      });
      stream.end();
    });
    upStream.on("error", (err) => {
      if (!responded) respondGrpcError(stream, 14, `upstream jaeger error: ${err.message}`);
    });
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
    res.writeHead(state.ready ? 200 : 503, { "content-type": "application/json" });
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
  ]);

  return {
    httpPort: boundHttpPort,
    grpcPort: boundGrpcPort,
    healthPort: boundHealthPort,
    snapshot,
    async close() {
      if (upstreamH2 && !upstreamH2.closed) upstreamH2.close();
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
  const gate = await startTraceGate();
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
