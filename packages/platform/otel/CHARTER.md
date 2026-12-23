---
kind: platform
name: otel
purpose: Export content-free OpenTelemetry traces, metrics and structured logs.
imports: [kernel, contracts, platform-scan]
external:
  - {
      name: "@opentelemetry/api",
      verdict: direct,
      reason: "active spans, trace context, logger registration and severities",
    }
  - {
      name: "@opentelemetry/context-async-hooks",
      verdict: direct,
      reason: "keeps the active span over asynchronous calls",
    }
  - { name: "@opentelemetry/core", verdict: direct, reason: "export result codes" }
  - { name: "@opentelemetry/resources", verdict: direct, reason: "explicit service resource" }
  - { name: "@opentelemetry/sdk-trace", verdict: direct, reason: "tracer and span processor" }
  - { name: "@opentelemetry/sdk-logs", verdict: direct, reason: "log record processor" }
  - { name: "@opentelemetry/sdk-metrics", verdict: direct, reason: "instruments and delta collection" }
  - { name: "@opentelemetry/exporter-trace-otlp-http", verdict: direct, reason: "OTLP trace transport" }
  - { name: "@opentelemetry/exporter-logs-otlp-http", verdict: direct, reason: "OTLP log transport" }
  - { name: "@opentelemetry/exporter-metrics-otlp-http", verdict: direct, reason: "OTLP metric transport" }
---

# platform-otel (platform)

Exports service and project identities, closed operation and event codes, GenAI metadata and named measurements. Never captures content.

## Boundary

- **Owns** telemetry configuration, instrument and attribute vocabularies, record filtering, trace context propagation, independent exporters and the record of an escaped telemetry copy.
- **Callers own** business instrumentation, the scanner instance, token lifetime, incident handling, backend deletion and log rotation.
- Imports the kernel, contract validators, platform scanner and modular OpenTelemetry packages.

## Interface

- `initTelemetry(config)` checks the literal false capture setting, service identity, limits and destinations, then returns a handle with `forceFlush()` and `shutdown()`. Local defaults send traces over OTLP/HTTP and sanitized JSON logs to stdout. Explicit destinations take precedence over per-signal endpoint variables.
- Only the three `OTEL_EXPORTER_OTLP_<signal>_ENDPOINT` variables are ours. Collectors are reached directly, without a proxy. One with a certificate authority of its own needs `NODE_EXTRA_CA_CERTS`. The certificate variables of OpenTelemetry have no effect, and there is no setting for a client certificate.
- `withSpan`, `withGenAiSpan`, `metric` and `log` accept typed metadata. Spans and logs from SDK instrumentation go through the same processors. Only active catalogue names can identify tools. The published catalogue is currently empty.
- `injectTraceContext` and `extractTraceContext` carry only a validated traceparent.
- `registerExactRedactionToken(handleId, token)` keeps a local copy until the returned function releases it. Invalid or duplicate registrations throw.
- `buildTelemetryRemediationRecord` records verified actions, residual copies and disclosure requirements. Only a callback returning true confirms success. Dates use the contract UTC format.

## State

One provider set per process. Each signal has its own bounded queue and exporter machine in `machines/telemetry_export.machine.json`. Consecutive failures stop exports until a timed probe succeeds. Timed-out scans retain their concurrency slots until they settle. No records are persisted.
