---
id: ADR-0010
feature: contract-authoring
version: 1
status: accepted
date: 2026-12-22
repos: [factory]
supersedes: null
superseded_by: null
related: [ADR-0011, ADR-0001, ADR-0002, ADR-0004, ADR-0012, ADR-0013]
knowledge_links: []
---

# ADR-0010: Author JSON Schema 2020-12 directly; one declaration per shape, shared wire conventions

Source: the factory architecture review — final design for area A5 (§2–3) and the review verdict.

## Context

Clients (CLI, web, iOS), features, Temporal workers, MCP tools and connectors evolve independently. They need one testable account of what crosses each boundary. Without one, the same business shape gets copied into each transport description and drifts. Identity, labels, errors and scope must also mean the same thing on HTTP, MCP, events and internal activities.

## Decision

**Authoring.**

- Author **JSON Schema 2020-12 directly**. OpenAPI 3.1 and AsyncAPI 3 reference the shared schemas; they do not redefine them.
- Generated types, validators, serializers, the tool catalogue and typed Temporal references are **derived artifacts**.
- **One schema, one authoritative declaration.** A tool input, event payload or activity result refers to it by an immutable schema ID.

**The `contracts` unit.**

- Holds wire schemas; activity, child-workflow, signal and Update declarations; generated types; pure validators; historical readers; compatibility fixtures.
- Depends only on `kernel` value types and approved pure schema primitives.
- No network, persistence, Temporal client, connector, authority decision, routing or workflow execution. It describes a shape; the owning feature implements the behaviour.

**Declaration metadata.** Every exported operation, tool, activity, child workflow, signal and Update declares, machine-readably: `id` (`family.operation.vN`), `kind`, execution location, owner, `callers`, input and output schema IDs, identity rule, authority and evidence. Public operations also declare actor kinds and scopes. A caller declaration grants no runtime authority.

**Common wire conventions.**

- Closed input objects, explicit discriminators, opaque string IDs, durations with units, UTC instants, money as exact decimal strings with a unit.
- Shared value types: `ActorRef`, `Scope`, `MachineScope`, `LogicalTurn`, `RequestIdentity`, `Fence`, `Labels`, `Ref`, `Content<T>`, `Causation`.
- `ActorRef`, project, generation, labels, approvals and permissions come from authenticated context, never from an ordinary payload.
- Project scope is mandatory on project records, including nested references. An opaque ID grants no access. Machine operations use a distinct `MachineScope`, which never resolves project content.
- **Every contract that carries content uses `Content<T>`** (value or `Ref`, `labels`, `provenanceRef`, `disclosureScopeRef`, optional `released`). This covers errors with user data, artifacts, tool arguments and results, events, messages, approvals and exports. No conversion, validation or summary clears labels (ADR-0012).
- Content-moving operations declare possible `reach` and shipping classification (ADR-0013). Unknown consequences fail closed.
- **One error vocabulary** (`Problem {code, retryable, correlationId, …}`) mapped to HTTP status codes, structured MCP tool errors and typed internal alternatives. `attempt_superseded` is the single wire error for a stale fence on every surface. The authentication and version-negotiation subset stays decodable without current business schemas, so an old client can read `client_too_old`.

## Alternatives considered

- **TypeSpec as the authoring language, emitting OpenAPI and JSON Schema, with hand-written AsyncAPI.** Rejected for v1: emitter coverage was unverified, AsyncAPI would still be hand-written (a drift risk), and it adds a toolchain the least-change rule does not justify. Kept as a later authoring connector, allowed only if it reproduces the same published artifacts and passes the same checks.
- **Per-transport shapes** (each of HTTP, MCP and events describing its own payloads). Rejected: duplicated shapes drift, and labels or identity can be lost between copies.
- **Caller-supplied actor, project or labels in payloads.** Rejected: an ordinary payload must not be able to claim authority or downgrade a label.

## Consequences

- One change to a schema updates every surface through generation; a stale generated artifact fails CI.
- Each feature's public surface is fully described by declarations that the boundary checks can join with charters (ADR-0001, ADR-0002).
- Schema authors must restrict themselves to constructs that survive every generator. The exact subset is set by a round-trip fixture (below).
- Behaviour stays with features; `contracts` cannot grow logic.

## Seam or foundational

- **Foundational:** the direct-schema style, one-declaration rule, `Content<T>`, label and reach fields, scope rules and the error vocabulary.
- **Seam:** the authoring tool. Default: direct JSON Schema. Alternative: a TypeSpec authoring connector, swapped in only after it reproduces identical published artifacts and checks.

## How it's enforced and tested

The `contracts` CI job runs on every declaration, generator, reader, consumer or implementation change, with synthetic fixtures and no deployment credentials:

- **Schema validity:** every `$ref`, schema ID, OpenAPI operation and AsyncAPI message resolves; duplicate authoritative definitions fail.
- **Generated-code freshness:** regenerate with pinned tooling; any diff fails.
- **Call graph:** owner, execution location, `calls:`, `receives:` and literal references match declarations; duplicate names, dynamically built activity names and arbitrary payload dispatch fail (shared with ADR-0002).
- **Client boundary:** CLI, web and iOS import only generated public SDKs and public schema exports.
- **MCP catalogue and effect declarations:** every tool and effect class carries its schema, scope, identity, label and reach metadata.
- Negative fixtures include label loss during conversion and a cross-project reference; each runs against its own check in isolation.
- **UNVERIFIED:** that the chosen generators preserve tagged unions, nullable versus absent fields, references and closed inputs across OpenAPI, AsyncAPI, SDKs and validators. Settled by a shared schema fixture round-tripped through HTTP, MCP and events with real clients; if it fails, restrict the published schema subset or replace the generator.
