---
kind: feature
name: human-desk
purpose: Coordinate human-only steps, and decide desk conversations and what an interpretation may claim.
owner: core
imports: []
tables:
  owns: [citations, approvals, step_up_challenges, release_receipts, privileged_grants]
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
entries: ["./activities", "./workflows"]
activities:
  imports: [contracts, domain-ledger, kernel, platform-db]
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

**Human steps.** One workflow coordinates every assignment waiting for the same human action, so shared steps
stay open until verification succeeds or the step is cancelled.

**Desk conversations.** The desk captures citations with the ledger domain and verifies their channel against the authenticated session at storage. It decides how an admitted interpretation proceeds and what can be recovered from authorized facts.

## Boundary

### Human steps

The workflow drives the handover domain. Activities own stored evidence, assignment checks,
delivery and the closing transaction, including late reports and waiter notifications.

### Desk conversations

- **Owns:** conversation transitions, clock arithmetic, the stored summary projection and validation of proposed claims and drafts.
- **Uses:** work status, ledger briefings, messages and the verbatim citation rules.
- **Relies on:** the consumer to serialize committed inputs, resolve eligible recipients, verify fresh disclosure grants, and preserve labels, provenance and source references. The consumer binds publication and notices, admission, fenced composition and release. A draft grants no authority.

## Interface

### Human steps

The `./workflows` entry exposes `humanDesk.HumanStepWorkflow.v1` for one `HumanStepStart`
at `hs/<stepId>`. It returns the committed `VerifiedHumanOutcome`. Only a met external
observation can prove completion. An owner decline or the final withdrawal cancels the step.

### Desk conversations

`./activities` exports `captureCitation(context, activity, input, provenance)`. It hashes the exact text, checks it with the ledger domain and returns the stored citation ID. Storage verifies the caller and owner channel.

`./activities` also exports `deskTransition`, `buildDeskSummary`, `validateInterpretation` and `validateDraft`. Inputs are authorized and scoped to one item and pipeline. Model output is untrusted. The validators reject malformed Unicode in proposed text. Transition effects are intents for the caller.

Summaries report each omission with its count and flag sections the ledger did not load at the requested depth. Unloaded lists are absent. Partial decisions and open human steps remain visible. Spend must be complete, directly measured and limited to the item. Known zero spend is a fact. A briefing with only unknowns and metadata is unavailable.

## State

### Human steps

One queue serializes scoped signals and observation results. Signals received during a check
precede its result. Due checks precede reminders on a tie. After draining, the workflow can
continue with its machine state, pinned schedule, deadlines, sequences and evidence counts.

### Desk conversations

While waiting for replies, the desk replaces `budgetDue` with `liveDue` and the remaining active time. It restores the active deadline when composition resumes. A redirect to the current assignment and run returns `invalid_transition` and leaves the recipient open. The consumer supplies trusted time, applies transitions in order and persists each new state and its effects together.
