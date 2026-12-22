---
id: ADR-0032
feature: evidence-write-path
version: 1
status: accepted
date: 2026-12-22
repos: [factory]
supersedes: null
superseded_by: null
related: [ADR-0005, ADR-0012, ADR-0018, ADR-0020, ADR-0021, ADR-0022, ADR-0027, ADR-0028, ADR-0030]
knowledge_links: []
---

# ADR-0032: One transaction per activity write; evidence has a durable identity; agent evidence survives an outage in a write-once gateway journal

Source: architecture review, 2026-12.

## Context

Evidence is what the factory knows happened: an activity's result, a host observation, an agent's claim. Workflows decide on it, so it must be recorded exactly once, never silently replaced, and never reported as committed when it is not. Activities are retried, workflows continue-as-new, and Postgres can be down while an agent still has something to report.

The review found evidence keyed on activity IDs, which repeat after continue-as-new, a journal that could overwrite a first observation, and a buffered entry that could commit under a fence or policy that no longer held.

## Decision

- **One transaction per activity write.** Every activity that writes runs in one `withProjectTx`:
  1. `tx.assertFence(fence)`; a stale fence is a typed `attempt_superseded` with no write (ADR-0005);
  2. upsert the domain fact or state row on its natural or logical key;
  3. `tx.appendEvidence(entry)`: `ON CONFLICT (project_id, evidence_id) DO NOTHING`, then compare digests: `committed` or `conflict`;
  4. update the projection rows;
  5. `tx.enqueueOutbox(wake | dispatch)` (ADR-0027).
- The outbox relay publishes `wake` rows to the bus and delivers `dispatch` rows to Temporal. Nothing is published before its fact commits.
- **Evidence identity.**
  - _Activity facts:_ UUIDv5 over `(namespace, projectId, workflowType, ownerId, effectKey)`. `effectKey = (scope, logicalStep, effectSeq)`; `effectSeq` lives in workflow state and is carried across continue-as-new. A retry reuses the key; work after continue-as-new gets new keys.
  - Transferred work (a successor taking over a reserved logical turn) keeps its logical key explicitly.
  - Activity IDs and provider tool-call IDs are never part of the identity.
  - _Agent calls:_ `gateway.allocate` derives the ID from the session's `RequestIdentity` before acceptance.
- **Times.** `observed_at` (producer) and `committed_at` (database) are separate. Order is by causation, then `observed_at`, never commit order.
- **Submission machine** (`evidence_submission`):

| From          | Event                                                                          | To                                                 |
| ------------- | ------------------------------------------------------------------------------ | -------------------------------------------------- |
| `allocated`   | `commit_ok`, or same ID and digest already stored                              | `committed`                                        |
| `allocated`   | same ID, other digest (database or journal)                                    | `conflict` (flagged)                               |
| `allocated`   | database down, journal write succeeds or same ID and digest already journalled | `buffered`                                         |
| `allocated`   | database down, journal full or failing                                         | `unavailable`                                      |
| `buffered`    | `ingest_ok`                                                                    | `committed`                                        |
| `buffered`    | `ingest_other_digest`                                                          | `conflict`; the stored record is never overwritten |
| `buffered`    | `ingest_rejected` (stale fence or current policy denies)                       | `rejected{rule}`, recorded, never committed        |
| `unavailable` | caller retries with the same identity                                          | `allocated`                                        |

- `committed`, `conflict` and `rejected` are final. A required fact is never reported `committed` while it is `buffered`; a transition that needs committed evidence waits for `committed`. A `buffered` record ends `committed`, `conflict` or `rejected`, or stays visible as an unresolved obligation.
- **Gateway journal** (agent calls while Postgres is down):

