---
kind: feature
name: pipeline
purpose: Interpret an admitted item's graph of stages, tasks and edges.
owner: core
domains: [domain-work, domain-effects]
ports: []
entries: [workflows, api]
external:
  - {
      name: "@temporalio/workflow",
      verdict: direct,
      reason: "the Temporal workflow SDK used by WorkItemWorkflow and generated calls.ts",
    }
workflow:
  types: [WorkItemWorkflow]
  imports: [kernel, contracts, domain-work, domain-effects]
  calls:
    activities:
      - intake.prepareAdmission.v1
      - releases.resolveItemManifest.v1
      - releases.resolveRuntime.v1
      - releases.checkMigration.v1
      - lease.acquire.v1
      - gate.assess.v1
      - approval.request.v1
      - effect.propose.v1
      - effect.dispatch.v1
      - effect.probe.v1
      - effect.reconcile.v1
      - publication.plan.v1
      - publication.readBack.v1
      - intake.admitLinked.v1
      - knowledge.recordAdr.v1
      - checkIn.assess.v1
      - messaging.redirect.v1
      - recovery.checkDivergence.v1
    children:
      - session.RunWorkflow.v1
      - humanDesk.HumanStepWorkflow.v1
    signals:
      - session.runFenced.v1
    cancels:
      - humanDesk.HumanStepWorkflow.v1
  receives:
    signals:
      - pipeline.intakeReceived.v1
    updates:
      - pipeline.ownerCommand.v1
api:
  imports: [kernel, contracts, domain-work]
  handlers: [pipeline.ownerCommand]
  dispatches:
    - pipeline.ownerCommand.v1
---

# feature-pipeline (feature)

Runs `WorkItemWorkflow`: it interprets the item's admitted graph with `domain-work` and multi-step external effect operations with `domain-effects`, calling other features only through declared contracts. It also declares the owner-command API handler (`pipeline.ownerCommand`) delivered through the outbox. It exists so an item's lifecycle has one durable workflow owner that interprets domain decisions and never makes business rules or performs I/O itself.

## Boundary

- **Owns:** `WorkItemWorkflow`, the pipeline workflow reducer, and the owner-command dispatch contract binding.
- **Does not own:** run execution (`session`), slot admission (`scheduling`), gate decisions (`ship`), effect execution (`broker`), plan publication (`intake`), or any port or connector.
- **May import:** per zone as in the front matter. The workflow zone imports zero ports, zero connectors, zero platform modules, and zero activities; it imports `domain-work` and `domain-effects` only (the second domain is required so multi-step effect operations and crash-recovery probes are interpreted by `domain-effects` rather than duplicated inline or hidden inside an opaque activity).

## Interface

- `./workflows`: `WorkItemWorkflow` (Temporal workflow entry), plus the pure workflow interpreter (`createPipelineState`, `stepPipeline`, `executeOperationStep`) used by both `WorkItemWorkflow` and deterministic scenario tests.
- `./api`: `OWNER_COMMAND_CONTRACT` and `prepareOwnerCommandDispatch` (pure command-dispatch descriptor; never imports Temporal).
- All Temporal calls and handlers go through `src/workflows/generated/calls.ts`.

## State

Interprets machines of `domain-work` (`intake_record`, `item`, `stage_traversal`, `task`, `follow_up`) and `domain-effects` (`effect_operation`, `effect_step`).
