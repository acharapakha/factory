---
kind: feature
name: pipeline
purpose: A fixture feature with every zone, each importing what its zone allows.
entries: [workflows, activities, activities/host, api]
workflow:
  imports: [kernel, domain-alpha]
activities:
  imports: [domain-alpha, platform-db]
host_activities:
  imports: [kernel]
api:
  imports: [platform-db]
external: [{ name: "pg", verdict: direct, reason: "declared, so that only the zone rule refuses it" }, { name: "@temporalio/workflow", verdict: direct, reason: "the workflow SDK its generated calls.ts uses" }]
---

# pipeline (feature)

A fixture unit. It exists so the import rules have a clean feature with every zone to start from.

## Boundary

- **May import:** per zone, as the front matter lists.

## Interface

none

## State

none
