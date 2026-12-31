---
kind: feature
name: accounting
purpose: Record provider quota readings and retry times and report account availability.
owner: core
imports: []
external:
  - name: "@temporalio/activity"
    verdict: direct
    reason: non-retryable ApplicationFailure for refused activity inputs
entries:
  - ./activities
activities:
  imports: [contracts, platform-db]
  implements:
    - usage.observe.v1
    - usage.quotaState.v1
    - usage.recordQuotaTurn.v1
---

# feature-accounting (feature)

Accounting keeps quota for each provider account in a project. Profiles on the same account share readings and waits.

## Boundary

The host polls the provider. Accounting dates the answer by the readings and decides when a trial may begin. Scheduling owns admission and the capacity slot for a trial. The database owns durable storage and replay.

## Interface

`quotaWrites(context)` binds both writes to one project. `createQuotaStateActivity(read, now?)` binds the read to a project account reader. Clocks return canonical UTC instants.

- `usage.observe.v1` merges a poll or stream observation by window. A missing window keeps its own date and evidence. A provider reading at least two minutes after a refusal can end a limit wait early if it shows room in every known window. Availability stays unknown for a trial.
- `usage.quotaState.v1` reports the oldest reading's time, evidence and quality.
  Positive readings last two minutes at most.
  A reading that names a window without what is left of it or without its reset is never fresh, so the run asks the provider again.
  A missed poll, elapsed reset or retry permits no inference of free quota.
  Active limits survive missing readings.
  The published answer has no retry time.
  Scheduling can read both deadlines from the stored account.
- `usage.recordQuotaTurn.v1` accepts a confirmed limit, a confirmed outage or a committed success once per run, generation and turn. Supply the original observation time on redelivery. A future reset within eight days sets the limit wait. Unknown resets and outages wait 30 seconds, doubling after each failed trial to 15 minutes. Overlapping refusals can extend a reset without raising the count. A committed trial clears elapsed retries.

## State

The platform stores readings and independent limit and outage retries. Accounting keeps no local state.
