---
kind: feature
name: recovery
purpose: Report empty journal ingestion while out-of-band evidence buffering is unused.
owner: core
imports: []
external:
  - name: "@temporalio/activity"
    verdict: direct
    reason: non-retryable ApplicationFailure for refused activity inputs
entries:
  - ./activities
activities:
  imports:
    - contracts
  implements:
    - recovery.ingestJournal.v1
---

# feature-recovery (feature)

Control activity for draining buffered evidence journal records when no out-of-band evidence journal entries exist.

## Boundary

- **Owns:** control activity answer and registration for `recovery.ingestJournal.v1`.
- **Does not own:** host turn journals, turn commit fencing, or reconciliation workflows.
- **May import:** `contracts` and `@temporalio/activity`.

## Interface

`./activities` exports:

- `ingestJournal(input: IngestRequest): IngestionDisposition` — returns `{ projectId, runId?, status: "complete", entries: [] }` matching the requested project and optional run scope. Refuses invalid requests with non-retryable `invalid_request`.
- `ingestJournalActivity: ImplementedActivity<"recovery.ingestJournal.v1">`.
- `recoveryActivities`: registered activity map keyed by declared Temporal activity name.

## State

none
