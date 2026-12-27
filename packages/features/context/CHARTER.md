---
kind: feature
name: context
purpose: Record a factual outline of a finished run in the ledger.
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
    - platform-db
  implements:
    - context.recordSummary.v1
---

# feature-context (feature)

Record how a run ended so the item keeps a short account even when the run produced no result.

## Boundary

- **Owns** the words of a run outline and the control activity that records it.
- **Does not own** run transitions, checkpoints or ledger storage.
- **May import** `contracts`, `platform-db` and `@temporalio/activity`.

## Interface

`./activities` exports `contextActivities({ context, build })` for one project's control worker.
`context.recordSummary.v1` returns the stored fact ID as `summaryId`. Its statement gives the outcome, stored cause when present, committed turn count and last recorded commit or head under review. An unidentified role is called `Run`. A completed review says nothing about acceptance. No result text or journal reference enters the statement.

Malformed requests, a different project, a mismatch with the stored end and a changed retry are final refusals. A storage outage can be retried.

## State

One `run.outline` fact per recorded run, kept with the activity receipt by `platform-db`.
