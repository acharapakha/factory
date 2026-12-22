---
id: ADR-0021
feature: temporal-lifecycle
version: 1
status: superseded
date: 2026-12-22
repos: [factory]
supersedes: null
superseded_by: temporal-lifecycle.v2.md
related: [ADR-0001, ADR-0003, ADR-0005, ADR-0006, ADR-0016, ADR-0017, ADR-0022, ADR-0023, ADR-0027, ADR-0032]
knowledge_links: []
---

# ADR-0021: Eight pure machines, interpreted by three workflow types on build-pinned Temporal workers

Source: architecture review, 2026-12.

## Context

An item lives for days: intake, stages, tasks, runs, human steps, effects and leases. Workflows that run that long have to survive restarts, deploys and new builds. They also have to replay deterministically. The review found lifecycle logic spread across workflow code, flags and ad hoc waits. It also found no tested answer to how a running item survives a deploy.

## Decision

- **Eight machines, all pure** `(state, event) → (state, effects[])`. They hold no Temporal, SQL or connector code. Any event a state does not list is rejected with a typed `invalid_transition{state, event}`. No event is ignored silently.

| Machine                   | Domain     | States (final in italics)                                                                                                                                       |
| ------------------------- | ---------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Intake record             | `work`     | `observed`, `held`, `admitting`, _`admitted`_, _`dismissed`_, _`refused_depth`_                                                                                 |
| Item                      | `work`     | `received`, `triaging`, `awaiting_type`, `ready`, `running`, `paused`, `parked_migration`, `parked_runtime`, `delivered`, _`closed`_, _`failed`_, _`cancelled`_ |
| Stage traversal           | `work`     | `pending`, `resolving_runtime`, `blocked_runtime`, `planning`, `running`, `gating`, _`exited`_                                                                  |
| Task                      | `work`     | `pending`, `ready`, `running`, eight `waiting_*` states, _`done`_, _`failed`_, _`cancelled`_                                                                    |
| Run, with attempts        | `runs`     | 16 states, from `requested` to _`completed`_, _`failed`_, _`superseded`_, _`cancelled`_ (ADR-0005)                                                              |
| Human-only step           | `handover` | `preparing`, `with_human`, `reported`, `verifying`, _`done`_, _`cancelled`_                                                                                     |
| Effect operation and step | `effects`  | ADR-0023                                                                                                                                                        |
| Verification lease        | `leases`   | `held_by_run`, `held_for_verification`, `release_pending`, `resetting`, `available`, `quarantined`                                                              |

- **Three workflow types interpret them.** Each one is owned by a feature (ADR-0003):
  - `WorkItemWorkflow`, ID `wi/<itemId>`, started by signal-with-start. It runs the intake record, item, traversals, tasks, edge counters and effect operations.
  - `RunWorkflow`, ID `run/<runId>`. It is a child of the item with parent close policy `request cancel`, and it runs the run machine and the turn sub-machine.
  - `HumanStepWorkflow`, ID `hs/<stepId>`. It is a child with parent close policy `abandon`, so it survives the parent's continue-as-new. Cancelling an item cancels it explicitly.
  - `ReconcileWorkflow` runs once per project on a schedule. It only flags divergence and never advances control state. `PromotionWorkflow` is ADR-0016's.
- **Tasks are state, not child workflows.** A stage's task fan-out lives inside `WorkItemWorkflow`, and its work runs as activities. Each run is still its own child `RunWorkflow`.
- **Messages in and out.** Owner commands arrive as the one Update `pipeline.ownerCommand.v1` (ADR-0027). The machines name asynchronous facts by logical event; on the wire each is a signal declared once in `contracts` and listed in ADR-0027's table, which names sender and receiver:
  - `mailbox.wake` is `session.mailboxReady.v1` (messaging outbox dispatcher → `RunWorkflow`);
  - `run.fenced` is `session.runFenced.v1` (`WorkItemWorkflow` → `RunWorkflow`);
  - intake is `pipeline.intakeReceived.v1` (bound ingress dispatcher → `WorkItemWorkflow`);
  - a human report is `humanDesk.reportReceived.v1` (human desk dispatcher → `HumanStepWorkflow`);
  - a release approval is `releases.approvalResolved.v1` (declared approval dispatcher → `PromotionWorkflow`).
  - `external.observed` is not a signal: it is the result of the `humanDesk.observeStep.v1` activity, which `HumanStepWorkflow` calls itself.
  - `lease.granted`, an item's `approval.resolved`, `runtime.revoked` and `linked.*` have no wire declaration yet. Each gets one in ADR-0027's table before its workflow ships; until then C6 fails on the name (ADR-0027).
