import { err, ok, type Result } from "@acharapakha/factory-contracts/kernel";
import {
  type Attributes,
  context,
  logs,
  propagation,
  SeverityNumber,
  type Span,
  SpanStatusCode,
  trace,
} from "@opentelemetry/api";
import { AsyncLocalStorageContextManager } from "@opentelemetry/context-async-hooks";
import { OTLPLogExporter } from "@opentelemetry/exporter-logs-otlp-http";
import { OTLPTraceExporter } from "@opentelemetry/exporter-trace-otlp-http";
import { resourceFromAttributes } from "@opentelemetry/resources";
import { LoggerProvider, type ReadableLogRecord } from "@opentelemetry/sdk-logs";
import { type ReadableSpan, TracerProvider } from "@opentelemetry/sdk-trace";
import {
  type GenAiSpanAttrs,
  type GenAiUsageResult,
  type IdentityAttrs,
  identityAttributes,
  type LogAttrs,
} from "./attributes.ts";
import { configure, type TelemetryConfig, type TelemetryInitError } from "./config.ts";
import { propagator } from "./context.ts";
import { pipeline, type Sink, TRANSPORT } from "./export.ts";
import { instruments } from "./metrics.ts";
import type {
  EvidenceOutcome,
  LogEventCode,
  MetricAttrsMap,
  MetricName,
  SpanOperationName,
  TelemetryErrorCode,
} from "./names.ts";
import { sanitizeLog, sanitizeSpan } from "./sanitize.ts";

export interface TelemetryHandle {
  forceFlush(): Promise<void>;
  shutdown(): Promise<void>;
}
export interface SafeSpan {
  setErrorCode(code: TelemetryErrorCode): void;
  setOutcome(outcome: EvidenceOutcome): void;
}

const stdout: Sink<ReadableLogRecord[]> = {
  export(records, done) {
    for (const record of records) console.log(JSON.stringify({ ...record, resource: record.resource.attributes }));
    done({ code: 0 });
  },
  async shutdown() {},
};
let active: ReturnType<typeof setup> | undefined;

type TraceExporter = (options: typeof TRANSPORT & { url: string }) => Sink<ReadableSpan[]>;
export function initTelemetry(
  input: TelemetryConfig,
  exporter?: TraceExporter,
): Result<TelemetryHandle, TelemetryInitError> {
  const config = configure(input);
  if (!config.ok) return config;
  if (active) return err({ kind: "already-initialized" });
  active = setup(config.value, exporter);
  return ok(active.handle);
}

function setup(
  config: Required<TelemetryConfig>,
  exporter: TraceExporter = (options) => new OTLPTraceExporter(options),
) {
  const { serviceName, servingBuild, deploymentEnv, traces, logs: destination } = config;
  const resource = resourceFromAttributes({
    "service.name": serviceName,
    "service.version": servingBuild,
    "factory.serving_build": servingBuild,
    "deployment.environment.name": deploymentEnv,
  });
  const channel = pipeline(config, (projectId, signal, reason) => {
    if (reason === "scan_finding" && signal !== "metric") {
      metrics?.record("factory.telemetry.prevented", 1, { projectId, signal, reason });
    } else metrics?.record("factory.telemetry.dropped", 1, { projectId, signal, reason });
  });
  const metrics = instruments(config.metrics, resource, channel);
  const spanOut = channel<ReadableSpan, ReadableSpan[]>(
    "span",
    traces.mode === "disabled" ? undefined : exporter({ url: traces.url, ...TRANSPORT }),
    (items) => items,
  );
  const logOut = channel<ReadableLogRecord, ReadableLogRecord[]>(
    "log",
    destination.mode === "disabled"
      ? undefined
      : destination.mode === "stdout"
        ? stdout
        : new OTLPLogExporter({ url: destination.url, ...TRANSPORT }),
    (items) => items,
  );
  const provider = new TracerProvider({
    // The SDK exposes its resource to instrumentation. Keep the export resource private.
    resource: resourceFromAttributes(resource.attributes),
    spanProcessors: [
      {
        onStart() {},
        onEnd(span) {
          try {
            const { record, projectId, prevented } = sanitizeSpan(span, resource, config.traceProviderNames);
            for (const reason of prevented)
              metrics?.record("factory.telemetry.prevented", 1, { projectId, signal: "span", reason });
            spanOut.push(record, projectId);
          } catch {
            metrics?.record("factory.telemetry.dropped", 1, {
              projectId: "machine",
              signal: "span",
              reason: "scan_error_drop",
            });
          }
        },
        forceFlush: spanOut.forceFlush,
        shutdown: spanOut.shutdown,
      },
    ],
  });
  const loggerProvider = new LoggerProvider({
    resource: resourceFromAttributes(resource.attributes),
    processors: [
      {
        onEmit(log) {
          try {
            const { record, projectId, prevented } = sanitizeLog(log, resource);
            for (const reason of prevented)
              metrics?.record("factory.telemetry.prevented", 1, { projectId, signal: "log", reason });
            logOut.push(record, projectId);
          } catch {
            metrics?.record("factory.telemetry.dropped", 1, {
              projectId: "machine",
              signal: "log",
              reason: "scan_error_drop",
            });
          }
        },
        forceFlush: logOut.forceFlush,
        shutdown: logOut.shutdown,
      },
    ],
  });
  trace.setGlobalTracerProvider(provider);
  context.setGlobalContextManager(new AsyncLocalStorageContextManager().enable());
  propagation.setGlobalPropagator(propagator);
  logs.setGlobalLoggerProvider(loggerProvider);
  let closing: Promise<void> | undefined;
  async function close() {
    trace.disable();
    logs.disable();
    propagation.disable();
    context.disable();
    await Promise.all([provider.shutdown(), loggerProvider.shutdown(), metrics?.shutdown()]);
    active = undefined;
  }
  const handle: TelemetryHandle = {
    async forceFlush() {
      if (closing) return closing;
      await Promise.all([spanOut.forceFlush(), logOut.forceFlush(), metrics?.forceFlush()]);
    },
    shutdown() {
      closing ??= close();
      return closing;
    },
  };
  return { handle, metrics, tracer: provider.getTracer("factory"), logger: loggerProvider.getLogger("factory") };
}

