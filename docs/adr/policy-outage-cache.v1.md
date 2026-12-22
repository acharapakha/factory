---
id: ADR-0030
feature: policy-outage-cache
version: 1
status: accepted
date: 2026-12-22
repos: [factory]
supersedes: null
superseded_by: null
related: [ADR-0009, ADR-0005, ADR-0012, ADR-0022, ADR-0025, ADR-0028, ADR-0032]
knowledge_links: []
---

# ADR-0030: During a policy-store outage the gateway admits only `outage_safe` tools under its last confirmed policy, provisionally, for at most twice `policy.cache_max_age`

Source: architecture review, 2026-12.

## Context

The gateway reads the current policy version on every agent call. The policy store is Postgres. If Postgres goes down mid-turn, denying every call also denies `record_evidence`, so nothing is ever journalled and the evidence an agent gathers is lost. Using a cached policy for everything would let a stale or loosened rule act. The review found the outage rule restated in several places, with one copy contradicting the current rule. This ADR is the only statement of it; every other ADR cites it.

## Decision

**While the store is reachable.** The gateway reads the current `policyVersion` on every call and evaluates against the compiled snapshot for that version, never the hash in a token. Compiled snapshots are cached by version, refreshed on `settings.snapshot_activated.v1`, and polled every `policy.cache_max_age` to cover a missed event. The cache saves compilation, not the version read. Apply points are ADR-0009's.

**While the store is unreachable.** The cached snapshot becomes the authority under four rules:

| Rule                          | Statement                                                                                                                                                                                                                                                                  |
| ----------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1. Only during an outage      | The cache is the authority only while the version read fails. It holds the snapshot of the last version the gateway confirmed                                                                                                                                              |
| 2. A declared closed list     | A tool is admitted only if the catalogue marks it `outage_safe` (ADR-0028). The flag requires: `reach` is `local`; no cell of the decision matrices can ask for an approval; it proposes and dispatches no effect; it returns no stored content; it needs no database read |
| 3. No label can change        | A call whose result could change the context's labels is denied, because its label event cannot commit (ADR-0012). Rule 2's "no stored content" makes this hold by construction                                                                                            |
| 4. Provisional until ingested | Nothing admitted is durable. Each journal record carries its fence `(runId, attemptId, generation)` and the `policyVersion` it was admitted under. At ingest the entry is admitted again under the live fence and the current policy                                       |

- **In v1**, only `record_evidence` is `outage_safe: true` (outcome `buffered`), as the catalogue states (ADR-0028). Rule 2 would also admit a read-only tool answered entirely from the run's own state, with no stored content and no database read, but v1 catalogues none. Every other tool is `false`.
- **Everything else** gets `POLICY_STORE_UNAVAILABLE`: any `reach` above `local`, anything needing an approval, any effect proposal or dispatch, staging a message, and every read of stored content.
- **The cap.** Past `2 × policy.cache_max_age` since the last confirmed version read, every call is denied.
- **Ingest.** The `recovery.ingestJournal.v1` activity, through `platform-db`'s `journal.ingest` (ADR-0032), re-runs `assertFence` and the policy check per entry. A stale fence gives `rejected{attempt_superseded}`; a policy tightened meanwhile gives `rejected{rule}`. A rejection is final, recorded, and never committed. The journal's write protocol, bound and ingest triggers are ADR-0032's.
- **The fence.** `run_fences` is in the same store, so the gateway checks the last generation it confirmed. No attempt can start during the outage, because `session.fenceAttempt.v1` is a transaction (ADR-0005); a bump committed just before is caught by rule 4.

**Why the freshness rule still holds.** While the store is reachable nothing changed. During the outage no tightening can commit. A tightening committed just before, and not yet read, is caught at ingest before anything becomes durable. The cache never loosens: it only repeats a decision the last confirmed version allowed, for tools that reach nothing outside the run.

**The key.** `policy.cache_max_age`: finite duration, default `30s`, `merge: min`, `max_layer: user`, `widen_gate: t3` (raising it lengthens the outage window), not machine-settable (ADR-0025). Lowering it applies `immediate`; raising it is a policy loosening, so it is queued to `next_session` like every other (ADR-0009), and a running session keeps its pinned, shorter value. It is raised only at its `user` ceiling under its own `widen_gate` (ADR-0026), not through a project delta.

## Alternatives considered

- **Deny every call during an outage.** Rejected: `record_evidence` is denied too, so the evidence journal is never reached.
- **The cache as authority for all read-only local tools.** Rejected: a tool that reads stored content can change labels whose event cannot commit. Only a declared closed list is admitted.
- **An unbounded cache.** Rejected: a long outage would run on an old version indefinitely.
- **Treating admitted entries as durable at once.** Rejected: a tightening committed just before the outage would be missed.
- **Each consumer restating the rule.** Rejected: copies drift; one had already contradicted the current rule.

## Consequences

- During a v1 outage an agent can record evidence and nothing else. Its results come back `buffered`.
- A buffered entry can still be rejected at ingest. The agent's result was provisional; the rejection is recorded.
- A turn cannot commit while the store is down; it retries under the same logical turn (ADR-0022).
- Every new catalogue tool must state `outage_safe`; the default is `false`.

## Seam or foundational

Foundational: the four rules, the deny-all cap and re-admission at ingest. Seams: `policy.cache_max_age` (default `30s`) and the `outage_safe` list in the catalogue. Whether a run's turn continues during the outage is the separate setting `run.on_backbone_unavailable` (default `continue_turn`), not decided here.

## How it's enforced and tested

- Raising `policy.cache_max_age` while a session runs: the running session keeps its pinned value; a new session gets the raised one.
- Postgres-restart test under `continue_turn`: `record_evidence` journals as `buffered`; a message send and a stored-content read get `POLICY_STORE_UNAVAILABLE`; past `2 × policy.cache_max_age` every call is denied.
- A tightening committed before the outage and not yet read by this gateway: the buffered entry it forbids ends `rejected{rule}` at ingest.
- A fence bump committed just before the outage: the entry ends `rejected{attempt_superseded}`.
- A tool without `outage_safe: true` is denied during the outage, whatever its `reach`.
- Not decided here: whether `outage_safe` may ever include a read of the run's own committed state from a local replica. v1 says no.
