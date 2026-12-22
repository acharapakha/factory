---
kind: feature
name: messaging
purpose: A fixture unit of kind feature.
tables:
  owns: [deliveries, messages, staged_messages, asks, spawn_intents]
  co_writes:
    activity: messaging.present
    tables: [runs]
    owner: session
    reason: "a second co-write, which C2 refuses"
---

# messaging (feature)

A fixture unit. It exists so the boundary checks have a clean tree to start from.

## Boundary

- **May import:** nothing.

## Interface

none

## State

none
