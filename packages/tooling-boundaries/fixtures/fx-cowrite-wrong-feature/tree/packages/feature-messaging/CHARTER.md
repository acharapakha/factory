---
kind: feature
name: messaging
purpose: A fixture unit of kind feature.
tables:
  owns: [deliveries, messages, staged_messages, asks, spawn_intents]
  co_writes:
    activity: session.commitTurn
    tables: [deliveries, messages, staged_messages, asks, spawn_intents]
    owner: messaging
    reason: "the fixture's one co-write"
---

# messaging (feature)

A fixture unit. It exists so the boundary checks have a clean tree to start from.

## Boundary

- **May import:** nothing.

## Interface

none

## State

none
