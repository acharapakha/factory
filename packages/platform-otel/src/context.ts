import { type Context, context, ROOT_CONTEXT, type TextMapPropagator, trace } from "@opentelemetry/api";

export interface TraceCarrier {
  readonly traceparent?: string;
  readonly baggage?: string;
  readonly tracestate?: string;
}

export function validTraceId(id: unknown): id is string {
  return typeof id === "string" && /^[0-9a-f]{32}$/.test(id) && id !== "0".repeat(32);
}
export function validSpanId(id: unknown): id is string {
  return typeof id === "string" && /^[0-9a-f]{16}$/.test(id) && id !== "0".repeat(16);
}

function parent(value: unknown): Context | undefined {
  if (typeof value !== "string" || !/^00-[0-9a-f]{32}-[0-9a-f]{16}-[0-9a-f]{2}$/.test(value)) return;
  const [, traceId, spanId] = value.split("-");
  if (!validTraceId(traceId) || !validSpanId(spanId)) return;
  return trace.setSpanContext(ROOT_CONTEXT, {
    traceId,
    spanId,
    traceFlags: Number.parseInt(value.slice(-2), 16),
    isRemote: true,
  });
}

function carrier(ctx: Context): TraceCarrier {
  const s = trace.getSpanContext(ctx);
  if (
    !s ||
    !validTraceId(s.traceId) ||
    !validSpanId(s.spanId) ||
    !Number.isInteger(s.traceFlags) ||
    s.traceFlags < 0 ||
    s.traceFlags > 255
  )
    return {};
  return { traceparent: `00-${s.traceId}-${s.spanId}-${s.traceFlags.toString(16).padStart(2, "0")}` };
}

export function injectTraceContext(): TraceCarrier {
  return carrier(context.active());
}
export function extractTraceContext(input: TraceCarrier): Context | undefined {
  return parent(input?.traceparent);
}

export const propagator: TextMapPropagator<unknown> = {
  fields: () => ["traceparent"],
  extract: (_, source, getter) => parent(getter.get(source, "traceparent")) ?? ROOT_CONTEXT,
  inject(ctx, target, setter) {
    const { traceparent } = carrier(ctx);
    if (traceparent) setter.set(target, "traceparent", traceparent);
  },
};
