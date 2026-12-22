---
kind: feature
name: human-desk
purpose: Coordinate human-only steps until external verification or cancellation.
owner: core
imports: []
external:
  - name: "@temporalio/workflow"
    verdict: direct
    reason: workflow runtime and generated calls
  - name: "@temporalio/testing"
    verdict: direct
    dev: true
    reason: time-skipping workflow tests
  - name: "@temporalio/worker"
    verdict: direct
    dev: true
    reason: test worker and history replay
entries: ["./workflows"]
workflow:
  imports: [kernel, contracts, domain-handover]
  types: [HumanStepWorkflow]
  calls:
    activities:
      - humanDesk.notifyStep.v1
      - humanDesk.observeStep.v1
      - humanDesk.openStep.v1
      - humanDesk.recordReport.v1
      - humanDesk.recordStep.v1
      - humanDesk.withdrawWaiter.v1
      - messaging.publishOwner.v1
  receives:
    signals:
      - humanDesk.reportReceived.v1
      - humanDesk.stepCancelled.v1
      - humanDesk.stepWithdrawn.v1
---

# feature-human-desk (feature)

One workflow coordinates every assignment waiting for the same human action, so shared steps
stay open until verification succeeds or the step is cancelled.

## Boundary

The workflow drives the handover domain. Activities own stored evidence, assignment checks,
delivery and the closing transaction, including late reports and waiter notifications.

## Interface

The `./workflows` entry exposes `humanDesk.HumanStepWorkflow.v1` for one `HumanStepStart`
at `hs/<stepId>`. It returns the committed `VerifiedHumanOutcome`. Only a met external
observation can prove completion. An owner decline or the final withdrawal cancels the step.

## State

One queue serializes scoped signals and observation results. Signals received during a check
precede its result. Due checks precede reminders on a tie. After draining, the workflow can
continue with its machine state, pinned schedule, deadlines, sequences and evidence counts.
