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
  - { name: yaml, verdict: direct, dev: true, reason: Reads shipped roles and work types in tests }
entries: ["./activities"]
activities:
  imports: [contracts, domain-runs, platform-db]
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

`schedulingActivities({ context, hostId, packs, writers })` returns the activities of one project.

- `scheduling.admit.v1` grants a slot on `hostId`, or answers `unavailable` while the pool is full. The run polls with the same request. `heldBy` names the runs in the way. An attempt that was taken over is refused with `attempt_superseded`. A run whose stored state is final loses its slot to the next one, and so does a run whose item has ended or gone on to another stage: an item does that only once its runs have closed.
- `scheduling.release.v1` frees the slot. A generation older than the grant's is answered with `stale_generation` and changes nothing.
- `scheduling.chooseProfile.v1` checks the current attempt, stage, pinned release and settings. An exact pair stays exact. An older request without a selector needs one unambiguous pool. A role request walks its binding in order using the host's checked pins. The worker supplies the providers that wrote the change. A reviewer prefers a different provider and must use one when the work was delegated or the role or binding requires it. An unknown writer precludes review. For a writer with several profiles the providers that already changed the ticket come first. Then the provider with the fewest open tickets writes, and at equal numbers the one with more quota left (`orderWriters` in the runs domain). If the review must come from another provider, a writer that would leave no checked reviewer isn't chosen while another one would leave one. So a correction waits for its writer's quota instead of going to the only reviewer.
- A blocked binding returns the first time a candidate can try again. Admission checks the release and quota again. After a refusal, an outage or a used-up window, the account can hold only one trial across its pools until a success or a newer reading. An old or missing reading alone limits nothing.

## Limits

The first version has one open item at a time, and these cases need two:

- A run that waits between turns gives its slot back but keeps the session host. Another run would get the slot and then `host_busy`.
- A new attempt that recovers a turn keeps the grant of the old one, so a late release by the old attempt still frees it.

A run that was killed before it stored a final state keeps its slot until its item has ended or gone on. `heldBy` names it. Nothing asks Temporal whether it still runs.

## State

Pools and reservations live in PostgreSQL.
