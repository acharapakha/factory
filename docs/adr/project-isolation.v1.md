---
id: ADR-0018
feature: project-isolation
version: 1
status: accepted
date: 2026-12-22
repos: [factory]
supersedes: null
superseded_by: null
related: [ADR-0019, ADR-0008, ADR-0005, ADR-0020, ADR-0002]
knowledge_links: []
---

# ADR-0018: Project scope is enforced at every layer, fail-closed

Source: the factory architecture review — final design for area A8 (§3, §8) and the review verdict.

## Context

One factory instance serves several projects, some private. A bug in one layer must not leak one project's data, existence or workflows to another. Different projects often reuse the same local names (item keys, event IDs, file names), so name collisions must not cross scopes either.

## Decision

Every layer enforces project scope on its own. Each fails closed: an unscoped request sees nothing.

- **Postgres keys.** Every tenant table has `project_id NOT NULL`, a primary key prefixed by `project_id`, and composite foreign keys `(project_id, other_id)`. A cross-project reference cannot be stored.
- **Row-level security.** Every tenant table has `ENABLE` and `FORCE ROW LEVEL SECURITY` with one `project_scope` policy on `app.project_id`. `NULLIF` turns an unset scope into zero rows, not an error. Scope is set only with `SET LOCAL` inside a transaction, so a pooled connection never keeps it.
- **Roles.** No role has `BYPASSRLS`. The application role owns nothing, has no `DELETE` except on published outbox rows, and is a member of no other factory role. The audited admin path writes an audit row first, then runs per project under RLS; no agent identity gets it.
- **Startup self-check.** Every service checks its role, the RLS flags and the global-table registry, and refuses to start on any failure.
- **Typed data access.** `platform-db` exposes `withProjectTx` and `withMachineTx`. A query plugin adds and checks `project_id` on every statement and throws on a mismatch. Per-feature generated types make a query on an undeclared table fail to compile. No raw SQL outside `platform-db`.
- **Temporal.** One namespace per project by default (`temporal.namespace_mode: per_project`). No external principal reaches Temporal: the API holds no Temporal client, client commands go through a command receipt and an outbox `dispatch` row, and client reads come from Postgres projections. An unknown target and a forbidden one return the same `not_found`.
- **NATS.** One account per project. Subjects are `wake.<aggregate>.<type>`, and payloads carry identifiers only. Sandboxes and runners get no NATS credentials. Client event streams are served from Postgres after authorization, not forwarded from NATS.
- **Files.** One filesystem root per project, with a harness home per assignment inside it (ADR-0008). Every artifact path is resolved with `realpath` and rejected if outside the project root.
- **Agent sessions.** A session token names exactly one project, assignment, run and fence generation. A request for another project's object returns `not_found`, never a hint such as "1 hidden result".
- **Global tables** have no `project_id` and hold no content (ADR-0019).

## Alternatives considered

- **A shared Temporal namespace** (`temporal.namespace_mode: shared`): one namespace, project-prefixed workflow IDs, a `ProjectId` search attribute and per-project task queues. Kept as the configured alternative, not the default. One namespace per project gives a harder boundary; both modes must pass the same isolation tests.
- **A role with `BYPASSRLS` for operators.** Rejected: the audited admin path covers operator needs under RLS.
- **Harness home per project and provider.** Rejected: a validator or reviewer of the same provider could read the lead's transcripts. Per run is the recorded alternative; it implies fresh sessions rebuilt from the ledger.
- **Relying on RLS alone.** Rejected: the query plugin, compile-time types and composite keys make a scope bug loud in tests instead of silent in production.

## Consequences

- The worker runs one Temporal worker per active project namespace.
- Cross-project operator work is slower, because it goes through the audited path one project at a time.

## Seam or foundational

- **Foundational:** isolation at every layer, the roles, the fail-closed rules and the isolation suite as acceptance.
- **Seam:** the Temporal namespace mode. Default `per_project`; switch to `shared` with `temporal.namespace_mode`. Both modes must pass the same tests.

## How it's enforced and tested

The isolation suite I-01 … I-21 lives in `testkit` and runs in a required CI job, `isolation`. It runs when data access, activity or API zones, migrations, the bus or Temporal modules change, and always on `main`. Every test reuses the same local identifiers in two projects. Highlights:

- I-01: an undeclared table or a query outside `withProjectTx` does not compile.
- I-02 to I-05: raw SQL without scope returns zero rows; the role flags hold; a pooled connection keeps no scope; a composite key rejects a cross-project reference.
- I-06 and I-16: command and read paths for another project's workflow return the same `not_found` as a missing ID, in both namespace modes.
- I-07 to I-11, I-13a/b, I-17, I-18: NATS, paths, transcripts, homes, search, ingress and MCP arguments stay inside their project or assignment.
- I-12: global tables are content-free.
- I-14: telemetry carries the project ID and no content (ADR-0020).
- UNVERIFIED: that `SET LOCAL` with `NULLIF` fails closed under a small pool over 10,000 interleaved transactions, and that no API path discloses existence in either mode. Settled by those two stress tests in the pre-build spikes.
