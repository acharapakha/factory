// Capture only what would reach each OTLP exporter. No sockets or collector process.
import { mock } from "node:test";
import type { ExportResult } from "@opentelemetry/core";
import { OTLPLogExporter } from "@opentelemetry/exporter-logs-otlp-http";
import { OTLPMetricExporter } from "@opentelemetry/exporter-metrics-otlp-http";
import { OTLPTraceExporter } from "@opentelemetry/exporter-trace-otlp-http";
import type { ReadableLogRecord } from "@opentelemetry/sdk-logs";
import type { ResourceMetrics } from "@opentelemetry/sdk-metrics";
import type { ReadableSpan } from "@opentelemetry/sdk-trace-node";

export function collect() {
  const spans: ReadableSpan[] = [];
  const logs: ReadableLogRecord[] = [];
  const metrics: ResourceMetrics[] = [];
  const trace = mock.method(
    OTLPTraceExporter.prototype,
    "export",
    (batch: ReadableSpan[], done: (result: ExportResult) => void) => {
      spans.push(...batch);
      done({ code: 0 });
    },
  );
  const logger = mock.method(
    OTLPLogExporter.prototype,
    "export",
    (batch: ReadableLogRecord[], done: (result: ExportResult) => void) => {
      logs.push(...batch);
      done({ code: 0 });
    },
  );
  const meter = mock.method(
    OTLPMetricExporter.prototype,
    "export",
    (batch: ResourceMetrics, done: (result: ExportResult) => void) => {
      metrics.push(batch);
      done({ code: 0 });
    },
  );
  function points() {
    return metrics.flatMap((batch) =>
      batch.scopeMetrics.flatMap((scope) =>
        scope.metrics.flatMap((m) =>
          m.dataPoints.map((point) => ({
            name: m.descriptor.name,
            kind: m.dataPointType,
            attributes: point.attributes,
            value: point.value,
            resource: batch.resource.attributes,
          })),
        ),
      ),
    );
  }
  return { spans, logs, metrics, points, trace, logger, meter };
}
