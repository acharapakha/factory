---
kind: feature
name: promotion
purpose: Pin the release an item and its stages run on.
owner: core
imports: []
external:
  - name: "@temporalio/activity"
    verdict: direct
    reason: non-retryable ApplicationFailure for lasting refusals
  - name: yaml
    verdict: direct
    dev: true
    reason: Reads the shipped packs in tests
entries: ["./activities"]
activities:
  imports: [contracts, platform-db]
  implements:
    - releases.resolveItemManifest.v1
    - releases.resolveRuntime.v1
---

# feature-promotion (feature)

An item keeps the release that was active when it was admitted, and each stage records it.

## Boundary

The database holds the releases, the revocations and the pins, and refuses a revoked release under a lock. Whoever sets up the project records the release. Promotion, canaries, rollback and migration are not built.

## Interface

`promotionActivities({ context, workTypes, snapshot, helpers, bigReview })` returns the activities of one project. `workTypes` pairs each loaded work type with its pack ID. `snapshot` takes a settings snapshot under a given identity.

- `releases.resolveItemManifest.v1` pins the active release for an admission.
  An activity retry returns the manifest already recorded for that admission.
  The release must hold one `workflow_build` component and one `work_type_pack` component each for the work type's pack and for `core`.
  A pack component's family is its pack ID.
  Without an active release it fails with `EMPTY_ACTIVE_BINDING`.
- `releases.resolveRuntime.v1` pins the item's release for a stage and answers the same pin again for each session.
  A revoked release fails with `runtime_revoked`.
  It never answers `parked` or `unavailable`.
  `bigReview` supplies the reviewer count and any decision for a return.
  The stage entry records that decision in the activity result.

A stage has two settings snapshots: the item workflow takes one, and `releases.resolveRuntime.v1` stores another with the pin. A change between them makes them differ. Neither starts a session: the assembly takes its own.

## State

Releases, revocations, item manifests and stage pins live in PostgreSQL.
