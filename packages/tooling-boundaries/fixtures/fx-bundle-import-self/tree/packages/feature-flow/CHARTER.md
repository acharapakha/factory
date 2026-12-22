---
kind: feature
name: flow
purpose: A fixture unit of kind feature, with a workflow zone.
entries: [workflows]
workflow:
  imports: [domain-alpha, feature-flow]
external: [{ name: "@temporalio/workflow", verdict: direct, reason: "the workflow SDK its generated calls.ts uses" }]
---

# flow (feature)

A fixture unit. Its workflow zone gives check C7 a real bundle to walk: the zone imports one declared domain.

## Boundary

- **May import:** `domain-alpha` from the workflow zone.

## Interface

none

## State

none
