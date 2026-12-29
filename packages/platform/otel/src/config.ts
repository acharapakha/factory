import { err, ok, type Result } from "@acharapakha/factory-contracts/kernel";
import type { Scanner } from "@acharapakha/factory-platform/scan";
import { isModelId, isServingBuild } from "./attributes.ts";
import { GEN_AI_PROVIDER_NAMES } from "./names.ts";

type Http = { readonly mode: "otlp_http"; readonly url: string };
type Disabled = { readonly mode: "disabled" };
export type TraceExporterConfig = Http | Disabled;
export type MetricExporterConfig = (Http & { readonly intervalMs?: number }) | Disabled;
export type LogExporterConfig = Http | Disabled | { readonly mode: "stdout" };
const services = ["api", "worker", "runner", "proxy", "supervisor", "migrate"] as const;

export interface TelemetryConfig {
  readonly serviceName: (typeof services)[number];
  readonly servingBuild: string;
  readonly deploymentEnv: "local" | "staging" | "production";
  readonly captureContent: false;
  readonly traces?: TraceExporterConfig;
  /** Public provider names declared by trusted instrumentation for span export. */
  readonly traceProviderNames?: readonly string[];
  readonly metrics?: MetricExporterConfig;
  readonly logs?: LogExporterConfig;
  readonly scanner: Scanner;
  readonly failureThreshold?: number;
  readonly probeBaseMs?: number;
  readonly probeMaxMs?: number;
  readonly scanTimeoutMs?: number;
}

export type TelemetryInitError =
  | { readonly kind: "content_capture_forbidden" | "already-initialized" }
  | { readonly kind: "invalid-config"; readonly field: keyof TelemetryConfig };

function destination(url: string | undefined, fallback: LogExporterConfig): LogExporterConfig {
  return url === undefined ? fallback : { mode: "otlp_http", url };
}

function validDestination(value: LogExporterConfig, stdout: boolean) {
  if (value?.mode === "disabled") return true;
  if (value?.mode === "stdout") return stdout;
  if (value?.mode !== "otlp_http" || typeof value.url !== "string" || !/^https?:\/\/[^\s]+$/.test(value.url))
    return false;
  const url = URL.parse(value.url);
  return url !== null && !url.username && !url.password && !url.hash;
}
function positive(value: unknown) {
  return typeof value === "number" && Number.isSafeInteger(value) && value > 0 && value <= 2147483647;
}
export function configure(c: TelemetryConfig): Result<Required<TelemetryConfig>, TelemetryInitError> {
  if (c?.captureContent !== false || !services.includes(c.serviceName) || !isServingBuild(c.servingBuild))
    return err({ kind: "content_capture_forbidden" });
  if (!["local", "staging", "production"].includes(c.deploymentEnv))
    return err({ kind: "invalid-config", field: "deploymentEnv" });
  if (typeof c.scanner?.scan !== "function") return err({ kind: "invalid-config", field: "scanner" });
  const disabled = { mode: "disabled" } as const;
  const local = c.deploymentEnv === "local";
  const traces =
    c.traces === undefined
      ? destination(
          process.env.OTEL_EXPORTER_OTLP_TRACES_ENDPOINT,
          local ? { mode: "otlp_http", url: "http://127.0.0.1:4318/v1/traces" } : disabled,
        )
      : c.traces;
  const metrics =
    c.metrics === undefined ? destination(process.env.OTEL_EXPORTER_OTLP_METRICS_ENDPOINT, disabled) : c.metrics;
  const logs =
    c.logs === undefined
      ? destination(process.env.OTEL_EXPORTER_OTLP_LOGS_ENDPOINT, local ? { mode: "stdout" } : disabled)
      : c.logs;
  if (!validDestination(traces, false) || traces.mode === "stdout")
    return err({ kind: "invalid-config", field: "traces" });
  if (
    !validDestination(metrics, false) ||
    metrics.mode === "stdout" ||
    (metrics.mode === "otlp_http" && "intervalMs" in metrics && !positive(metrics.intervalMs))
  )
    return err({ kind: "invalid-config", field: "metrics" });
  if (!validDestination(logs, true)) return err({ kind: "invalid-config", field: "logs" });
  const { failureThreshold = 3, probeBaseMs = 5000, probeMaxMs = 60000, scanTimeoutMs = 1000 } = c;
  const { traceProviderNames = GEN_AI_PROVIDER_NAMES } = c;
  if (!Array.isArray(traceProviderNames) || !traceProviderNames.every(isModelId))
    return err({ kind: "invalid-config", field: "traceProviderNames" });
  const config = {
    ...c,
    traces,
    metrics,
    logs,
    traceProviderNames: [...traceProviderNames],
    failureThreshold,
    probeBaseMs,
    probeMaxMs,
    scanTimeoutMs,
  };
  for (const field of ["failureThreshold", "probeBaseMs", "probeMaxMs", "scanTimeoutMs"] as const)
    if (!positive(config[field])) return err({ kind: "invalid-config", field });
  if (probeMaxMs < probeBaseMs) return err({ kind: "invalid-config", field: "probeMaxMs" });
  return ok(config);
}
