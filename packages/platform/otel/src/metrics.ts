import { validateId, validateProjectId } from "@acharapakha/factory-contracts";
import type { Attributes, Counter, Gauge, Histogram, UpDownCounter } from "@opentelemetry/api";
import { OTLPMetricExporter } from "@opentelemetry/exporter-metrics-otlp-http";
import type { Resource } from "@opentelemetry/resources";
import {
  AggregationTemporality,
  MeterProvider,
  type MetricData,
  MetricReader,
  type ResourceMetrics,
} from "@opentelemetry/sdk-metrics";
import { allowed } from "./attributes.ts";
import type { MetricExporterConfig } from "./config.ts";
import { type pipeline, TRANSPORT } from "./export.ts";
import { DROPPED_REASONS, METRICS, type MetricAttrsMap, type MetricName, PREVENTED_REASONS } from "./names.ts";
import { holdsToken } from "./tokens.ts";

type Label = readonly [string, string, (value: string) => boolean];
const oneOf =
  (...choices: string[]) =>
  (value: string) =>
    choices.includes(value);
const provider: Label = ["providerName", "gen_ai.provider.name", (v) => allowed("gen_ai.provider.name", v)];
const model: Label = ["requestModel", "gen_ai.request.model", (v) => allowed("gen_ai.request.model", v)];
const kind: Label = ["kind", "kind", oneOf("wake", "dispatch")];
const code = (v: string) => /^[a-z][a-z0-9_]{0,63}$/.test(v);
const labels: Record<MetricName, readonly Label[]> = {
  "gen_ai.client.token.usage": [provider, model, ["tokenType", "gen_ai.token.type", oneOf("input", "output")]],
  "gen_ai.client.operation.duration": [
    provider,
    model,
    ["operationName", "gen_ai.operation.name", (v) => allowed("gen_ai.operation.name", v)],
  ],
  "factory.telemetry.prevented": [
    ["signal", "signal", oneOf("span", "log")],
    ["reason", "reason", oneOf(...PREVENTED_REASONS)],
  ],
  "factory.telemetry.dropped": [
    ["signal", "signal", oneOf("span", "log", "metric")],
    ["reason", "reason", oneOf(...DROPPED_REASONS)],
  ],
  "factory.outbox.lag_seconds": [kind],
  "factory.outbox.dead": [kind],
  "factory.journal.depth": [],
  "factory.evidence.outcomes": [["outcome", "outcome", (v) => allowed("factory.evidence_outcome", v)]],
  "factory.labels.items": [
    ["class", "class", oneOf("U", "U_S", "U_S_E")],
    ["cause", "cause", code],
  ],
  "factory.fence.rejections": [["site", "site", oneOf("gateway", "messaging", "commit")]],
  "factory.recovery.duration_seconds": [],
  "factory.reconcile.divergences": [["check", "check", code]],
  "factory.quota.freshness": [["providerAccountRef", "provider_account_ref", (v) => validateId(v)]],
  "factory.approvals.voided": [["cause", "cause", oneOf("ci_red_rework", "scope_changed", "expired")]],
};

function attributes(name: MetricName, attrs: MetricAttrsMap[MetricName]): Attributes | undefined {
  const id = attrs?.projectId;
  if (!validateProjectId(id) || (name === "factory.quota.freshness" && id !== "machine")) return;
  const result: Attributes = { "factory.project_id": id };
  for (const [field, key, valid] of labels[name]) {
    const value: unknown = Reflect.get(attrs, field);
    if (typeof value !== "string" || !valid(value)) return;
    result[key] = value;
  }
  return result;
}

class Reader extends MetricReader {
  async onShutdown() {}
  async onForceFlush() {}
}

