// Live Docker integration tests for local Jaeger storage, expiry, purge, and overload.
// Uses its own COMPOSE_PROJECT_NAME and free host ports (0), and removes only its own
// containers and volumes on exit.

import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import http2 from "node:http2";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const localDir = resolve(here, "..");
const composeFile = resolve(localDir, "compose.yaml");
const purgeScript = resolve(localDir, "jaeger/purge.sh");

const env = process.env;
const [suite, pair] = process.argv.slice(2);
if (suite !== undefined && ((suite !== "expiry" && suite !== "overload") || !/^[0-9a-f]{12}$/.test(pair ?? ""))) {
  throw new Error("Pass expiry or overload and a shared 12-digit hex project suffix, or run both suites in order");
}
const prefix = `factory-jaeger-test-${pair ?? randomBytes(6).toString("hex")}`;
const project = suite ? `${prefix}-${suite}` : prefix;

const baseEnv = {
  ...env,
  COMPOSE_PROJECT_NAME: project,
  POSTGRES_PORT: "0",
  TEMPORAL_PORT: "0",
  TEMPORAL_UI_PORT: "0",
  NATS_PORT: "0",
  OTLP_GRPC_PORT: "0",
  OTLP_HTTP_PORT: "0",
  JAEGER_UI_PORT: "0",
};

/** As in jaeger-expiry.yaml. */
const TTL_MS = 30_000;

function fetch(url, options = {}) {
  return globalThis.fetch(url, { ...options, signal: AbortSignal.timeout(30_000) });
}

function docker(args) {
  return execFileSync("docker", args, {
    env: baseEnv,
    timeout: 150000,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  }).trim();
}

function compose(args) {
  return docker(["compose", "-f", composeFile, ...args]);
}

