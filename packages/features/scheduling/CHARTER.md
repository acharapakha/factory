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

- `allowance` also tells the API whether the stored account readings block a question.
- `scheduling.admit.v1` grants a slot on `hostId`, or answers `unavailable` while the pool is full. The run polls with the same request. `heldBy` names the runs in the way. An attempt that was taken over is refused with `attempt_superseded`. A run whose stored state is final loses its slot to the next one, and so does a run whose item has ended or gone on to another stage: an item does that only once its runs have closed.
- A second helper can take a spare place only when no other item is waiting for its first place and able to use it. A run returning to its own sandbox keeps its place.
- `scheduling.release.v1` frees the slot. A generation older than the grant's is answered with `stale_generation` and changes nothing.
- `scheduling.chooseProfile.v1` checks the current attempt, stage, pinned release and settings.
  An exact pair stays exact.
  An older request without a selector needs one unambiguous pool.
  Scheduling uses the stored work type when present, or the installed work type otherwise.
  A role request draws the order of the binding's providers from the item's ID and uses the host's checked pins.
  It matches the checked CLI to the pinned release and accepts a checked configuration from a different shipped adapter version.
  Of all that can write, the one with the most quota left for the time until its reset does the writing.
  The window with the least for that time decides, and an unknown reset counts as a week away.
  One with less than half of an even share until a known reset is saved: it comes after one that has told nothing.
  A plan billed by usage is measured on the same 0–100% scale by what is left of its spending limit, or 100% when it has no limit, paced over a week for writing without a saved threshold.
  Other roles than writer and reviewer take the one of the first two of the draw with more quota left.
  When comparing quota, an unknown remaining quota ranks last and equal quota keeps the drawn order.
  The choice of a writer stores one line for the status before the run waits for a slot.
  It says the cause, also a draw, and what each provider that may write has left.
  A correction goes to the provider that last wrote for that assignment so another provider can still review it.
  When fewer than two independent providers can review, the second writer chooses among providers that have already written for the item, including interrupted attempts.
  The worker identifies the providers that wrote the change, including earlier passes of both writers when two stages write.
  A review role request prefers providers that did no writing and waits if they are eligible but out of quota.
  On a review after a correction, it keeps the provider, account, model and effort of that assignment's last completed review when usable within that preference.
  Otherwise each review role request ranks candidates within that preference by remaining quota.
  A permissive review can use a writer's provider if no eligible alternative exists.
  Exact and role requests enforce explicit separation and the independent review requirement for two-stage writing, plan reviews, and delegated work.
  Delegated work and changes written in two stages can share its writers' provider when it is the sole enabled provider in the pinned release and the role and binding permit it.
  An unknown writer precludes review.
- A blocked binding returns the first time a candidate can try again.
  Admission checks the release and quota again.
  A reached spending limit on a usage-billed plan retries after the short initial delay so a raised or reset cap is noticed promptly, while status still shows the reported reset date.
  While a role has no provider that it can use, one code for the status says whether a used-up quota is the cause, with the next reported reset where it is known.
  After a refusal, an outage or a used-up window, the account can hold only one trial across its pools until a success or a newer reading.
  An old or missing reading alone limits nothing.

## Limits

All projects on a host share the agent places installed by setup. A project with nothing at work gets its first place even when they are taken. The open ticket limit can reduce the number of simultaneous turns. A run waiting between turns gives back its slot but keeps its place on the host. After the owner lowers the limit, an item already at work can continue while another waits, as long as a turn is free and the host has room. A delivery uses an open ticket place and runs one at a time per project.

A recovered grant belongs to the new attempt. A late release from the old attempt leaves it alone. A run that was killed before it stored a final state keeps its slot until its item has ended or gone on. `heldBy` names it. Nothing asks Temporal whether it still runs. A run that was killed while it waited for its item's first place likewise goes before a second helper until its item has ended or gone on.

## State

Pools and reservations live in PostgreSQL.
