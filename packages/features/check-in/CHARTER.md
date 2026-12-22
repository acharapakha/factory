---
kind: feature
name: check-in
purpose: Prepare and assess check-in occurrences when no check-in is due.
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
    - checkIn.assess.v1
    - checkIn.prepare.v1
---

# feature-check-in (feature)

Control activities for preparing and assessing check-in occurrences while no check-in collection turn is due and no check-in history is stored.

## Boundary

- **Owns:** control activity answers and registration for `checkIn.prepare.v1` and `checkIn.assess.v1`.
- **Does not own:** assignment counter tracking (`domain-runs`), workflow gating, or stored check-in evidence.
- **May import:** `contracts` and `@temporalio/activity`.

## Interface

`./activities` exports:

- `prepareCheckIn(input: CheckInOccurrence): CheckInPreparation` — returns `{ triggerId, revision: 0 }` with no collection `offer`, preserving `input.triggerId` when supplied and deriving a deterministic `triggerId` from the occurrence otherwise. Refuses `forbidden_config_write`, `wait_cycle`, and `no_answer` triggers with non-retryable `invalid_request` because they cannot be waived without stored check-in handling.
- `assessCheckIn(input: AssessmentInput): AssessmentOutcome` — returns `"continue"` when no check-in intervention is due. Refuses `forbidden_config_write`, `wait_cycle`, and `no_answer` triggers with non-retryable `invalid_request`.
- `prepareCheckInActivity: ImplementedActivity<"checkIn.prepare.v1">` and `assessCheckInActivity: ImplementedActivity<"checkIn.assess.v1">`.
- `checkInActivities`: registered activity map keyed by declared Temporal activity name.

## State

none
