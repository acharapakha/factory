---
kind: feature
name: messaging
purpose: A fixture unit of kind feature.
tables:
  owns: [deliveries]
activities:
  implements: [flow.greet.v1]
api:
  dispatches: [flow.poke.v1]
---

# messaging (feature)

A fixture unit. It exists so the boundary checks have a clean tree to start from.

## Boundary

- **May import:** nothing.

## Interface

none

## State

none
