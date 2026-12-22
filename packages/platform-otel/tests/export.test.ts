import assert from "node:assert/strict";
import { join } from "node:path";
import { afterEach, mock, test } from "node:test";
import { err, ok } from "@acharapakha/factory-kernel";
import { GITLEAKS, openScanner, type Scanner } from "@acharapakha/factory-platform-scan";
import { log, metric, registerExactRedactionToken, withGenAiSpan, withSpan } from "../src/index.ts";
import { collect } from "./support/collector.ts";
import { PROJECT, start } from "./support/telemetry.ts";

afterEach(() => mock.restoreAll());
const project = { projectId: PROJECT };
const turn = (requestModel: string) =>
  withGenAiSpan(
    "session.turn",
    { ...project, operationName: "chat", providerName: "openai", requestModel },
    async () => {},
  );

// Exact matching must happen before the async scanner, even if a token is released before flush.
test("redacts a locally held token and its encoding synchronously", async () => {
  const c = collect();
  const scanned: string[] = [];
  const h = start({
    scanner: {
      scan: async (bytes) => {
        scanned.push(Buffer.from(bytes).toString());
        return ok([]);
      },
    },
  });
  const token = "held-value-1234";
  const hex = Buffer.from(token).toString("hex");
  const remove = registerExactRedactionToken("local", Buffer.from(token));
  await turn(hex);
  log("info", "service.started", { ...project, operationKey: token });
  metric("gen_ai.client.token.usage", 1, { ...project, providerName: "local", requestModel: hex, tokenType: "input" });
  remove();
  await h.forceFlush();
  for (const secret of [token, hex]) assert.ok(!JSON.stringify([scanned, c.spans, c.logs, c.metrics]).includes(secret));
  assert.equal(c.spans[0]?.attributes["gen_ai.request.model"], "[REDACTED:TELEMETRY]");
  assert.equal(c.logs[0]?.attributes["factory.operation_key"], "[REDACTED:TELEMETRY]");
  await turn(hex);
  await h.shutdown();
  assert.equal(c.spans[1]?.attributes["gen_ai.request.model"], hex);
});

// A format-valid model identifier can still be a credential. Exercise the pinned rules.
test("a real scan prevents a credential and allows subsequent clean telemetry", async () => {
  const opened = await openScanner({
    binaryPath: join(
      process.env.PLATFORM_SCAN_CACHE ?? join(import.meta.dirname, "../../platform-scan/.cache"),
      `gitleaks-${GITLEAKS.version}`,
      "gitleaks",
    ),
  });
  assert.ok(opened.ok);
  const c = collect();
  const h = start({ scanner: opened.value });
  await turn(["ya29", `FAKE${"AbCd1234".repeat(4)}`].join("."));
  await h.forceFlush();
  await turn("model-2");
  await h.shutdown();
  assert.deepEqual(
    c.spans.map((s) => s.attributes["gen_ai.request.model"]),
    ["model-2"],
  );
  assert.ok(c.points().some((p) => p.attributes.reason === "scan_finding"));
});

// An engine error and a stuck engine take separate paths. Neither may leak to stdout.
const failures: Record<string, Scanner> = {
  error: { scan: async () => err({ kind: "report-malformed" }) },
  timeout: { scan: () => new Promise(() => {}) },
};
for (const [failure, scanner] of Object.entries(failures)) {
  test(`scan ${failure} drops unscanned traces, logs and metrics`, async () => {
    const c = collect();
    const lines: string[] = [];
    mock.method(console, "log", (line: string) => lines.push(line));
    let calls = 0;
    const h = start({
      scanner: {
        scan: (bytes) => {
          calls++;
          return scanner.scan(bytes);
        },
      },
      logs: { mode: "stdout" },
      scanTimeoutMs: 10,
    });
    log("info", "service.started", project);
    await turn("model");
    metric("factory.journal.depth", 1, project);
    await h.shutdown();
    assert.equal(c.spans.length + lines.length + c.metrics.length, 0);
    assert.ok(calls > 0 && calls <= (failure === "timeout" ? 2 : 3));
  });
}

// A burst must stay bounded in both record count and encoded bytes.
test("queue overflow is counted and batches fit the scan limit", async () => {
  const c = collect();
  const sizes: number[] = [];
  const h = start({
    scanner: {
      scan: async (bytes) => {
        sizes.push(bytes.byteLength);
        return ok([]);
      },
    },
  });
  for (let i = 0; i < 1025; i++)
    log("info", "service.started", { ...project, operationKey: "a".repeat(128), stepId: "b".repeat(128) });
  await h.shutdown();
  assert.equal(c.logs.length, 1024);
  assert.ok(sizes.length > 1 && Math.max(...sizes) <= 256 * 1024);
  assert.ok(
    c.points().some((p) => p.attributes.signal === "log" && p.attributes.reason === "scan_error_drop" && p.value === 1),
  );
});

