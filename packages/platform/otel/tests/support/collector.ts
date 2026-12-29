// Capture only what would reach each OTLP exporter. No sockets or collector process.
import { afterEach, mock, spyOn } from "bun:test";
import type { ExportResult } from "@opentelemetry/core";
import { OTLPLogExporter } from "@opentelemetry/exporter-logs-otlp-http";
import { OTLPMetricExporter } from "@opentelemetry/exporter-metrics-otlp-http";
import { OTLPTraceExporter } from "@opentelemetry/exporter-trace-otlp-http";
import type { ReadableLogRecord } from "@opentelemetry/sdk-logs";
import type { ResourceMetrics } from "@opentelemetry/sdk-metrics";
import type { ReadableSpan } from "@opentelemetry/sdk-trace";

afterEach(() => {
  mock.restore();
});

export function collect() {
  const spans: ReadableSpan[] = [];
  const logs: ReadableLogRecord[] = [];
  const metrics: ResourceMetrics[] = [];
  const trace = spyOn(OTLPTraceExporter.prototype, "export").mockImplementation(
    (batch: ReadableSpan[], done: (result: ExportResult) => void) => {
      spans.push(...batch);
      done({ code: 0 });
    },
  );
  const logger = spyOn(OTLPLogExporter.prototype, "export").mockImplementation(
    (batch: ReadableLogRecord[], done: (result: ExportResult) => void) => {
      logs.push(...batch);
      done({ code: 0 });
    },
  );
  const meter = spyOn(OTLPMetricExporter.prototype, "export").mockImplementation(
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
