---
kind: feature
name: resources
purpose: Release task and run resource leases when nothing is held.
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
    - lease.release.v1
---

# feature-resources (feature)

Control activity for releasing run, task, and verification resource leases while lease acquisition is not offered and no leases are held.

## Boundary

- **Owns:** control activity answer and registration for `lease.release.v1`.
- **Does not own:** lease lifecycle state machines (`domain-leases`), turn execution slots, or durable lease tables.
- **May import:** `contracts` and `@temporalio/activity`.

## Interface

`./activities` exports:

- `releaseLeases(input: LeaseReleaseActivityInput): LeaseReleaseDisposition` — returns empty disjoint outcome sets (`releasedLeaseIds`, `alreadyReleasedLeaseIds`, `heldForVerificationLeaseIds`, `cancelledRequestIds`, `quarantinedResourceIds`) for untargeted run, task, and verification releases. Refuses targeted releases naming a `leaseId` (including `holder_released`) and malformed requests with non-retryable `invalid_request`, since lease generation fencing and revocation cannot be verified while no leases exist.
- `releaseLeasesActivity: ImplementedActivity<"lease.release.v1">`.
- `resourcesActivities`: registered activity map keyed by declared Temporal activity name.

## State

none