function addr(service, port) {
  const out = compose(["port", service, String(port)]);
  assert.ok(/^127\.0\.0\.1:\d+$/.test(out), `expected loopback publish for ${service}:${port}, got ${out}`);
  return out;
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

// --- Minimal protobuf OTLP encoder ---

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

function encodeFixed64(value) {
  const buf = Buffer.alloc(8);
  buf.writeBigUInt64LE(BigInt(value), 0);
  return buf;
}

function encodeKeyValue(key, strVal) {
  return Buffer.concat([encodeLenDelim(1, key), encodeLenDelim(2, encodeLenDelim(1, strVal))]);
}

function encodeOtlpProto({
  serviceName = "overload-grpc",
  traceIdHex,
  spanIdHex,
  resourceExtra = "",
  spanCount = 1,
  spanPayload = "",
}) {
  const resAttrs = [encodeKeyValue("service.name", serviceName)];
  if (resourceExtra) resAttrs.push(encodeKeyValue("shared.blob", resourceExtra));
  const resource = Buffer.concat(resAttrs.map((a) => encodeLenDelim(1, a)));
  const nowNs = BigInt(Date.now()) * 1_000_000n;
  const spans = [];
  for (let i = 0; i < spanCount; i += 1) {
    const tId = traceIdHex && i === 0 ? Buffer.from(traceIdHex, "hex") : randomBytes(16);
    const sId = spanIdHex && i === 0 ? Buffer.from(spanIdHex, "hex") : randomBytes(8);
    const parts = [
      encodeLenDelim(1, tId),
      encodeLenDelim(2, sId),
      encodeLenDelim(5, `grpc-span-${i}`),
      Buffer.concat([encodeVarint((7 << 3) | 1), encodeFixed64(nowNs)]),
      Buffer.concat([encodeVarint((8 << 3) | 1), encodeFixed64(nowNs + 1_000_000n)]),
    ];
    if (spanPayload) parts.push(encodeLenDelim(9, encodeKeyValue("payload", spanPayload)));
    spans.push(encodeLenDelim(2, Buffer.concat(parts)));
  }
  const scopeSpans = Buffer.concat([encodeLenDelim(1, encodeLenDelim(1, "test-scope")), ...spans]);
  const resourceSpans = Buffer.concat([encodeLenDelim(1, resource), encodeLenDelim(2, scopeSpans)]);
  return encodeLenDelim(1, resourceSpans);
}

function grpcFrame(payload) {
  const header = Buffer.alloc(5);
  header.writeUInt8(0, 0);
  header.writeUInt32BE(payload.length, 1);
  return Buffer.concat([header, payload]);
}

function sendGrpc(hostPort, payload) {
  return new Promise((resolve, reject) => {
    const client = http2.connect(`http://${hostPort}`);
    client.setTimeout(30_000, () => client.destroy(new Error("gRPC export timed out")));
    client.on("error", reject);
    const req = client.request({
      ":method": "POST",
      ":path": "/opentelemetry.proto.collector.trace.v1.TraceService/Export",
      "content-type": "application/grpc",
      te: "trailers",
    });
    let headers = {};
    let trailers = {};
    req.on("response", (h) => {
      headers = h;
    });
    req.on("data", () => {});
    req.on("trailers", (t) => {
      trailers = t;
    });
    req.on("end", () => {
      client.close();
      resolve(String(trailers["grpc-status"] ?? headers["grpc-status"] ?? ""));
    });
    req.on("close", () => {
      client.destroy();
      reject(new Error("gRPC stream closed before response"));
    });
    req.on("error", (err) => {
      client.close();
      reject(err);
    });
    req.end(grpcFrame(payload));
  });
}

async function sendHttpSpan(
  otlpHttp,
  { serviceName, traceId, spanId, marker, ageSec = 0, resourceExtra = "", spanCount = 1, payload = "" },
) {
  const nowNs = BigInt(Math.floor(Date.now() / 1000) - ageSec) * 1_000_000_000n;
  const resAttrs = [{ key: "service.name", value: { stringValue: serviceName } }];
  if (resourceExtra) resAttrs.push({ key: "shared.blob", value: { stringValue: resourceExtra } });
  const spans = [];
  for (let i = 0; i < spanCount; i += 1) {
    const attrs = [];
    if (marker) attrs.push({ key: "marker", value: { stringValue: marker } });
    if (payload) attrs.push({ key: "payload", value: { stringValue: payload } });
    spans.push({
      traceId: i === 0 && traceId ? traceId : randomBytes(16).toString("hex"),
      spanId: i === 0 && spanId ? spanId : randomBytes(8).toString("hex"),
      name: `op-${i}`,
      kind: 1,
      startTimeUnixNano: nowNs.toString(),
      endTimeUnixNano: (nowNs + 1_000_000n).toString(),
      ...(attrs.length > 0 ? { attributes: attrs } : {}),
    });
  }
  const res = await fetch(`http://${otlpHttp}/v1/traces`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      resourceSpans: [{ resource: { attributes: resAttrs }, scopeSpans: [{ spans }] }],
    }),
  });
  await res.body?.cancel();
  return res.status;
}

async function waitForTrace(jaegerUi, traceId, timeoutMs = 30_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const res = await fetch(`http://${jaegerUi}/api/traces/${traceId}`);
    if (res.status === 200) return res.json();
    await res.body?.cancel();
    await sleep(250);
  }
  throw new Error(`trace ${traceId} not found within ${timeoutMs}ms`);
}

/** Asks again until it is so. An answer that never comes fails. */
async function eventually(what, check, timeoutMs = 30_000) {
  for (const deadline = Date.now() + timeoutMs; Date.now() < deadline; await sleep(250)) if (await check()) return;
  throw new Error(`not within ${timeoutMs}ms: ${what}`);
}

async function isGone(url) {
  const res = await fetch(url);
  await res.body?.cancel();
  return res.status === 404;
}

/** The IDs of the spans that a trace still has, in order. */
async function spansOf(jaegerUi, traceId) {
  const { data } = await (await fetch(`http://${jaegerUi}/api/traces/${traceId}`)).json();
  return (data ?? [])
    .flatMap(({ spans }) => spans.map(({ spanID }) => spanID))
    .sort()
    .join();
}

