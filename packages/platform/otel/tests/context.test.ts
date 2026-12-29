import { expect, onTestFinished, test } from "bun:test";
import { extractTraceContext, injectTraceContext } from "@acharapakha/factory-platform/otel";
import { context, propagation, trace } from "@opentelemetry/api";
import { start } from "./support/telemetry.ts";

const id = "a".repeat(32);
const span = "b".repeat(16);
const traceparent = `00-${id}-${span}-01`;

// Invalid parents must never join an unrelated trace.
test("rejects noncanonical versions, casing, zero IDs and extra bytes", () => {
  for (const bad of [
    "",
    traceparent.toUpperCase(),
    `01${traceparent.slice(2)}`,
    `${traceparent}\n`,
    traceparent.replace(id, "0".repeat(32)),
    traceparent.replace(span, "0".repeat(16)),
  ]) {
    expect(extractTraceContext({ traceparent: bad })).toBe(undefined);
  }
});

// Only the traceparent can cross a service boundary, even via the global propagator.
test("accepts a remote parent and strips state and baggage in both directions", async () => {
  const h = start();
  onTestFinished(() => h.shutdown());
  const ctx = extractTraceContext({ traceparent, tracestate: "x=private", baggage: "y=private" });
  if (!ctx) expect.unreachable();
  if (trace.getSpanContext(ctx)?.isRemote !== true) expect.unreachable();
  if (trace.getSpanContext(ctx)?.traceState !== undefined) expect.unreachable();
  expect(propagation.getBaggage(ctx)).toBe(undefined);
  const rich = propagation.setBaggage(ctx, propagation.createBaggage({ extra: { value: "private" } }));
  expect(context.with(rich, injectTraceContext)).toStrictEqual({ traceparent });
  const carrier = {};
  propagation.inject(rich, carrier);
  expect(carrier).toStrictEqual({ traceparent });
  expect(injectTraceContext()).toStrictEqual({});
});