// Success breaks a failure streak. Failed probes back off without blocking the other signals.
test("trace failures recover independently, one probe at a time", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const c = collect();
  const h = start({ failureThreshold: 2, probeBaseMs: 10, probeMaxMs: 20 });
  t.after(() => h.shutdown());
  let fail = true;
  c.trace.mock.mockImplementation((_, done) => done({ code: fail ? 1 : 0 }));
  async function emit() {
    assert.equal(await withSpan("session.turn", project, async () => 42), 42);
    await h.forceFlush();
  }
  await emit();
  fail = false;
  await emit();
  fail = true;
  await emit();
  await emit();
  log("info", "service.started", project);
  await emit();
  assert.equal(c.trace.mock.callCount(), 4);
  assert.equal(c.logs.length, 1);
  assert.ok(c.points().some((p) => p.attributes.reason === "collector_degraded" && p.attributes.signal === "span"));
  t.mock.timers.tick(10);
  await h.forceFlush();
  assert.equal(c.trace.mock.callCount(), 5);
  t.mock.timers.tick(19);
  await emit();
  assert.equal(c.trace.mock.callCount(), 5);
  fail = false;
  t.mock.timers.tick(1);
  await h.forceFlush();
  await emit();
  assert.equal(c.trace.mock.callCount(), 7);
  await h.shutdown();
  t.mock.timers.tick(100);
  assert.equal(c.trace.mock.callCount(), 7);
});

// A rejected series must not suppress another series from the same interval.
test("a metric finding drops only the offending point", async () => {
  const c = collect();
  const h = start({
    scanner: {
      scan: async (bytes) => {
        const i = Buffer.from(bytes)
          .toString()
          .split("\n")
          .findIndex((line) => line.includes("flagged"));
        return ok(
          i === -1
            ? []
            : [{ kind: "rule", rule: "fixture", startLine: i + 1, endLine: i + 1, startColumn: 1, endColumn: 1 }],
        );
      },
    },
  });
  metric("gen_ai.client.token.usage", 1, {
    ...project,
    requestModel: "flagged",
    tokenType: "input",
    providerName: "local",
  });
  metric("gen_ai.client.token.usage", 2, {
    ...project,
    requestModel: "model-2",
    tokenType: "input",
    providerName: "local",
  });
  await h.shutdown();
  assert.deepEqual(
    c.points().map((p) => p.attributes["gen_ai.request.model"]),
    ["model-2"],
  );
});

// A collector must see one instrument with its accepted points, even when they have different labels.
test("groups accepted series under one instrument after scanning", async () => {
  const c = collect();
  const h = start();
  for (const kind of ["wake", "dispatch"] as const) metric("factory.outbox.dead", 1, { ...project, kind });
  await h.shutdown();
  const instruments = c.metrics.flatMap((r) => r.scopeMetrics.flatMap((s) => s.metrics));
  assert.equal(instruments.length, 1);
  assert.equal(instruments[0]?.dataPoints.length, 2);
});

// A metric created during an outage cannot be held and replayed on the next collection.
test("degraded metric export drops new measurements before aggregation", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const c = collect();
  const h = start({ failureThreshold: 1, probeBaseMs: 10 });
  t.after(() => h.shutdown());
  c.meter.mock.mockImplementationOnce((_, done) => done({ code: 1 }));
  metric("factory.journal.depth", 1, project);
  await h.forceFlush();
  metric("factory.journal.depth", 2, project);
  t.mock.timers.tick(10);
  await h.forceFlush();
  await h.shutdown();
  assert.ok(!c.points().some((p) => p.name === "factory.journal.depth"));
  assert.ok(
    c
      .points()
      .some((p) => p.attributes.reason === "collector_degraded" && p.attributes["factory.project_id"] === PROJECT),
  );
});

// Scanning a metric only at collection would miss a value after its local handle is released.
test("a token in a metric resource is rejected while registered", async () => {
  const c = collect();
  const h = start();
  const remove = registerExactRedactionToken("build", Buffer.from("build-1.2.3"));
  metric("factory.journal.depth", 1, project);
  remove();
  await h.shutdown();
  assert.equal(c.metrics.length, 0);
});