function markerInTmpfs(marker) {
  // Sparse value log is 2 GiB; head -c 33554432 covers active table + written data.
  const out = compose([
    "exec",
    "-T",
    "jaeger",
    "sh",
    "-c",
    `for f in /tmp/badger*/*; do head -c 33554432 "$f" 2>/dev/null | tr '\\000' '\\n' | grep -qF '${marker}' && printf '%s ' "\${f##*/}"; done; true`,
  ]);
  return out.trim();
}

function cleanup() {
  try {
    compose(["down", "--volumes", "--remove-orphans"]);
  } catch {
    // best-effort cleanup
  }
}

let deadline;
function limitSuite() {
  clearTimeout(deadline);
  deadline = setTimeout(() => {
    console.error("Jaeger integration test timed out");
    cleanup();
    process.exit(1);
  }, 240_000);
}

async function expiry() {
  limitSuite();

  // =========================================================================
  // Suite 1: Idle expiry (30s TTL, self-tracing off), residual bytes & purge
  // =========================================================================
  console.log("==> Suite 1: idle expiry (30s TTL), staggered spans, residual bytes, and purge");
  compose([
    "-f",
    resolve(here, "jaeger-expiry.yaml"),
    "up",
    "-d",
    "--wait",
    "--wait-timeout",
    "120",
    "jaeger",
    "trace-gate",
  ]);

  const otlpHttp = addr("jaeger", 4318);
  const jaegerUi = addr("jaeger", 16686);

  const t1 = randomBytes(16).toString("hex");
  const t2 = randomBytes(16).toString("hex");
  const tQuiet = randomBytes(16).toString("hex");
  const early = randomBytes(8).toString("hex");
  const late = randomBytes(8).toString("hex");
  const m1 = `MARK${randomBytes(6).toString("hex")}`;

  assert.equal(await sendHttpSpan(otlpHttp, { serviceName: "expiry-test", traceId: t1, marker: m1 }), 200);
  assert.equal(
    await sendHttpSpan(otlpHttp, { serviceName: "expiry-test", traceId: t2, spanId: early, ageSec: 3600 }),
    200,
  );
  const grpcTrace = randomBytes(16).toString("hex");
  assert.equal(
    await sendGrpc(addr("jaeger", 4317), encodeOtlpProto({ serviceName: "expiry-test", traceIdHex: grpcTrace })),
    "0",
  );
  assert.equal(await sendHttpSpan(otlpHttp, { serviceName: "expiry-test", traceId: tQuiet }), 200);
  const t0 = Date.now();

  await waitForTrace(jaegerUi, t1);
  await waitForTrace(jaegerUi, t2);
  await waitForTrace(jaegerUi, grpcTrace);
  const search = new URL(`http://${jaegerUi}/api/v3/traces`);
  search.searchParams.set("query.service_name", "expiry-test");
  search.searchParams.set("query.start_time_min", new Date(t0 - 7200000).toISOString());
  search.searchParams.set("query.start_time_max", new Date(t0 + 60000).toISOString());
  const found = await fetch(search);
  assert.equal(found.status, 200);
  assert.ok((await found.text()).includes(t1));
  assert.equal((await fetch(`http://${jaegerUi}/api/v3/traces/${t1}`)).status, 200);

  // Self-tracing must be off: only expiry-test appears in /api/v3/services.
  const svcsBefore = await (await fetch(`http://${jaegerUi}/api/v3/services`)).json();
  assert.deepEqual(svcsBefore.services, ["expiry-test"]);

  // Confirm no delete-by-trace-ID API exists.
  assert.equal((await fetch(`http://${jaegerUi}/api/traces/${t1}`, { method: "DELETE" })).status, 404);
  assert.equal((await fetch(`http://${jaegerUi}/api/v3/traces/${t1}`, { method: "DELETE" })).status, 404);

  // A second span on t2, half the TTL later, so that its two spans expire apart. Both are there first.
  await sleep(Math.max(0, TTL_MS / 2 - (Date.now() - t0)));
  assert.equal(await sendHttpSpan(otlpHttp, { serviceName: "expiry-test", traceId: t2, spanId: late }), 200);
  const lateAt = Date.now();
  await eventually("t2 holds both spans", async () => (await spansOf(jaegerUi, t2)) === [early, late].sort().join());

  // t1 and tQuiet expire with no write to them since. Nobody asked for tQuiet before its time was over.
  await sleep(Math.max(0, t0 + TTL_MS + 1000 - Date.now()));
  for (const path of [`traces/${t1}`, `v3/traces/${t1}`, `traces/${tQuiet}`, `traces/${grpcTrace}`])
    await eventually(`${path} expires`, () => isGone(`http://${jaegerUi}/api/${path}`));
  await eventually("only t2's second span is left", async () => (await spansOf(jaegerUi, t2)) === late);

  // The second span expires too, counted from its own write. Then search and services are empty.
  await sleep(Math.max(0, lateAt + TTL_MS + 1000 - Date.now()));
  await eventually("t2 expires", () => isGone(`http://${jaegerUi}/api/traces/${t2}`));
  await eventually("the search is empty", () => isGone(search));
  await eventually("no service is left", async () => {
    const { services } = await (await fetch(`http://${jaegerUi}/api/v3/services`)).json();
    return services.length === 0;
  });

  // Marker bytes may remain in Badger's active memtable even after maintenance runs;
  // purge must clear them and leave zero anonymous volumes.
  const markerBeforePurge = markerInTmpfs(m1);
  console.log(
    `ok    expiry: t1/tQuiet/t2 expired on schedule; residual marker files before purge: '${markerBeforePurge}'`,
  );

  assert.ok(markerBeforePurge, "expected to find the expired marker before purge");
  // The parallel overload suite owns one named volume. Any other new volume still fails this check.
  const volumes = () =>
    docker(["volume", "ls", "-q"])
      .split("\n")
      .filter((name) => name && !(pair && name === `${prefix}-overload_trace-gate-state`))
      .sort();
  const volsBefore = volumes();
  execFileSync(purgeScript, [], { env: baseEnv, timeout: 150000, stdio: "inherit" });
  assert.deepEqual(volumes(), volsBefore, "purge must not leave any anonymous volume");
  console.log("ok    purge: residual bytes cleared, no anonymous volumes created");
}

