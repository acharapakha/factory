---
id: ADR-0019
feature: instance-tenant
version: 1
status: accepted
date: 2026-12-22
repos: [factory]
supersedes: null
superseded_by: null
related: [ADR-0018, ADR-0009, ADR-0016, ADR-0020]
knowledge_links: []
---

# ADR-0019: Content with no project lives in the reserved tenant `_instance`; global tables are content-free

Source: the factory architecture review — final design for area A8 (§3.7, §4.3), area A4 (§3.1) and the review verdict.

## Context

Most data belongs to a project and is protected by row-level security (ADR-0018). Some data belongs to the factory instance as a whole:

- release pointers, promotions, revocations and recovery plans;
- owner citations behind machine-scope and user-layer decisions;
- the user settings layer, which must be the same on every host;
- the mirrored machine settings layer;
- secret incidents found at machine scope.

Some of this is content (verbatim text). Global tables have no project key and so get no RLS. Content placed there would escape the protection that every other piece of content has.

## Decision

Split machine-scope storage by whether it holds content.

- **Global tables hold no content.** Only IDs, counts, digests, closed enums, refs and timestamps. In v1 these are `factory_ledger`, `outbox_machine`, `privileged_grants`, `command_receipts_machine`, `source_events` and `recovery_plans`.
  - `source_events` stores a digest of the source event key, not the key.
  - `privileged_grants` stores a digest of the value, not the value.
  - `command_receipts_machine` stores the normalized input digest, not the input.
  - The schema registry allowlists no `text` or `jsonb` column on any global table in v1.
- **Content goes in `_instance`.** `_instance` is an ordinary project row with a fixed reserved ID and `kind = instance`. It uses the same RLS, keys and views as any tenant. It holds:
  - verbatim owner citations for user-layer and machine-scope decisions;
  - the values of the `user` settings layer;
  - the mirrored machine layers, as revisioned rows;
  - machine-scope secret incidents, as a `secret-incident` item.
- **Access.** Only principals with the owner grant on `_instance` can open it. No agent session token is issued for it in v1, and no agent role is bound to its items.
- **User settings layer.** The `user` layer lives in Postgres under `_instance`, so a user-wide ceiling such as global parallelism is the same on every host. A local user file becomes an optional import through the same write command, with the same gates as any other write. Agents have no write path to it.
- **Machine settings layer.** It stays a host file. On change, the host writes a new revision in `_instance` and updates the machine's layer revision and hash. Each run records the pair `(snapshot_revision, machine_layer_revision)` in its session assembly.

## Alternatives considered

- **New global tables for owner citations and the user layer.** Proposed by one panel member. Rejected: a verbatim citation and a settings value are content, and global tables must be content-free. Content in a global table would sit outside RLS, labels and quarantine.
- **The user layer as a file on each host.** Rejected: two hosts with different files would disagree on user-wide ceilings. The file survives only as an import path.
- **Keying settings snapshots per machine.** This was the fallback if policy keys could be machine-scoped. The settings design makes policy keys non-machine-settable instead, so snapshots stay keyed per project (planned ADR `settings-layers`).

## Consequences

- Machine-scope content gets the same protection as project content: RLS, labels, views and quarantine, with no special case.
- A global record can say that something happened (a digest, a ref, a count) without revealing what it was.
- Owner tooling must open `_instance` explicitly to read citations or user-layer values.
- Adding a text column to a global table needs an explicit registry entry with a reason, which review will see.

## Seam or foundational

Foundational. The tenant model and the content-free rule underlie isolation, settings and release records.

## How it's enforced and tested

- Isolation test I-12: a schema check compares every global table against the registry and rejects any `text` or `jsonb` column not allowlisted.
- The startup self-check verifies that global tables match the registry before a service serves.
- `_instance` is covered by the same isolation suite as any project (ADR-0018).
- A release spanning projects keeps per-project impact records in each tenant, and its global summary carries no project content (workflow compatibility suite: interrupting the global pointer transaction and the per-project fan-out separately).
