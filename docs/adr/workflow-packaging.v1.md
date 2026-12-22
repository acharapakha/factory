---
id: ADR-0003
feature: workflow-packaging
version: 1
status: accepted
date: 2026-12-22
repos: [factory]
supersedes: null
superseded_by: null
related: [ADR-0001, ADR-0002]
knowledge_links: []
---

# ADR-0003: Workflows live in a `workflows/` entry point of their owning feature

Source: the factory architecture review — final design for area A1 (§0, §2.1, §6, §8, §9) and the review verdict.

## Context

Temporal workflow code must be deterministic and must not bundle I/O libraries. A feature owns its use case end to end, including the workflow that orchestrates it. The question is where that workflow code sits: inside the feature package, or in a separate package that cannot reach the feature's activities by construction.

## Decision

- A feature that owns a workflow exposes it through a `workflows` entry point in its own package: `src/workflows/index.ts`, exported as `./workflows`.
- Owners in v1: `pipeline` (`WorkItemWorkflow`), `session` (`RunWorkflow`), `human-desk` (`HumanStepWorkflow`), `promotion` (`PromotionWorkflow`), `recovery` (`ReconcileWorkflow`). There is no shared `workflows` package.
- A feature package has no `"."` export. Its only public surface is the entry points `./workflows`, `./activities`, `./activities/host` and `./api`; any may be absent.
- The `workflows` zone may import `kernel`, `contracts`, the domains its charter declares, and `@temporalio/workflow`. It may not import its own feature's activities, any port, connector or platform module.
- Workflows invoke activities and child workflows only through a generated `workflows/generated/calls.ts`, typed from the charter's declared calls.

## Alternatives considered

- **A sibling package `feature-<x>-workflow`.** It isolates workflow code by package boundary instead of by lint zone. It is the recorded alternative, adopted only if the test below shows that both the Temporal bundler and the bundle module walk miss a `pg` import. Until then it adds a package per workflow for no extra protection.
- **One shared `workflows` package for every workflow.** Rejected: it breaks "one owner per workflow" and lets workflows coordinate outside contracts.

## Consequences

- One package per feature, fewer packages overall, and the workflow sits next to the activities it calls by contract.
- The protection rests on three layers instead of a package edge: `exports` at typecheck, dependency-cruiser zone rules, and the real-bundle check (ADR-0002, C3, C5, C7).
- Switching to sibling packages later is a mechanical move: the zone already has its own entry point and its own import rules.

## Seam or foundational

Seam. Default: the `workflows/` entry point inside the feature. Alternative: a sibling `feature-<x>-workflow` package. The switch is a packaging change triggered by the test below, not an owner question.

## How it's enforced and tested

- C3 fixtures: `fx-workflow-imports-own-activities`, `fx-deep-import`.
- C5 fixtures: `fx-undeclared-call-string`, `fx-dynamic-call-name`.
- C7 fixtures: `fx-bundle-direct-pg`, `fx-bundle-reexported-pg`, `fx-bundle-barrel-activity`, `fx-bundle-dynamic-name`.
- UNVERIFIED: the Temporal bundler or the module walk rejects a workflow importing `pg`, directly and through a re-export. Settled by running those two fixtures against C7 alone. If neither the bundle step nor the walk fails them, adopt the sibling package.
