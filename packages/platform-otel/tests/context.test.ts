import assert from "node:assert/strict";
import { test } from "node:test";
import { context, propagation, trace } from "@opentelemetry/api";
import { extractTraceContext, injectTraceContext } from "../src/index.ts";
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
    assert.equal(extractTraceContext({ traceparent: bad }), undefined);
  }
});

// Only the traceparent can cross a service boundary, even via the global propagator.
test("accepts a remote parent and strips state and baggage in both directions", async (t) => {
  const h = start();
  t.after(() => h.shutdown());
  const ctx = extractTraceContext({ traceparent, tracestate: "x=private", baggage: "y=private" });
  assert.ok(ctx);
  assert.equal(trace.getSpanContext(ctx)?.isRemote, true);
  assert.equal(trace.getSpanContext(ctx)?.traceState, undefined);
  assert.equal(propagation.getBaggage(ctx), undefined);
  const rich = propagation.setBaggage(ctx, propagation.createBaggage({ extra: { value: "private" } }));
  assert.deepEqual(context.with(rich, injectTraceContext), { traceparent });
  const carrier = {};
  propagation.inject(rich, carrier);
  assert.deepEqual(carrier, { traceparent });
  assert.deepEqual(injectTraceContext(), {});
});