| Aspect          | Design                                                                                                                                                                                                                                                                       |
| --------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Writer          | `gateway`, host-side, via `platform-db.journal.write`. Never the sandbox                                                                                                                                                                                                     |
| Location        | `<data_root>/gateway/journal/<projectId>/<evidenceId>.json` on the control-plane volume                                                                                                                                                                                      |
| Write           | Temp file, `fsync`; `link(tmp, final)`, which fails if the final name exists; `fsync` the directory; remove the temp file. Only then answer `buffered`                                                                                                                       |
| Same ID present | Equal digest: `fsync` the directory, then `buffered`. Other digest: `conflict`. A concurrent retry loses the `link` race and takes this path; its directory `fsync` means no writer answers `buffered` before the entry is durable, even while the winner has not synced yet |
| Record          | `evidenceId, projectId, producer, runId, attemptId, generation, policyVersion, observedAt, causationId, labels, provenanceRef, digest, body`                                                                                                                                 |
| Bound           | `evidence.journal.max_bytes` per project; when full, `unavailable`. Nothing is dropped                                                                                                                                                                                       |
| Survives        | api crash, Postgres outage, Temporal outage, host reboot. Not loss of the volume                                                                                                                                                                                             |

- **Ingestion.** `journal.ingest` runs at boot, every `evidence.journal.ingest_interval`, and as step 0 of the turn checkpoint for its run (ADR-0022). For each entry it re-runs `assertFence` on the entry's fence and the policy check under the current policy version (ADR-0030). A rejection is recorded in `journal_ingest` and never reaches `appendEvidence`. The file is deleted only after `committed`, `conflict` or `rejected` is recorded.
- **Classification.** A sandbox claim stays `reported` when journalled; trusted host observations stay `observed`. Labels, producer, causation and observation time are kept across buffering (ADR-0012).
- **Tool result** of `record_evidence` (ADR-0028): `committed`, or `buffered: true`; `unavailable` is a retryable typed error under the same identity; `conflict` is a typed error.
- The runner's turn journal is separate: it is not evidence until the checkpoint records the turn.

## Alternatives considered

- **Activity IDs or tool-call IDs as evidence identity.** Rejected: local activity numbers repeat after continue-as-new, so new work would collide with old evidence.
- **Deny evidence while Postgres is down.** Rejected: an agent's observation would be lost; buffering keeps it as a provisional, bounded obligation.
- **Atomic `rename` into the journal.** Rejected: `rename` replaces an existing file, so a retry could overwrite the first observation. `link` refuses.
- **Commit a buffered entry as admitted.** Rejected: the fence or the policy may have changed during the outage.

## Consequences

- No activity writes outside `withProjectTx`; fact, evidence, projection and outbox commit or fail together.
- Workflows must carry `effectSeq` through continue-as-new.
- A full journal makes evidence `unavailable`, and callers must retry; nothing pretends to be complete.

## Seam or foundational

Foundational. Fencing, checkpoints, recovery and audit all rely on it. The journal keys `evidence.journal.max_bytes` (proposed 256 MiB) and `evidence.journal.ingest_interval` (proposed `30s`) are tuning values in the settings catalogue, not a seam.

## How it's enforced and tested

- The evidence submission and outbox machine files pass `validate` and the scenario simulations.
- **UNVERIFIED:** that the journal survives its failure model. Settled by killing the gateway before the temp write, after its `fsync`, after `link`, after the `buffered` answer and during ingestion, with Postgres stopped, then restarting with the volume. Pass: every `buffered` record appears once as `committed` or stays a visible obligation; concurrent equal submissions give one record; different digests give one record and one `conflict`. Also killed: after the losing writer answers `buffered` and before the winner syncs the directory.
- **UNVERIFIED:** that identity is stable across retries and fresh across continue-as-new. Settled by a workflow that continues-as-new mid-stage and retries an activity whose local number repeats. Pass: the retry keeps its `evidence_id`, new work gets a new one, a transferred logical turn keeps its key.
- Ingest tests: an entry journalled under an old generation is `rejected{attempt_superseded}`; one admitted before a tightening is `rejected{rule}`.