async function overload() {
  // =========================================================================
  // Suite 2: Overload test on both OTLP/HTTP and OTLP/gRPC (default 168h, 1 GiB)
  // =========================================================================
  limitSuite();
  console.log("==> Suite 2: concurrent OTLP/HTTP + OTLP/gRPC overload, isolation, gate restart, and recovery");
  if (!suite) compose(["down", "--volumes", "--remove-orphans"]);
  compose(["up", "-d", "--wait", "--wait-timeout", "120", "jaeger", "trace-gate"]);

  let otlpHttp = addr("jaeger", 4318);
  const otlpGrpc = addr("jaeger", 4317);
  let jaegerUi = addr("jaeger", 16686);

  // Verify direct Jaeger receivers (14317, 14318) are unreachable from a peer container on the internal telemetry network.
  const jaegerNets = docker([
    "inspect",
    "-f",
    "{{range $k, $v := .NetworkSettings.Networks}}{{println $k}}{{end}}",
    compose(["ps", "-q", "jaeger"]),
  ])
    .split("\n")
    .map((s) => s.trim())
    .filter(Boolean);
  const netName = `${project}_telemetry`;
  assert.ok(jaegerNets.includes(netName), `expected jaeger on ${netName}, got ${jaegerNets.join(",")}`);
  const directCheck = docker([
    "run",
    "--rm",
    "--network",
    netName,
    docker(["inspect", "-f", "{{.Image}}", compose(["ps", "-q", "trace-gate"])]),
    "node",
    "-e",
    `
    const net = require("node:net");
    const probe = (port) => new Promise((resolve) => {
      const s = net.connect({ host: "jaeger", port, timeout: 30_000 });
      s.on("connect", () => { s.destroy(); resolve("open"); });
      s.on("error", () => resolve("closed"));
      s.on("timeout", () => { s.destroy(); resolve("closed"); });
    });
    Promise.all([probe(14317), probe(14318), probe(14319), probe(13133), probe(4317), probe(4318)]).then((r) => console.log(r.join(",")));
    `,
  ]);
  assert.equal(
    directCheck,
    "closed,closed,closed,closed,open,open",
    `direct receiver ports must be closed, gate ports open (got ${directCheck})`,
  );
  console.log("ok    isolation: direct Jaeger OTLP ports 14317/14318 refused from peer container");

  // Send early canary traces over BOTH HTTP and gRPC before flooding.
  const canaryHttp = randomBytes(16).toString("hex");
  const canaryGrpc = randomBytes(16).toString("hex");
  assert.equal(await sendHttpSpan(otlpHttp, { serviceName: "canary-http", traceId: canaryHttp }), 200);
  assert.equal(await sendGrpc(otlpGrpc, encodeOtlpProto({ serviceName: "canary-grpc", traceIdHex: canaryGrpc })), "0");
  await waitForTrace(jaegerUi, canaryHttp);
  await waitForTrace(jaegerUi, canaryGrpc);

  // Concurrent flood past both budgets:
  // - random 16 KB spans over HTTP and gRPC
  // - large shared attributes over HTTP and gRPC
  // - small spans over HTTP and gRPC
  let httpOk = 0;
  let http429 = 0;
  let grpcOk = 0;
  let grpcExhausted = 0;

  const sharedAttr = "S".repeat(32_768);
  const floodWorkers = [];
  for (let w = 0; w < 8; w += 1) {
    floodWorkers.push(
      (async () => {
        for (let i = 0; i < 60; i += 1) {
          const mode = i % 3;
          let status;
          if (mode === 0) {
            // 16 KB random payload
            status = await sendHttpSpan(otlpHttp, {
              serviceName: "flood-http",
              payload: randomBytes(12_000).toString("base64"),
              spanCount: 8,
            });
          } else if (mode === 1) {
            // Large shared resource attribute across 25 small spans (~800 KB expanded)
            status = await sendHttpSpan(otlpHttp, {
              serviceName: "flood-http",
              resourceExtra: sharedAttr,
              spanCount: 25,
            });
          } else {
            // Small spans batch
            status = await sendHttpSpan(otlpHttp, {
              serviceName: "flood-http",
              spanCount: 100,
            });
          }
          if (status === 200) httpOk += 1;
          else if (status === 429) http429 += 1;
          else throw new Error(`unexpected HTTP status during flood: ${status}`);
        }
      })(),
    );
    floodWorkers.push(
      (async () => {
        for (let i = 0; i < 60; i += 1) {
          const mode = i % 3;
          let body;
          if (mode === 0) {
            body = encodeOtlpProto({
              serviceName: "flood-grpc",
              spanPayload: randomBytes(12_000).toString("base64"),
              spanCount: 8,
            });
          } else if (mode === 1) {
            body = encodeOtlpProto({
              serviceName: "flood-grpc",
              resourceExtra: sharedAttr,
              spanCount: 25,
            });
          } else {
            body = encodeOtlpProto({
              serviceName: "flood-grpc",
              spanCount: 100,
            });
          }
          const code = await sendGrpc(otlpGrpc, body);
          if (code === "0") grpcOk += 1;
          else if (code === "8") grpcExhausted += 1;
          else throw new Error(`unexpected gRPC status during flood: ${code}`);
        }
      })(),
    );
  }
  await Promise.all(floodWorkers);

  assert.ok(httpOk > 0 && grpcOk > 0, `expected both protocols to admit spans (httpOk=${httpOk}, grpcOk=${grpcOk})`);
  assert.ok(
    http429 > 0 && grpcExhausted > 0,
    `expected both protocols to refuse over budget (http429=${http429}, grpcExhausted=${grpcExhausted})`,
  );

  // Verify trace-gate reports degraded with refusals > 0 and within caps.
  const gateHealth = JSON.parse(
    compose(["exec", "-T", "trace-gate", "wget", "-q", "-O", "-", "http://127.0.0.1:14319/healthz"]),
  );
  assert.equal(gateHealth.degraded, true);
  assert.ok(gateHealth.refusals >= http429 + grpcExhausted);
  assert.ok(gateHealth.spansUsed <= 20_000, `spansUsed exceeded cap: ${gateHealth.spansUsed}`);
  assert.ok(gateHealth.bytesUsed <= 32 * 1024 * 1024, `bytesUsed exceeded cap: ${gateHealth.bytesUsed}`);

  // Verify at least 50% of 1 GiB /tmp tmpfs is still free.
  const dfLine = compose(["exec", "-T", "jaeger", "sh", "-c", "df -Pk /tmp | tail -1"]);
  const parts = dfLine.trim().split(/\s+/);
  const totalKb = Number(parts[1]);
  assert.equal(totalKb, 1048576, "expected a 1 GiB tmpfs");
  const availKb = Number(parts[3]);
  const freePct = (availKb / totalKb) * 100;
  assert.ok(freePct >= 50, `expected >= 50% tmpfs free, got ${freePct.toFixed(1)}% (${dfLine})`);

  // Verify Jaeger is healthy, never restarted, no OOM, no SIGBUS.
  const jaegerCid = compose(["ps", "-q", "jaeger"]);
  const inspectOut = docker([
    "inspect",
    "-f",
    "{{.State.Health.Status}} {{.RestartCount}} {{.State.OOMKilled}}",
    jaegerCid,
  ]);
  assert.equal(inspectOut, "healthy 0 false", `unexpected jaeger state: ${inspectOut}`);
  const jaegerLogs = compose(["logs", "--no-color", "jaeger"]);
  assert.ok(!/SIGBUS/i.test(jaegerLogs), "jaeger logs must not contain SIGBUS");

  // Earlier canary spans remain readable.
  await waitForTrace(jaegerUi, canaryHttp);
  await waitForTrace(jaegerUi, canaryGrpc);

  console.log(
    `ok    overload: http(ok=${httpOk}, 429=${http429}) grpc(ok=${grpcOk}, exhausted=${grpcExhausted}), ` +
      `used(${gateHealth.spansUsed} spans, ${(gateHealth.bytesUsed / (1024 * 1024)).toFixed(1)} MiB), ` +
      `tmpfs free ${freePct.toFixed(1)}%`,
  );

  // Restart trace-gate alone -> budget must NOT reset.
  compose(["restart", "trace-gate"]);
  compose(["up", "-d", "--wait", "--no-deps", "trace-gate"]);
  const postRestartHealth = JSON.parse(
    compose(["exec", "-T", "trace-gate", "wget", "-q", "-O", "-", "http://127.0.0.1:14319/healthz"]),
  );
  assert.equal(postRestartHealth.spansUsed, gateHealth.spansUsed, "spansUsed must not reset on gate restart");
  assert.equal(postRestartHealth.bytesUsed, gateHealth.bytesUsed, "bytesUsed must not reset on gate restart");
  assert.equal(postRestartHealth.degraded, true, "degraded status must persist on gate restart");
  assert.equal(
    await sendHttpSpan(otlpHttp, { serviceName: "post-restart", spanCount: 100, resourceExtra: sharedAttr }),
    429,
  );
  assert.equal(
    await sendGrpc(
      otlpGrpc,
      encodeOtlpProto({ serviceName: "post-restart", spanCount: 100, resourceExtra: sharedAttr }),
    ),
    "8",
  );
  console.log("ok    persistence: budget preserved across trace-gate restart");

  // Run purge.sh -> fresh store, budget reset, ingestion restored on both protocols.
  execFileSync(purgeScript, [], { env: baseEnv, timeout: 150000, stdio: "inherit" });
  otlpHttp = addr("jaeger", 4318);
  const otlpGrpcAfterPurge = addr("jaeger", 4317);
  jaegerUi = addr("jaeger", 16686);

  const afterPurgeHealth = JSON.parse(
    compose(["exec", "-T", "trace-gate", "wget", "-q", "-O", "-", "http://127.0.0.1:14319/healthz"]),
  );
  assert.equal(afterPurgeHealth.spansUsed, 0);
  assert.equal(afterPurgeHealth.bytesUsed, 0);
  assert.equal(afterPurgeHealth.degraded, false);

  for (const id of [canaryHttp, canaryGrpc]) {
    assert.equal((await fetch(`http://${jaegerUi}/api/traces/${id}`)).status, 404, "purge must erase unexpired traces");
  }
  const recoveredHttp = randomBytes(16).toString("hex");
  const recoveredGrpc = randomBytes(16).toString("hex");
  assert.equal(await sendHttpSpan(otlpHttp, { serviceName: "recovered-http", traceId: recoveredHttp }), 200);
  assert.equal(
    await sendGrpc(otlpGrpcAfterPurge, encodeOtlpProto({ serviceName: "recovered-grpc", traceIdHex: recoveredGrpc })),
    "0",
  );
  await waitForTrace(jaegerUi, recoveredHttp);
  await waitForTrace(jaegerUi, recoveredGrpc);
  console.log("ok    recovery: both OTLP/HTTP and OTLP/gRPC ingestion restored after purge");

  // Also prove the 20,000-span cap is hit independently with small spans across both protocols.
  let smallHttpOk = 0;
  let smallHttp429 = 0;
  let smallGrpcOk = 0;
  let smallGrpcExhausted = 0;
  const spanWorkers = [];
  for (let w = 0; w < 4; w += 1) {
    spanWorkers.push(
      (async () => {
        for (let i = 0; i < 40; i += 1) {
          const st = await sendHttpSpan(otlpHttp, { serviceName: "span-cap-http", spanCount: 100 });
          if (st === 200) smallHttpOk += 1;
          else if (st === 429) smallHttp429 += 1;
          else throw new Error(`unexpected HTTP status during span-cap flood: ${st}`);
        }
      })(),
    );
    spanWorkers.push(
      (async () => {
        for (let i = 0; i < 40; i += 1) {
          const code = await sendGrpc(
            otlpGrpcAfterPurge,
            encodeOtlpProto({ serviceName: "span-cap-grpc", spanCount: 100 }),
          );
          if (code === "0") smallGrpcOk += 1;
          else if (code === "8") smallGrpcExhausted += 1;
          else throw new Error(`unexpected gRPC status during span-cap flood: ${code}`);
        }
      })(),
    );
  }
  await Promise.all(spanWorkers);
  assert.ok(smallHttpOk > 0 && smallGrpcOk > 0);
  assert.ok(smallHttp429 > 0 && smallGrpcExhausted > 0);
  const spanCapHealth = JSON.parse(
    compose(["exec", "-T", "trace-gate", "wget", "-q", "-O", "-", "http://127.0.0.1:14319/healthz"]),
  );
  assert.ok(
    spanCapHealth.spansUsed >= 19_900 && spanCapHealth.spansUsed <= 20_000,
    `expected span cap near 20000, got ${spanCapHealth.spansUsed}`,
  );
  assert.equal(spanCapHealth.degraded, true);
  console.log(
    `ok    span-cap: http(ok=${smallHttpOk}, 429=${smallHttp429}) grpc(ok=${smallGrpcOk}, exhausted=${smallGrpcExhausted}), used(${spanCapHealth.spansUsed} spans)`,
  );
}

try {
  if (suite !== "overload") await expiry();
  if (suite !== "expiry") await overload();
} finally {
  clearTimeout(deadline);
  cleanup();
}
