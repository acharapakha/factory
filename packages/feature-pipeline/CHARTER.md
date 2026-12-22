---
kind: feature
name: pipeline
purpose: Work item lifecycle workflow interpreting work and effects domain machines.
owner: core
imports: []
external:
  - name: "@temporalio/workflow"
    verdict: direct
    reason: the workflow SDK its generated calls.ts uses
  - name: "@temporalio/testing"
    verdict: direct
    dev: true
    reason: Temporal time-skipping test environment for black-box workflow tests
  - name: "@temporalio/worker"
    verdict: direct
    dev: true
    reason: Temporal test worker and history replay runner for workflow tests
entries:
  - ./workflows
workflow:
  imports:
    - kernel
    - contracts
    - domain-work
    - domain-effects
  types:
    - WorkItemWorkflow
  calls:
    activities:
      - approval.request.v1
      - checkIn.assess.v1
      - effect.dispatch.v1
      - effect.probe.v1
      - effect.propose.v1
      - effect.reconcile.v1
      - gate.assess.v1
      - gate.recordAccepted.v1
      - humanDesk.requestStep.v1
      - intake.admitLinked.v1
      - intake.prepareAdmission.v1
      - lease.acquire.v1
      - lease.release.v1
      - messaging.redirect.v1
      - pipeline.recordTransition.v1
      - releases.checkMigration.v1
      - releases.resolveItemManifest.v1
      - releases.resolveRuntime.v1
      - settings.recordItemExtension.v1
      - settings.snapshot.v1
    children:
      - humanDesk.HumanStepWorkflow.v1
      - session.RunWorkflow.v1
    signals:
      - humanDesk.stepWithdrawn.v1
      - session.runCancelled.v1
      - session.runFenced.v1
      - session.stopAuthorized.v1
    cancels:
      - humanDesk.HumanStepWorkflow.v1
      - session.RunWorkflow.v1
  receives:
    signals:
      - pipeline.approvalResolved.v1
      - pipeline.humanStepClosed.v1
      - pipeline.humanStepRequested.v1
      - pipeline.intakeReceived.v1
      - pipeline.leaseDenied.v1
      - pipeline.leaseGranted.v1
      - pipeline.linkedOutcome.v1
      - pipeline.runtimeRevoked.v1
      - pipeline.snapshotActivated.v1
    updates:
      - pipeline.ownerCommand.v1
---

# feature-pipeline (feature)

Interprets the work and effects domain machines inside `WorkItemWorkflow`, turning domain effects into declared Temporal activities, child workflows, signals and timers.

## Boundary

- **Owns:** `WorkItemWorkflow` and its deterministic workflow loop, owner-command Update validation and idempotency, open-cursor query, stage fan-out and join orchestration, effect-operation execution, human-step child lifecycle, and stage-boundary continue-as-new.
- **Does not own:** domain transition rules (`domain-work`, `domain-effects`), activity implementations (`pipeline.recordTransition.v1`, `session`, `human-desk`, `promotion`, `broker`, `ship`, `check-in`, `intake`, `resources`, `messaging`, `settings`), or API command dispatch.
- **May import:** `kernel`, `contracts`, `domain-work`, `domain-effects`, and `@temporalio/workflow` at runtime; `@temporalio/testing` and `@temporalio/worker` in tests.

## Interface

- `./workflows`: exports `WorkItemWorkflow` along with its input, state, cursor, and query types.
- Receives Update `pipeline.ownerCommand.v1` with a state-checking validator and command-key idempotency.
- Receives signals `pipeline.intakeReceived.v1`, `pipeline.approvalResolved.v1`, `pipeline.humanStepClosed.v1`, `pipeline.humanStepRequested.v1`, `pipeline.leaseDenied.v1`, `pipeline.leaseGranted.v1`, `pipeline.linkedOutcome.v1`, `pipeline.runtimeRevoked.v1`, and `pipeline.snapshotActivated.v1`.
- Exposes read-only queries `pipeline.cursor.v1` (`{ effectSeq, awaitingEvidenceIds }`) and `pipeline.state.v1` (current workflow snapshot including item state, stage state, tasks, held turn slots, and `effectSeq`).

## State

Workflow state is held in Temporal history and carried across stage-boundary continue-as-new: intake state, item state, active traversal and tasks, edge counters and extensions, `effectSeq`, `awaitingEvidenceIds`, open human steps, check-in queue and dedupe keys, applied command keys, effect operations, and absolute deadlines.
