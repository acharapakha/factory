---
kind: feature
name: session
purpose: A fixture unit of kind feature.
entries: [activities]
tables:
  owns: [runs]
  appends: [outbox]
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
