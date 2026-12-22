---
kind: feature
name: accounting
purpose: Report unknown provider quota state and accept observations without storage.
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
    - usage.observe.v1
    - usage.quotaState.v1
---

# feature-accounting (feature)

Control activities for provider account quota state and quota observation intake when no quota history is stored. Every answer reports unknown availability and freshness without fabricating remaining quota numbers.

## Boundary

- **Owns:** control activity answers and registration for `usage.quotaState.v1` and `usage.observe.v1`.
- **Does not own:** host quota polling, slot admission, or durable usage tables.
- **May import:** `contracts` and `@temporalio/activity`.

## Interface

`./activities` exports:

- `quotaState(input: QuotaQuery, options?: { readonly now?: () => Instant }): QuotaState` — returns an unknown `QuotaState` for `(provider, providerAccountRef)` at `revision: 0` with `windows: []`, `freshness: "unknown"`, `availability: "unknown"`, and `reservation: "none"`. Refuses invalid queries or a clock that does not produce a canonical UTC instant with non-retryable `invalid_request`.
- `observe(input: QuotaObservation): ObservationDisposition` — validates the observation and returns `{ variant: "accepted", revision: 0 }` without recording window numbers. Refuses invalid observations with non-retryable `invalid_request`.
- `quotaStateActivity: ImplementedActivity<"usage.quotaState.v1">` and `observeActivity: ImplementedActivity<"usage.observe.v1">`.
- `createAccountingActivities(options?: { readonly now?: () => Instant })` and `accountingActivities`: registered activity maps keyed by declared Temporal activity name.

## State

none