export function metric<M extends MetricName>(name: M, value: number, attrs: MetricAttrsMap[M]): void {
  active?.metrics?.record(name, value, attrs);
}

const levels = {
  debug: SeverityNumber.DEBUG,
  info: SeverityNumber.INFO,
  warn: SeverityNumber.WARN,
  error: SeverityNumber.ERROR,
};
export function log(level: keyof typeof levels, code: LogEventCode, attrs: LogAttrs): void {
  if (!Object.hasOwn(levels, level)) return;
  active?.logger.emit({
    body: code,
    severityNumber: levels[level],
    severityText: level.toUpperCase(),
    attributes: { ...identityAttributes(attrs), "error.type": attrs.errorType },
  });
}

async function run<T>(
  op: SpanOperationName,
  attributes: Attributes,
  fn: (span: Span | undefined) => Promise<T>,
): Promise<T> {
  if (!active) return fn(undefined);
  return active.tracer.startActiveSpan(op, { attributes }, async (span) => {
    try {
      return await fn(span);
    } catch (error) {
      span.setStatus({ code: SpanStatusCode.ERROR });
      throw error;
    } finally {
      span.end();
    }
  });
}
function setError(span: Span | undefined, code: TelemetryErrorCode) {
  span?.setAttribute("error.type", code).setStatus({ code: SpanStatusCode.ERROR });
}
export function withSpan<T>(
  op: SpanOperationName,
  attrs: IdentityAttrs,
  fn: (span: SafeSpan) => Promise<T>,
): Promise<T> {
  return run(op, identityAttributes(attrs), (span) =>
    fn({
      setErrorCode(code) {
        setError(span, code);
      },
      setOutcome(outcome) {
        span?.setAttribute("factory.evidence_outcome", outcome);
      },
    }),
  );
}

export function withGenAiSpan<T>(
  op: "session.turn" | "api.mcp.tool",
  attrs: GenAiSpanAttrs,
  fn: (recordUsage: (usage: GenAiUsageResult) => void) => Promise<T>,
): Promise<T> {
  return run(
    op,
    {
      ...identityAttributes(attrs),
      "gen_ai.operation.name": attrs.operationName,
      "gen_ai.provider.name": attrs.providerName,
      "gen_ai.request.model": attrs.requestModel,
      "gen_ai.agent.name": attrs.agentName,
      "gen_ai.conversation.id": attrs.runId,
      "gen_ai.tool.name": attrs.toolName,
    },
    (span) =>
      fn((u) => {
        span?.setAttributes({
          "gen_ai.usage.input_tokens": u.inputTokens,
          "gen_ai.usage.output_tokens": u.outputTokens,
          "gen_ai.usage.cache_read.input_tokens": u.cacheReadInputTokens,
          "gen_ai.usage.cache_creation.input_tokens": u.cacheCreationInputTokens,
          "gen_ai.response.model": u.responseModel,
        });
        if (u.errorType !== undefined) setError(span, u.errorType);
      }),
  );
}
