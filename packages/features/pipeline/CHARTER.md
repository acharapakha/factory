---
kind: feature
name: pipeline
purpose: Work item lifecycle workflow interpreting work and effects domain machines.
owner: core
imports: []
tables:
  owns: [item_links, items_projection, edge_counter_projection, stage_outputs]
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
      - intake.prepareAdmission.v1
      - lease.release.v1
      - pipeline.assessStage.v1
      - pipeline.recordTransition.v1
      - releases.checkMigration.v1
      - releases.resolveItemManifest.v1
      - releases.resolveRuntime.v1
      - settings.snapshot.v1
    children:
      - humanDesk.HumanStepWorkflow.v1
      - session.RunWorkflow.v1
    signals:
      - humanDesk.stepWithdrawn.v1
      - session.runCommand.v1
      - session.runFenced.v1
  receives:
    signals:
      - pipeline.approvalResolved.v1
      - pipeline.humanStepClosed.v1
      - pipeline.humanStepRequested.v1
      - pipeline.intakeReceived.v1
      - pipeline.migrationRequired.v1
      - pipeline.runtimeRevoked.v1
    updates:
      - pipeline.ownerCommand.v1
---

# feature-pipeline (feature)

`WorkItemWorkflow` takes one work item from intake to its end. The domain machines decide what each event means; this package waits, calls and applies.

## Boundary

- **Owns:** the workflow and its state, the owner-command Update, the task runs and human-step waits of a stage, the ship stage, and continue-as-new at a stage boundary.
- **Does not own:** transition rules (`domain-work`, `domain-effects`), any activity, the run and human-step workflows, or API command dispatch.
- **May import:** `kernel`, `contracts`, `domain-work`, `domain-effects` and `@temporalio/workflow` at runtime; `@temporalio/testing` and `@temporalio/worker` in tests.

## Files

| File            | Holds                                                                          |
| --------------- | ------------------------------------------------------------------------------ |
| `work-item.ts`  | handlers, intake, the stage loop, continue-as-new, the end                     |
| `item-run.ts`   | the state and the only code that changes it; runs, human steps, owner commands |
| `traversal.ts`  | one pass of a stage: runtime, tasks, revocation, assess, route                 |
| `ship-stage.ts` | propose, gate, approval, dispatch, probe, acceptance                           |
| `decisions.ts`  | every choice that is not a domain machine's, pure and tested without Temporal  |
| `io.ts`         | the declared activities with their contract types and retry policy             |

## Interface

- `./workflows` exports `WorkItemWorkflow`, its input, result and query types, and `decisions` for tests.
- Update `pipeline.ownerCommand.v1`: pause, resume, stop, cancel and request_migration; stop, cancel and resume may name one run. A key runs once, also for concurrent Updates. approve is refused: an approval counts only as the desk's signal. steer, extend, confirm_type and resolve_operation are refused until this workflow carries them out.
- Signals: intake received, approval resolved, human step requested and closed, runtime revoked, migration required.
- Queries: `pipeline.cursor.v1` (`{ effectSeq, awaitingEvidenceIds }`) and `pipeline.state.v1` (the whole state and the held turn slots).

## Rules

- **One writer, one order.** Handlers put jobs in an inbox. At its waits, also while paused, the workflow runs them one at a time: revocations and owner commands first, then human steps, then run results.
- **Ownership follows from state.** Held slots are the running tasks, waiters are the tasks waiting for a step, and each change of a task owes at most one lease release.
- **A ship stage passes one way:** the approval with the asked ID and digest, a dispatch under it, a probe that finds each step's effect on its own target, and a stored acceptance that names the same approval. An approval ID is asked for once in the item's life. Everything else reworks or stops the item.
- **A stage passes only on its assessment.** A stage whose tasks and ship operation succeeded is assessed by `pipeline.assessStage.v1`; pending evidence is asked for again, a finding is routed, and the delivery is recorded with the evidence of the last pass.
- **A setup step is owed by the task, not its run.** It is asked for until a human ended the step or the desk refused it, also for a run that replaces a revoked one, and no result counts before.
- **A wait that is over stays over.** A late request for a step already closed or withdrawn for that assignment starts none.
- **Refused at the start:** a plan with gates, outputs or checkpoints that this workflow does not carry or record.

## State

One plain object, passed whole to continue-as-new: intake, item, stage and task states, open runs, the approval and the effect operation, the approvals used, the setup steps owed, the waits for human steps that are over, pending migrations, owner commands with their answers, edge counters and `effectSeq`. Continue-as-new waits for every handler and has no run open.
