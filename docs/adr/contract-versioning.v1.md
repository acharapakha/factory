---
id: ADR-0011
feature: contract-versioning
version: 1
status: accepted
date: 2026-12-22
repos: [factory]
supersedes: null
superseded_by: null
related: [ADR-0010, ADR-0016, ADR-0017, ADR-0006]
knowledge_links: []
---

# ADR-0011: Semantic versioning with explicit major triggers, a consumer inventory and pure historical readers

Source: the factory architecture review — final design for area A5 (§8, §10) and the review verdict.

## Context

Factory work can wait for days: a sleeping workflow, a pending approval, a resumable MCP session. A recent absence of calls does not prove a consumer is gone. Old records (approvals, ballots, evidence) must stay readable, with their original meaning, for as long as they are retained. A structural schema diff cannot prove semantic compatibility.

## Decision

**Compatibility rules.** Every public contract family, event, tool catalogue, activity contract, Update, pack schema and historical representation has a semantic version and an immutable schema identity.

| Change                                                                                            | Handling                                                                    |
| ------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------- |
| Clarification, identical behaviour                                                                | Patch                                                                       |
| Additive optional capability, proven old-reader and old-writer compatible                         | Minor                                                                       |
| Removed or renamed field, new required input, tightened input, changed units or default semantics | Major                                                                       |
| New output enum member or union variant                                                           | Major, unless the contract already defines and tests unknown-value handling |
| Changed authority, identity, approval meaning, ordering, delivery or completion semantics         | Major, or a separately negotiated capability that keeps the old behaviour   |
| Equivalent internal replacement                                                                   | Serving-build change plus conformance evidence                              |

- Compatibility is tested **in both directions**: old producer to new consumer, and new producer to old consumer.
- Representation is negotiated before data is sent. Never send an unsupported field and hope it is ignored.
- Public API path major, event subscription major and MCP catalogue major are recorded independently. An item manifest pins the majors it consumes; a session assembly records its exact tool definitions.

**Support window.** The public service supports the current and previous major by default (`contracts.supported_majors: 2`). An older interactive client gets `client_too_old` with the minimum supported major and an upgrade hint. A live workflow, accepted command, connector retry or MCP session keeps its recorded contract semantics until it drains or has a recorded, compatible migration.

**Consumer inventory.** Release preflight consumes a compatibility report over clients and subscriptions, live and waiting workflows with their pinned manifests, accepted commands, outbox records, pending approvals and retries, live MCP sessions, and retained records and histories. **A missing or stale inventory source blocks destructive retirement.**

**Introducing a new major** (3, while 1 and 2 are served): deploy readers before writers; add tested internal adapters for live major-1 consumers; promote; serve 3 and 2 publicly; drain or migrate major-1 consumers; remove live major 1 only when the live-consumer check passes. If an adapter cannot preserve semantics, defer the change or park the item with `MIGRATION_REQUIRED`. An adapter never invents a missing authority input.

**Historical readers.** A reader is a versioned **pure conversion** with immutable golden fixtures. It preserves: absent versus unknown versus denied versus expired; dissent, ballot attribution and rationale; an approval's actor, step scopes, target, audience, digest, validity, conditions and invocation limit; monetary units; delivery acknowledgement versus resolution; source labels. If an old record cannot express a current field, the reader reports the limitation. **Displaying an old approval never makes it executable again.** Readers run after quarantine and redaction; no fixture keeps a real secret.

## Alternatives considered

- **An elapsed-time deprecation window with per-client minimum versions** (the earlier illustrative scenario). Replaced: time does not prove a waiting workflow or session has drained. Retirement now needs evidence for three obligations: the public window, drained or migrated live consumers, and readers for retained data.
- **Structural diff as the compatibility gate.** Rejected as sufficient on its own: an additive field can still break a strict consumer, and a new enum value or changed meaning passes a diff. Kept as one gate beside semantic fixtures.
- **A third live worker build for compatibility.** Not needed: compatibility handlers coexist in the current build; a change that truly needs a third build is blocked by the two-build limit (ADR-0016).

## Consequences

- Breaking changes cost a major, adapters and an inventory check. Most changes should be additive and negotiated.
- Rollback restores a serving implementation; it does not rewrite event history or undo committed migrations (ADR-0017).
- Historical data stays interpretable indefinitely, at the cost of keeping reader code and fixtures.
- Raising the support window requires the implementations and test matrix for it; lowering it runs the same retirement preflight as a major change. A project cannot shrink another project's window.

## Seam or foundational

**Foundational:** compatibility rules, inventory, the major procedure and historical readers. The support-window size is a setting (`contracts.supported_majors`, default `2`); historical readability, command identity and fencing have no disable switch.

## How it's enforced and tested

The `contracts` CI job runs these gates:

- **HTTP compatibility** with `oasdiff` against supported baselines.
- **Event, tool and internal compatibility:** directional schema checks plus old-producer/new-consumer and new-producer/old-consumer fixtures.
- **Behavioural compatibility:** identity normalization, authority, error semantics, ordering, approval binding, completion predicates.
- **Historical fixtures:** originals validate against their declared schemas; readers' outputs match golden views.
- **Workflow histories:** representative histories replay on every eligible worker build and migration path.
- **Retirement:** the consumer report accounts for every affected major, including live work and retained data.
- Negative fixtures (removed field, new required input, changed enum meaning, old approval widened by conversion, discarded dissent) each fail their own check in isolation, then the combined gate.
- Acceptance: renaming a field and adding a required API field fails same-major CI; a major-1 subscriber still gets a valid major-1 projection; an existing MCP session keeps its pinned catalogue.
