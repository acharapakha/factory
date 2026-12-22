---
kind: feature
name: session
purpose: A fixture unit of kind feature.
entries: [activities]
tables:
  owns: [runs]
  appends: [outbox]
  co_writes:
    activity: session.commitTurn
    tables: [deliveries]
    owner: messaging
    reason: "the fixture's one co-write"
activities:
  imports: [kernel]
  implements: [flow.greet.v1]
host_activities:
  imports: [kernel]
  implements: [flow.probe.v1]
---

# session (feature)

A fixture unit. It exists so the boundary checks have a clean tree to start from.

## Boundary

- **May import:** nothing.

## Interface

none

## State

none
