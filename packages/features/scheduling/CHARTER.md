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

- `scheduling.admit.v1` grants a slot on `hostId`, or answers `unavailable` while the pool is full. The run polls with the same request. `heldBy` names the runs in the way. An attempt that was taken over is refused with `attempt_superseded`. A run whose stored state is final loses its slot to the next one, and so does a run whose item has ended or gone on to another stage: an item does that only once its runs have closed.
- `scheduling.release.v1` frees the slot. A generation older than the grant's is answered with `stale_generation` and changes nothing.
- `scheduling.chooseProfile.v1` answers exactly the profile the request names. It fails for good with `invalid_request` when the stage's release lacks that profile or this host has no pool for it. A request that names none gets the only profile of the release with a pool here, and fails when there are none or several. A revoked release and another selection fail too. It never falls back to a second profile.

A run names the profile its item chose, so a wrong profile ends the run with the reason.

## Limits

The first version has one open item at a time, and these cases need two:

- A run that waits between turns gives its slot back but keeps the session host. Another run would get the slot and then `host_busy`.
- A new attempt that recovers a turn keeps the grant of the old one, so a late release by the old attempt still frees it.

A run that was killed before it stored a final state keeps its slot until its item has ended or gone on. `heldBy` names it. Nothing asks Temporal whether it still runs.

## State

Pools and reservations live in PostgreSQL.