export function instruments(config: MetricExporterConfig, resource: Resource, channel: ReturnType<typeof pipeline>) {
  if (config.mode === "disabled") return;
  const reader = new Reader({ aggregationTemporalitySelector: () => AggregationTemporality.DELTA });
  const provider = new MeterProvider({ resource, readers: [reader] });
  const meter = provider.getMeter("factory");
  const sink = new OTLPMetricExporter({ url: config.url, ...TRANSPORT });
  // Keep the project on each queued point. A scan can then reject one series without
  // discarding the other series collected in the same interval.
  const scope = { name: "factory" };
  type Point = MetricData["dataPoints"][number];
  interface Series {
    resource: Resource;
    scope: typeof scope;
    descriptor: MetricData["descriptor"];
    point: Point;
    select: (points: ReadonlySet<Point>) => MetricData;
  }
  const out = channel<Series, ResourceMetrics>("metric", sink, (items) => {
    const metrics: MetricData[] = [];
    for (const [select, series] of Map.groupBy(items, (item) => item.select)) {
      metrics.push(select(new Set(series.map((item) => item.point))));
    }
    return { resource, scopeMetrics: metrics.length ? [{ scope, metrics }] : [] };
  });
  // Keep the SDK descriptor and data point type paired when rebuilding a filtered instrument.
  function enqueue<M extends MetricData>(metric: M) {
    const select = (points: ReadonlySet<Point>): M => ({
      ...metric,
      dataPoints: metric.dataPoints.filter((point) => points.has(point)),
    });
    for (const point of metric.dataPoints) {
      const project = point.attributes["factory.project_id"];
      // SDK cardinality overflow points have no project and must never be exported.
      if (validateProjectId(project))
        out.push({ resource, scope, descriptor: metric.descriptor, point, select }, project);
      else record("factory.telemetry.dropped", 1, { projectId: "machine", signal: "metric", reason: "invalid_metric" });
    }
  }
  const instruments = new Map<string, Counter | Gauge | Histogram | UpDownCounter>();
  for (const [name, kind] of Object.entries(METRICS)) {
    switch (kind) {
      case "counter":
        instruments.set(name, meter.createCounter(name));
        break;
      case "gauge":
        instruments.set(name, meter.createGauge(name));
        break;
      case "up_down_counter":
        instruments.set(name, meter.createUpDownCounter(name));
        break;
      case "histogram":
        instruments.set(name, meter.createHistogram(name));
        break;
    }
  }
  function record(name: MetricName, value: number, attrs: MetricAttrsMap[MetricName]) {
    const instrument = instruments.get(name);
    const dimensions = instrument && attributes(name, attrs);
    if (
      !instrument ||
      !dimensions ||
      !Number.isFinite(value) ||
      (value < 0 && METRICS[name] !== "up_down_counter") ||
      (name === "gen_ai.client.token.usage" && !Number.isSafeInteger(value)) ||
      holdsToken(JSON.stringify([resource.attributes, name, dimensions]))
    ) {
      if (name !== "factory.telemetry.dropped")
        record("factory.telemetry.dropped", 1, {
          projectId: validateProjectId(attrs?.projectId) ? attrs.projectId : "machine",
          signal: "metric",
          reason: "invalid_metric",
        });
      return;
    }
    if (!out.exporting() && name !== "factory.telemetry.dropped") {
      record("factory.telemetry.dropped", 1, {
        projectId: attrs.projectId,
        signal: "metric",
        reason: "collector_degraded",
      });
      return;
    }
    if ("add" in instrument) instrument.add(value, dimensions);
    else instrument.record(value, dimensions);
  }
  async function forceFlush() {
    const batch = await reader.collect();
    for (const group of batch.resourceMetrics.scopeMetrics) {
      for (const metric of group.metrics) enqueue(metric);
    }
    await out.forceFlush();
  }
  const timer = setInterval(() => void forceFlush(), config.intervalMs ?? 60000).unref();
  async function shutdown() {
    clearInterval(timer);
    await forceFlush();
    await provider.shutdown();
    await out.shutdown();
  }
  return { record, forceFlush, shutdown };
}
