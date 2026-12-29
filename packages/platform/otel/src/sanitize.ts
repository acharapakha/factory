import { validateProjectId } from "@acharapakha/factory-contracts";
import type { HrTime, SpanContext } from "@opentelemetry/api";
import type { Resource } from "@opentelemetry/resources";
import type { ReadableLogRecord } from "@opentelemetry/sdk-logs";
import type { ReadableSpan } from "@opentelemetry/sdk-trace";
import { type AttributeValue, allowed } from "./attributes.ts";
import { validSpanId, validTraceId } from "./context.ts";
import { LOG_EVENT_CODES, type MetricProject, type PreventedReason, SPAN_OPERATION_NAMES } from "./names.ts";
import { holdsToken } from "./tokens.ts";

const TEMPORAL_SPAN =
  /^(StartWorkflow|RunWorkflow|StartActivity|RunActivity|SignalWorkflow|UpdateWorkflow):[A-Za-z0-9._:-]{1,128}$/;
const scope = { name: "factory" };
const names: readonly string[] = SPAN_OPERATION_NAMES;
const codes: readonly string[] = LOG_EVENT_CODES;

function cleanAttributes(
  raw: Readonly<Record<string, unknown>>,
  resource: Resource,
  prevented: PreventedReason[],
  traceProviderNames?: readonly string[],
) {
  const attributes: Record<string, AttributeValue> = {};
  for (const [key, value] of Object.entries(raw)) {
    if (
      !allowed(key, value, traceProviderNames) ||
      (key === "gen_ai.conversation.id" && value !== raw["factory.run_id"])
    ) {
      prevented.push("attribute");
    } else if (typeof value === "string" && holdsToken(value)) {
      attributes[key] = "[REDACTED:TELEMETRY]";
      prevented.push("exact_match");
    } else attributes[key] = value;
  }
  const id = attributes["factory.project_id"];
  const projectId: MetricProject = validateProjectId(id) ? id : "machine";
  attributes["factory.project_id"] = projectId;
  const build = resource.attributes["factory.serving_build"];
  if (typeof build === "string") attributes["factory.serving_build"] = build;
  return { attributes, projectId, prevented };
}

function cleanContext(s: SpanContext): SpanContext {
  if (!validTraceId(s.traceId) || !validSpanId(s.spanId)) throw new Error("invalid span context");
  return { traceId: s.traceId, spanId: s.spanId, traceFlags: s.traceFlags === 1 ? 1 : 0 };
}

function time(t: HrTime): HrTime {
  if (!Number.isSafeInteger(t[0]) || !Number.isSafeInteger(t[1])) throw new Error("invalid timestamp");
  return [t[0], t[1]];
}

// Rebuild even SDK metadata. A scope, link, status or event can contain arbitrary caller text.
export function sanitizeSpan(span: ReadableSpan, resource: Resource, traceProviderNames: readonly string[]) {
  const prevented: PreventedReason[] = [];
  let name = span.name;
  if (typeof name !== "string" || (!names.includes(name) && !TEMPORAL_SPAN.test(name))) {
    prevented.push("span_name");
    name = "sanitized.unknown_span";
  } else if (holdsToken(name)) {
    prevented.push("exact_match");
    name = "sanitized.unknown_span";
  }
  if (span.events.length) prevented.push("event");
  if (span.status.message) prevented.push("status_description");
  if (span.links.length) prevented.push("link_attribute");
  const { attributes, projectId } = cleanAttributes(span.attributes, resource, prevented, traceProviderNames);
  const context = cleanContext(span.spanContext());
  const record: ReadableSpan = {
    name,
    kind: [0, 1, 2, 3, 4].includes(span.kind) ? span.kind : 0,
    spanContext: () => context,
    ...(span.parentSpanContext && { parentSpanContext: cleanContext(span.parentSpanContext) }),
    startTime: time(span.startTime),
    endTime: time(span.endTime),
    duration: time(span.duration),
    ended: true,
    status: { code: [0, 1, 2].includes(span.status.code) ? span.status.code : 0 },
    attributes,
    links: [],
    events: [],
    resource,
    instrumentationScope: scope,
    droppedAttributesCount: 0,
    droppedEventsCount: 0,
    droppedLinksCount: 0,
  };
  return { record, prevented, projectId };
}

export function sanitizeLog(log: ReadableLogRecord, resource: Resource) {
  const prevented: PreventedReason[] = [];
  let body = log.body;
  if (typeof body !== "string" || !codes.includes(body) || holdsToken(body)) {
    body = "telemetry.prevented";
    prevented.push("log_body");
  }
  const { attributes, projectId } = cleanAttributes(log.attributes, resource, prevented);
  const record: ReadableLogRecord = {
    hrTime: time(log.hrTime),
    hrTimeObserved: time(log.hrTimeObserved),
    ...(log.spanContext && { spanContext: cleanContext(log.spanContext) }),
    ...(log.severityText &&
      ["DEBUG", "INFO", "WARN", "ERROR"].includes(log.severityText) && { severityText: log.severityText }),
    ...(log.severityNumber !== undefined &&
      Number.isInteger(log.severityNumber) &&
      log.severityNumber >= 0 &&
      log.severityNumber <= 24 && { severityNumber: log.severityNumber }),
    body,
    attributes,
    resource,
    instrumentationScope: scope,
    droppedAttributesCount: 0,
  };
  return { record, prevented, projectId };
}
