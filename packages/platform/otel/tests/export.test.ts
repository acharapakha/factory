import { afterEach, beforeEach, describe, expect, it, jest, mock, spyOn } from "bun:test";
import { setImmediate as nextTurn } from "node:timers/promises";
import { err, ok } from "@acharapakha/factory-contracts/kernel";
import { log, metric, registerExactRedactionToken, withGenAiSpan, withSpan } from "@acharapakha/factory-platform/otel";
import type { Scanner } from "@acharapakha/factory-platform/scan";
import { collect } from "./support/collector.ts";
import { PROJECT, start } from "./support/telemetry.ts";

const project = { projectId: PROJECT };
const turn = (requestModel: string) =>
  withGenAiSpan(
    "session.turn",
    { ...project, operationName: "chat", providerName: "openai", requestModel },
    async () => {},
  );

// An engine error and a stuck engine take separate paths. Neither may leak to stdout.
const failures: Record<string, Scanner> = {
  error: { scan: async () => err({ kind: "report-malformed" }) },
  timeout: { scan: () => new Promise(() => {}) },
};

describe("export", () => {
  afterEach(() => {
    mock.restore();
    jest.useRealTimers();
  });

  // Exact matching must happen before the async scanner, even if a token is released before flush.
  it("redacts a locally held token and its encoding synchronously", async () => {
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
    metric("gen_ai.client.token.usage", 1, {
      ...project,
      providerName: "local",
      requestModel: hex,
      tokenType: "input",
    });
    remove();
    await h.forceFlush();
    for (const secret of [token, hex])
      if (JSON.stringify([scanned, c.spans, c.logs, c.metrics]).includes(secret)) expect.unreachable();
    if (c.spans[0]?.attributes["gen_ai.request.model"] !== "[REDACTED:TELEMETRY]") expect.unreachable();
    if (c.logs[0]?.attributes["factory.operation_key"] !== "[REDACTED:TELEMETRY]") expect.unreachable();
    await turn(hex);
    await h.shutdown();
    if (c.spans[1]?.attributes["gen_ai.request.model"] !== hex) expect.unreachable();
  });

  for (const [failure, scanner] of Object.entries(failures)) {
    it(`scan ${failure} drops unscanned traces, logs and metrics`, async () => {
      const c = collect();
      const lines: string[] = [];
      spyOn(console, "log").mockImplementation((line: string) => lines.push(line));
      jest.useFakeTimers();
      const scanning = Promise.withResolvers<void>();
      let calls = 0;
      const h = start({
        scanner: {
          scan: (bytes) => {
            if (++calls === 3) scanning.resolve();
            return scanner.scan(bytes);
          },
        },
        logs: { mode: "stdout" },
        scanTimeoutMs: 10,
      });
      log("info", "service.started", project);
      await turn("model");
      metric("factory.journal.depth", 1, project);
      const stopped = h.shutdown();
      await scanning.promise;
      jest.advanceTimersByTime(10);
      await stopped;
      if (c.spans.length + lines.length + c.metrics.length !== 0) expect.unreachable();
      if (calls !== 3) expect.unreachable();
    });
  }

  // Timed-out work must stay bounded without using another signal's scan slots.
  it("stuck span scans leave logs and metrics independent", async () => {
    jest.useFakeTimers();
    const c = collect();
    let spanScans = 0;
    const h = start({
      scanTimeoutMs: 10,
      scanner: {
        scan: async (bytes) => {
          if (Buffer.from(bytes).toString().includes("session.turn")) {
            spanScans++;
            return new Promise<never>(() => {});
          }
          return ok([]);
        },
      },
    });
    for (let i = 0; i < 3; i++) {
      await turn("model");
      const flushing = h.forceFlush();
      jest.advanceTimersByTime(10);
      await flushing;
    }
    log("info", "service.started", project);
    metric("factory.journal.depth", 7, project);
    await h.shutdown();
    if (spanScans !== 2) expect.unreachable();
    if (c.spans.length !== 0) expect.unreachable();
    if (c.logs.length !== 1) expect.unreachable();
    if (!c.points().some((p) => p.name === "factory.journal.depth" && p.value === 7)) expect.unreachable();
  });

  // Hold the trace callback until the other collectors have had a chance to finish.
  for (const operation of ["forceFlush", "shutdown"] as const) {
    it(`${operation} sends logs and metrics while the trace collector is pending`, async () => {
      const c = collect();
      const h = start();
      const release = Promise.withResolvers<void>();
      c.trace.mockImplementationOnce((_, done) => void release.promise.then(() => done({ code: 0 })));
      await turn("model");
      log("info", "service.started", project);
      metric("factory.journal.depth", 7, project);
      const pending = h[operation]();
      try {
        await nextTurn();
        expect(c.trace.mock.calls.length).toBe(1);
        if (c.logs.length !== 1) expect.unreachable();
        if (!c.points().some((p) => p.name === "factory.journal.depth" && p.value === 7)) expect.unreachable();
      } finally {
        release.resolve();
        await pending;
        await h.shutdown();
      }
    });
  }

  // The diagnostic runs synchronously when the probe succeeds, before its promise settles.
  for (const mode of ["automatic", "forceFlush"] as const) {
    it(`${mode} export sends a log queued during probe recovery`, async () => {
      jest.useFakeTimers();
      const c = collect();
      const h = start({ failureThreshold: 1, probeBaseMs: 5000 });
      c.logger.mockImplementationOnce((_, done) => done({ code: 1 }));
      spyOn(console, "error").mockImplementation((message: string) => {
        if (message === "telemetry.recovered log") log("info", "service.started", project);
      });
      log("info", "service.stopping", project);
      await h.forceFlush();
      jest.advanceTimersByTime(5000);
      const release = Promise.withResolvers<void>();
      c.logger.mockImplementationOnce((batch, done) => {
        c.logs.push(...batch);
        void release.promise.then(() => done({ code: 0 }));
      });
      const flushed = mock();
      const flushing = mode === "forceFlush" ? h.forceFlush().then(flushed) : undefined;
      try {
        await nextTurn();
        jest.advanceTimersByTime(0);
        await nextTurn();
        expect(flushed.mock.calls.length).toBe(0);
        if (c.logs[0]?.body !== "service.started") expect.unreachable();
      } finally {
        release.resolve();
        await flushing;
        await h.shutdown();
      }
      if (c.logs.length !== 1) expect.unreachable();
    });
  }

  // A second flush must pick up new work, then stop if the collector fails with another log queued.
  it("overlapping flushes finish when log export stops", async () => {
    const c = collect();
    const h = start({ failureThreshold: 1 });
    c.logger.mockImplementationOnce((_, done) => {
      log("info", "service.stopping", project);
      done({ code: 1 });
    });
    const empty = h.forceFlush();
    log("info", "service.started", project);
    await Promise.all([empty, h.forceFlush()]);
    const attempts = c.logger.mock.calls.length;
    await h.shutdown();
    await h.forceFlush();
    if (attempts !== 1) expect.unreachable();
    expect(c.logger.mock.calls.length).toBe(1);
  });

  // A burst must stay bounded in both record count and encoded bytes.
  it("queue overflow is counted and batches fit the scan limit", async () => {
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
    if (c.logs.length !== 1024) expect.unreachable();
    if (!(sizes.length > 1 && Math.max(...sizes) <= 256 * 1024)) expect.unreachable();
    if (
      !c
        .points()
        .some((p) => p.attributes.signal === "log" && p.attributes.reason === "scan_error_drop" && p.value === 1)
    )
      expect.unreachable();
  });

  // Success breaks a failure streak. Failed probes back off without blocking the other signals.
  describe("", () => {
    let c: ReturnType<typeof collect>;
    let h: ReturnType<typeof start>;
    beforeEach(() => {
      jest.useFakeTimers();
      c = collect();
      h = start({ failureThreshold: 2, probeBaseMs: 10, probeMaxMs: 20 });
    });
    afterEach(() => h?.shutdown());

    it("trace failures recover independently, one probe at a time", async () => {
      let fail = true;
      c.trace.mockImplementation((_, done) => done({ code: fail ? 1 : 0 }));
      async function emit() {
        expect(await withSpan("session.turn", project, async () => 42)).toBe(42);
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
      expect(c.trace.mock.calls.length).toBe(4);
      if (c.logs.length !== 1) expect.unreachable();
      if (!c.points().some((p) => p.attributes.reason === "collector_degraded" && p.attributes.signal === "span"))
        expect.unreachable();
      jest.advanceTimersByTime(10);
      await h.forceFlush();
      expect(c.trace.mock.calls.length).toBe(5);
      jest.advanceTimersByTime(19);
      await emit();
      expect(c.trace.mock.calls.length).toBe(5);
      fail = false;
      jest.advanceTimersByTime(1);
      await h.forceFlush();
      await emit();
      expect(c.trace.mock.calls.length).toBe(7);
      await h.shutdown();
      jest.advanceTimersByTime(100);
      expect(c.trace.mock.calls.length).toBe(7);
    });
  });

  // A rejected series must not suppress another series from the same interval.
  it("a metric finding drops only the offending point", async () => {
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
    expect(c.points().map((p) => p.attributes["gen_ai.request.model"])).toStrictEqual(["model-2"]);
  });

  // A collector must see one instrument with its accepted points, even when they have different labels.
  it("groups accepted series under one instrument after scanning", async () => {
    const c = collect();
    const h = start();
    for (const kind of ["wake", "dispatch"] as const) metric("factory.outbox.dead", 1, { ...project, kind });
    await h.shutdown();
    const instruments = c.metrics.flatMap((r) => r.scopeMetrics.flatMap((s) => s.metrics));
    if (instruments.length !== 1) expect.unreachable();
    if (instruments[0]?.dataPoints.length !== 2) expect.unreachable();
  });

  // A metric created during an outage cannot be held and replayed on the next collection.
  describe("", () => {
    let c: ReturnType<typeof collect>;
    let h: ReturnType<typeof start>;
    beforeEach(() => {
      jest.useFakeTimers();
      c = collect();
      h = start({ failureThreshold: 1, probeBaseMs: 10 });
    });
    afterEach(() => h?.shutdown());

    it("degraded metric export drops new measurements before aggregation", async () => {
      c.meter.mockImplementationOnce((_, done) => done({ code: 1 }));
      metric("factory.journal.depth", 1, project);
      await h.forceFlush();
      metric("factory.journal.depth", 2, project);
      jest.advanceTimersByTime(10);
      await h.forceFlush();
      await h.shutdown();
      if (c.points().some((p) => p.name === "factory.journal.depth")) expect.unreachable();
      if (
        !c
          .points()
          .some((p) => p.attributes.reason === "collector_degraded" && p.attributes["factory.project_id"] === PROJECT)
      )
        expect.unreachable();
    });
  });

  // Scanning a metric only at collection would miss a value after its local handle is released.
  it("a token in a metric resource is rejected while registered", async () => {
    const c = collect();
    const h = start();
    const remove = registerExactRedactionToken("build", Buffer.from("build-1.2.3"));
    metric("factory.journal.depth", 1, project);
    remove();
    await h.shutdown();
    if (c.metrics.length !== 0) expect.unreachable();
  });
});
