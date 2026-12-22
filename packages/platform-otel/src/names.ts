// The closed vocabularies: span operation names, log event codes, metric names and their labels. Factory
// code can name nothing else, so no free text reaches a span name, a log body or a metric.

import type { KnownProblemCode, ProjectId } from "@acharapakha/factory-contracts";

export const SPAN_OPERATION_NAMES = [
  "api.http.request",
  "api.mcp.tool",
  "outbox.relay",
  "bus.wake.publish",
  "bus.wake.handle",
  "session.turn",
  "session.provision",
  "container.op",
  "attach.open",
  "attach.close",
  "remediation.telemetry",
] as const;
export type SpanOperationName = (typeof SPAN_OPERATION_NAMES)[number];

export const LOG_EVENT_CODES = [
  "service.started",
  "service.stopping",
  "telemetry.degraded",
  "telemetry.recovered",
  "telemetry.prevented",
  "telemetry.dropped",
  "outbox.dispatched",
  "outbox.dead",
  "attach.grant_issued",
  "attach.grant_failed",
  "attach.grant_expired",
  "attach.opened",
  "attach.closed",
  "session.turn_completed",
  "session.turn_failed",
  "remediation.telemetry_recorded",
] as const;
export type LogEventCode = (typeof LOG_EVENT_CODES)[number];

/** The error codes telemetry may carry, as `error.type`: the contract's problem codes. */
export type TelemetryErrorCode = KnownProblemCode;

/** The project a metric belongs to, or `machine` for machine-scoped work. */
export type MetricProject = ProjectId | "machine";

export type TelemetrySignal = "span" | "metric" | "log";

/** Why a part of a record was stripped or replaced before export. */
export const PREVENTED_REASONS = [
  "span_name",
  "attribute",
  "event",
  "status_description",
  "link_attribute",
  "log_body",
  "exact_match",
  "scan_finding",
] as const;
export type PreventedReason = (typeof PREVENTED_REASONS)[number];

/** Why a whole record was dropped. */
export const DROPPED_REASONS = [
  "collector_degraded",
  "scan_error_drop",
  "export_failed",
  "invalid_metric",
  "scan_finding",
] as const;
export type DroppedReason = (typeof DROPPED_REASONS)[number];

/** The labels of each named metric. Per-execution identities stay on traces and logs. */
export interface MetricAttrsMap {
  readonly "gen_ai.client.token.usage": {
    readonly projectId: MetricProject;
    readonly providerName: GenAiProviderName;
    readonly requestModel: string;
    readonly tokenType: "input" | "output";
  };
  readonly "gen_ai.client.operation.duration": {
    readonly projectId: MetricProject;
    readonly providerName: GenAiProviderName;
    readonly operationName: GenAiOperationName;
    readonly requestModel: string;
  };
  readonly "factory.telemetry.prevented": {
    readonly projectId: MetricProject;
    readonly signal: "span" | "log";
    readonly reason: PreventedReason;
  };
  readonly "factory.telemetry.dropped": {
    readonly projectId: MetricProject;
    readonly signal: TelemetrySignal;
    readonly reason: DroppedReason;
  };
  readonly "factory.outbox.lag_seconds": { readonly projectId: MetricProject; readonly kind: "wake" | "dispatch" };
  readonly "factory.outbox.dead": { readonly projectId: MetricProject; readonly kind: "wake" | "dispatch" };
  readonly "factory.journal.depth": { readonly projectId: MetricProject };
  readonly "factory.evidence.outcomes": { readonly projectId: MetricProject; readonly outcome: EvidenceOutcome };
  readonly "factory.labels.items": {
    readonly projectId: MetricProject;
    readonly class: "U" | "U_S" | "U_S_E";
    readonly cause: string;
  };
  readonly "factory.fence.rejections": {
    readonly projectId: MetricProject;
    readonly site: "gateway" | "messaging" | "commit";
  };
  readonly "factory.recovery.duration_seconds": { readonly projectId: MetricProject };
  readonly "factory.reconcile.divergences": { readonly projectId: MetricProject; readonly check: string };
  readonly "factory.quota.freshness": { readonly projectId: "machine"; readonly providerAccountRef: string };
  readonly "factory.approvals.voided": {
    readonly projectId: MetricProject;
    readonly cause: "ci_red_rework" | "scope_changed" | "expired";
  };
}
export type MetricName = keyof MetricAttrsMap;

export type MetricKind = "counter" | "histogram" | "up_down_counter" | "gauge";

/** Each named metric's instrument. */
export const METRICS: { readonly [M in MetricName]: MetricKind } = {
  "gen_ai.client.token.usage": "histogram",
  "gen_ai.client.operation.duration": "histogram",
  "factory.telemetry.prevented": "counter",
  "factory.telemetry.dropped": "counter",
  "factory.outbox.lag_seconds": "histogram",
  "factory.outbox.dead": "counter",
  "factory.journal.depth": "up_down_counter",
  "factory.evidence.outcomes": "counter",
  "factory.labels.items": "counter",
  "factory.fence.rejections": "counter",
  "factory.recovery.duration_seconds": "histogram",
  "factory.reconcile.divergences": "counter",
  "factory.quota.freshness": "gauge",
  "factory.approvals.voided": "counter",
};

export const GEN_AI_OPERATION_NAMES = ["invoke_agent", "chat", "execute_tool"] as const;
export type GenAiOperationName = (typeof GEN_AI_OPERATION_NAMES)[number];

/** Provider identifiers accepted by the telemetry API. */
export const GEN_AI_PROVIDER_NAMES = ["anthropic", "openai", "google.gemini", "local"] as const;
export type GenAiProviderName = (typeof GEN_AI_PROVIDER_NAMES)[number];

export const GEN_AI_AGENT_NAMES = ["lead", "researcher", "architect", "validator", "communicator"] as const;
export type GenAiAgentName = (typeof GEN_AI_AGENT_NAMES)[number];

export const EVIDENCE_OUTCOMES = ["committed", "buffered", "conflict", "rejected", "unavailable"] as const;
export type EvidenceOutcome = (typeof EVIDENCE_OUTCOMES)[number];
