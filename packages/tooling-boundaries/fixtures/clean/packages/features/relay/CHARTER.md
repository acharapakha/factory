---
kind: feature
name: relay
purpose: A feature in the features package, with a workflow and a host zone.
entries: [workflows, activities/host]
workflow:
  imports: [domain-gamma]
host_activities:
  imports: []
external: [{ name: "@temporalio/workflow", verdict: direct, reason: "the workflow SDK its generated calls.ts uses" }]
---

# feature-relay (feature)

A fixture unit that shares its package with others.

## Boundary

none

## Interface

none

## State

none
