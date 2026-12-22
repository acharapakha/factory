---
kind: feature
name: session
purpose: A fixture unit of kind feature.
entries: [activities, workflows]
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
---

# session (feature)

A fixture unit. It exists so the boundary checks have a clean tree to start from.

## Boundary

- **May import:** nothing.

## Interface

none

## State

none
