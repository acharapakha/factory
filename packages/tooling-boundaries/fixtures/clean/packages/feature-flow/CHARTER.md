---
kind: feature
name: flow
purpose: A fixture unit of kind feature, with a workflow zone.
entries: [workflows]
workflow:
  imports: [domain-alpha]
  types: [FlowWorkflow]
  calls:
    activities: [flow.greet.v1]
  receives:
    signals: [flow.poke.v1]
external: [{ name: "@temporalio/workflow", verdict: direct, reason: "the workflow SDK its generated calls.ts uses" }]
---

# flow (feature)

A fixture unit. Its workflow zone gives check C7 a real bundle to walk: the zone imports one declared domain. Its workflow calls one declared activity through its generated calls.ts (C5) and receives one declared signal (C6).

## Boundary

- **May import:** `domain-alpha` from the workflow zone.

## Interface

none

## State

none
