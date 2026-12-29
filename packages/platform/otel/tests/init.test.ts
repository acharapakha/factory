// Black-box tests of starting and stopping telemetry through the package entry point.

import { describe, expect, test } from "bun:test";
import { initTelemetry, withSpan } from "@acharapakha/factory-platform/otel";
import { trace } from "@opentelemetry/api";
import { collect } from "./support/collector.ts";
import { config, PROJECT } from "./support/telemetry.ts";

describe("initTelemetry refuses a configuration that could leak or mislabel", () => {
  // Why: content capture is a hard floor; a caller that bypasses the type must still get no telemetry.
  test("captureContent other than false", () => {
    const result = initTelemetry({
      ...config(),
      // @ts-expect-error the floor is checked at run time too
      captureContent: true,
    });
    expect(result).toStrictEqual({ ok: false, error: { kind: "content_capture_forbidden" } });
  });

  // Why: the serving build is on every signal and must stay an identifier, never free text.
  test("a serving build that is not an identifier", () => {
    const result = initTelemetry(config({ servingBuild: "build with spaces" }));
    expect(result).toStrictEqual({ ok: false, error: { kind: "content_capture_forbidden" } });
  });

  // Why: an exporter URL that is not http(s) would send telemetry somewhere unintended or nowhere.
  test("an exporter URL that is not http or https", () => {
    const result = initTelemetry(config({ traces: { mode: "otlp_http", url: "file:///tmp/x" } }));
    expect(result).toStrictEqual({ ok: false, error: { kind: "invalid-config", field: "traces" } });
  });
});

describe("one telemetry per process", () => {
  // Why: a second set of providers would export records twice and bypass the first one's breaker.
  test("a second init while one is running is refused, and allowed again after shutdown", async () => {
    const { spans } = collect();
    const first = initTelemetry(config());
    if (!first.ok) expect.unreachable();
    expect(initTelemetry(config())).toStrictEqual({ ok: false, error: { kind: "already-initialized" } });
    await first.value.shutdown();
    const again = initTelemetry(config());
    if (!again.ok) expect.unreachable();
    // The SDK refuses a second registration without an error. Its spans would go to the first one.
    trace.getTracer("sdk").startSpan("RunActivity:a").end();
    await again.value.shutdown();
    if (spans.length !== 1) expect.unreachable();
  });

  // Why: business code must run the same whether or not telemetry was started.
  test("withSpan runs its function when telemetry is not started", async () => {
    expect(await withSpan("session.turn", { projectId: PROJECT }, async () => 42)).toBe(42);
  });
});
