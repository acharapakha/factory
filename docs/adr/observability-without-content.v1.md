---
id: ADR-0020
feature: observability-without-content
version: 1
status: accepted
date: 2026-12-22
repos: [factory]
supersedes: null
superseded_by: null
related: [ADR-0018, ADR-0019, ADR-0012]
knowledge_links: []
---

# ADR-0020: Telemetry carries identities on every signal and never carries content

Source: the factory architecture review — final design for area A8 (§1, §9) and the review verdict.

## Context

The factory runs long, recoverable workflows across agents, providers and projects. Operators need traces, logs and metrics to see what happened. But telemetry backends sit outside row-level security, labels and quarantine. Prompts, messages and files can hold private or secret content, and anything exported to telemetry is hard to delete.

## Decision

- **Telemetry is diagnostics only.** It is never evidence and never content. Evidence lives in the Postgres ledger, under RLS and labels.
- **Identities on every span, log and metric** (OpenTelemetry):
  - always: `factory.project_id` (`machine` for global work) and `factory.serving_build`;
  - item context: `factory.item_id`, `factory.stage_traversal_id`, `factory.assignment_id`;
  - run context: `factory.run_id`, `factory.attempt_id`, `factory.attempt_generation`, `factory.logical_turn_seq`;
  - effects: `factory.operation_key`, `factory.step_id`; evidence writes: `factory.evidence_id`, `factory.evidence_outcome`;
  - messages: `factory.request_id`; commands: `factory.command_id`;
  - Temporal: `temporal.workflow_id`, `temporal.run_id`, `temporal.activity_id` through the Temporal interceptors;
  - session: `factory.item_manifest_id`, `factory.assembly_digest`;
  - where content was handled: `factory.label_u`, `factory.label_s` (flags only);
  - provider turns: the GenAI conventions for system, model and token counts.
- **Trace context propagates** through Temporal, NATS headers, the outbox `dispatch` row, the gateway and MCP calls.
- **No content.** `observability.capture_content` is `false` and is a hard floor: no settings layer can turn it on. Prompt and completion bodies, message bodies, tool arguments and file contents never become span attributes or log fields.
- **Structured logs.** Any free-text field passes through `platform-scan` redaction before export.
- **Named metrics**, among them recovery duration, outbox lag and dead rows per kind, journal depth, evidence outcomes, reconciler divergences, quota freshness, label counts per class and cause, approvals voided by CI-red rework, and fence rejections per site.
- **Quarantine for telemetry.** Since telemetry holds no content, a secret there can only come from a redaction miss. On detection: record the affected trace IDs and log streams; let traces expire at `observability.trace_retention` (7 days by default) or delete them sooner if the backend allows; rotate and purge log streams. The incident record discloses any copy that stays unremediated.

## Alternatives considered

- **A floor only for sessions labelled sensitive.** An earlier draft worded the floor as "not overridable for any session labelled S". The final design states it for every session: telemetry backends have no RLS, labels or quarantine, and untrusted or unlabelled content can still be private.
- **Using traces as evidence of what happened.** Rejected: each responsibility has one authority. Temporal history decides what runs next, and the Postgres ledger holds evidence. Traces may be sampled, lost or expired.
- **Relying on redaction alone.** Rejected as the main control: redaction is a backstop for free-text log fields. The primary rule is that content fields are never emitted.

## Consequences

- Debugging a content problem means following IDs from a trace into the ledger, under the caller's project scope.
- Cross-project dashboards see identifiers and counts, not work content.
- The identity attributes make it possible to tie any span to a project, run, attempt and build, which the isolation and recovery tests rely on.

## Seam or foundational

Foundational: identities on every signal and no content in telemetry. The telemetry backend and the retention value are configuration.

## How it's enforced and tested

- Isolation test I-14: exported spans and logs carry `factory.project_id` and nothing from the content denylist. It runs in the required `isolation` CI job (ADR-0018).
- `observability.capture_content` is validated as a non-overridable floor in the settings catalogue.
- UNVERIFIED: whether the local trace backend can delete a trace by ID before it expires. Settled by checking its API or storage. If it cannot, the copy is recorded with its expiry date in the incident.
