---
kind: feature
name: flow
purpose: A fixture workflow that imports the Ajv compiler while declaring contracts.
entries: [workflows]
workflow:
  imports: [domain-alpha, contracts]
  types: [FlowWorkflow]
  calls:
    activities: [flow.greet.v1]
  receives:
    signals: [flow.poke.v1]
external: [{ name: "@temporalio/workflow", verdict: direct, reason: "the workflow SDK its generated calls.ts uses" }]
---

# flow (feature)

A fixture workflow that imports the Ajv compiler while declaring contracts.

## Boundary

- **May import:** `domain-alpha` and `contracts` from the workflow zone.

## Interface

none

## State

none