- **Determinism rules:**
  - Workflows import only `kernel`, `contracts`, their own domains and the workflow runtime.
  - Workflows never branch on a ledger read. They branch only on activity results in history.
  - Promotion pointers are read only inside the selection activities (ADR-0006).
  - Activity results carry IDs, references and digests. They never carry content, tokens or credentials.
  - Clock and randomness come through `kernel`.
- **Continue-as-new:**
  - `WorkItemWorkflow` continues-as-new only at a stage boundary with no open child run, once history passes `item.history_soft_limit`.
  - `RunWorkflow` continues-as-new every `run.turns_per_history` turns (default 50).
  - `effectSeq` is carried across, so ledger fact identities do not restart. The identity is ADR-0032's UUIDv5 over `(namespace, projectId, workflowType, ownerId, effectKey)`; `effectSeq` is only the counter inside `effectKey`.
  - A move onto a new build is a recorded continue-as-new with an `ItemMigration` record (ADR-0006).
- **Interrupts.** Stop, cancel and `run.fenced` are one parent-level interrupt, serialized against the checkpoint (ADR-0005).
- **Worker versioning.** Workers run with the Worker Deployments API and `PINNED` behaviour. An execution stays on the build it started on, and new executions start on the current build.
- **Deploy order:**
  1. Start the new build's workers.
  2. Set the version current, retrying until the server accepts it. A version registers only after its workers have polled.
  3. Keep the old build's workers running until the version is drained. A pinned execution whose build has no worker waits; it never moves.
- **Argument guard.** Replay CI does not compare activity arguments. A change to an activity's arguments therefore takes a new versioned activity name (`.v2`) or a patch marker.

## Alternatives considered

- **A child workflow per task.** Rejected. A spike measured six child workflows at about 4.5 times the history of six activities, plus about 20 to 210 ms per stage at p50. Children buy their own ID, reset and cancel, which tasks do not need.
- **`patched()` markers as the main versioning tool.** Kept as the fallback on the same `itemManifest.workflowBuild` field. Pinned builds won because a build's code never needs branches for histories that older builds started.
- **Lifecycle logic in workflow code.** Rejected. It cannot be simulated or validated without Temporal, and a missed event would be dropped silently.

## Consequences

- Old builds keep their workers until each one drains, migrates or parks, so two live builds are normal.
- A build can be retired only after the retirement checks (ADR-0016). Until then, a pinned item whose build has no worker sits waiting. The factory has to detect that and report it as `parked_migration`.
- `item.history_soft_limit` has a proposed value (10k events) that is UNVERIFIED. It is settled by measuring history growth on real items.

## Seam or foundational

Foundational. The pure machines, the three workflow types and the determinism rules are what the rest of the system is built on. The history limits (`item.history_soft_limit`, `run.turns_per_history`) are settings. `patched()` markers are a fallback, not a configured alternative.

## How it's enforced and tested

- Every machine file passes `validate` and the scenario simulations. Each use case runs as an event sequence through the pure reducers, plus one rejected sequence per machine.
- Lint and the bundle check keep workflow imports inside the allowed set (ADR-0002, ADR-0003).
- Replay CI replays recorded histories against their own build and fails on any nondeterminism error.
- Verified by a spike on Temporal server 1.33 and TypeScript SDK 1.28:
  - `PINNED` holds: in-flight executions stay on their build, and new ones start on the current build.
  - Without its build's workers, a pinned execution waits.
  - A version registers only after its workers poll.
  - Replay catches changed command sequences and changed activity types. It does not catch changed arguments.
- UNVERIFIED, each settled by the workflow compatibility suite on the exact server and SDK:
  - continue-as-new onto a new build;
  - a `HumanStepWorkflow` staying addressable across its parent's continue-as-new;
  - an item on build A that waits without workers being reported as parked, not as a nondeterminism error;
  - `AUTO_UPGRADE` and ramping, which the spike did not try and this design does not use.
