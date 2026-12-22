export type { GenAiSpanAttrs, GenAiUsageResult, IdentityAttrs, LogAttrs } from "./attributes.ts";
export type {
  LogExporterConfig,
  MetricExporterConfig,
  TelemetryConfig,
  TelemetryInitError,
  TraceExporterConfig,
} from "./config.ts";
export { extractTraceContext, injectTraceContext, type TraceCarrier } from "./context.ts";
export type { LogEventCode, MetricAttrsMap, MetricName, SpanOperationName, TelemetryErrorCode } from "./names.ts";
export {
  buildTelemetryRemediationRecord,
  type TelemetryRemediationInput,
  type TelemetryRemediationRecord,
} from "./remediation.ts";
export {
  initTelemetry,
  log,
  metric,
  type SafeSpan,
  type TelemetryHandle,
  withGenAiSpan,
  withSpan,
} from "./telemetry.ts";
export { registerExactRedactionToken } from "./tokens.ts";
