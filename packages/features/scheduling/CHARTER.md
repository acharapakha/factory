---
kind: feature
name: scheduling
purpose: Give a run its profile and its slot on the host.
owner: core
imports: []
external:
  - name: "@temporalio/activity"
    verdict: direct
    reason: non-retryable ApplicationFailure for lasting refusals
entries: ["./activities"]
activities:
  imports: [contracts, platform-db]
  implements:
    - scheduling.admit.v1
    - scheduling.chooseProfile.v1
    - scheduling.release.v1
---

# feature-scheduling (feature)

A run asks for its profile, then polls for a slot until one is free.

## Boundary

The database counts the held slots of a capacity pool under a lock and remembers each request. This feature binds those calls to one project and one host. Whoever sets up the project records the pools. Quota numbers belong to accounting.

## Interface

`schedulingActivities({ context, hostId })` returns the activities of one project.

- `scheduling.admit.v1` grants a slot on `hostId`, or answers `unavailable` while the pool is full. The run polls with the same request.
- `scheduling.release.v1` frees the slot. A generation older than the grant's is answered with `stale_generation` and changes nothing.
- `scheduling.chooseProfile.v1` answers the one profile of the stage's release that has a pool on this host. It refuses none or several, a revoked release and another selection. It never falls back to a second profile.

The request of `chooseProfile` doesn't name the profile the run started with, so the answer can't be compared with it here. A run that started with another profile waits. Give the item and the pool the same profile.

## State

Pools and reservations live in PostgreSQL.
