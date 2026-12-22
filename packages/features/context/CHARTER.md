---
kind: feature
name: context
purpose: Record run completion summaries from final run outcomes without storage.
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
    - context.recordSummary.v1
---

# feature-context (feature)

Control activity for accepting a finished run's summary reference from its final `RunOutcome` while durable summary storage is absent.

## Boundary

- **Owns:** control activity answer and registration for `context.recordSummary.v1`.
- **Does not own:** run lifecycle state transitions or durable ledger and summary tables.
- **May import:** `contracts` and `@temporalio/activity`.

## Interface

`./activities` exports:

- `recordSummary(input: RecordSummaryRequest): RecordSummaryResult` — returns `{ summaryId: input.outcome.resultRef }` for a completed run, and a deterministic `{ summaryId }` derived from `(projectId, runId, outcome.variant)` for cancelled, failed, or superseded runs so retries return the same identifier. Refuses invalid requests (including mismatched `runId` and `outcome.runId`) with non-retryable `invalid_request`.
- `recordSummaryActivity: ImplementedActivity<"context.recordSummary.v1">`.
- `contextActivities`: registered activity map keyed by declared Temporal activity name.

## State

none
