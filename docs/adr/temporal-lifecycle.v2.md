---
id: ADR-0021
feature: temporal-lifecycle
version: 2
status: accepted
date: 2026-12-22
repos: [factory]
supersedes: temporal-lifecycle.v1.md
superseded_by: null
related: [ADR-0001, ADR-0003, ADR-0005, ADR-0006, ADR-0016, ADR-0017, ADR-0022, ADR-0023, ADR-0027, ADR-0032]
knowledge_links: []
---

# ADR-0021: Eight pure machines, interpreted by three workflow types on build-pinned Temporal workers

Source: architecture review, 2026-12; core lifecycle design and its Temporal probes, 2026-12.

## What changed from v1

- **Replay compares arguments.** v1 said replay CI does not compare activity arguments, so an argument change needed a new activity name or a patch marker. Replay CI now runs an argument guard that fails on any changed command input (below).
- **`patched()` is not built.** v1 kept patch markers as the fallback. Every probe of the pinned-build path passed, so the fallback is dropped.
- **Migration uses `AUTO_UPGRADE` once.** v1 said this design does not use `AUTO_UPGRADE`. A migration's continue-as-new now uses it as its initial versioning behaviour (ADR-0006).
- **Four checks moved from UNVERIFIED to verified:** continue-as-new onto a new build, a human step surviving its parent's continue-as-new, a single-attempt activity never retried by the server, and unversioned runner workers serving pinned workflows.
- **Retirement waits for drain,** and a pinned item is told to park while its build's workers still run.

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

- **Three workflow types interpret them.** Each one is owned by a feature (ADR-0003), and each runs one loop: wait for the next event, call the domain's `transition`, then run its effects in order, each result queued as the next event.
  - `WorkItemWorkflow`, ID `wi/<itemId>`, started by signal-with-start. It runs the intake record, item, traversals, tasks, edge counters and effect operations.
  - `RunWorkflow`, ID `run/<runId>`. It is a child of the item with parent close policy `request cancel`, and it runs the run machine and the turn sub-machine.
  - `HumanStepWorkflow`, ID `hs/<stepId>`. It is a child with parent close policy `abandon`, so it survives the parent's continue-as-new and stays reachable by its ID. Cancelling an item cancels it explicitly.
  - `ReconcileWorkflow` runs once per project on a schedule. It only flags divergence and never advances control state. `PromotionWorkflow` is ADR-0016's.
- **Tasks are state, not child workflows.** A stage's task fan-out lives inside `WorkItemWorkflow`, and its work runs as activities. Each run is still its own child `RunWorkflow`, because the run is the unit that needs its own history, ID and cancel. Revisit if one stage's fan-out would push a traversal past `item.history_soft_limit` before its boundary; a per-stage event budget test makes that visible.
- **Messages in and out.** Owner commands arrive as the one Update `pipeline.ownerCommand.v1` (ADR-0027). A command aimed at a run carries its `runId`; the item validates it and forwards it to the run as one signal, `session.runCommand.v1` (`stop`, `cancel`, `resume`), so `RunWorkflow` has no Update handler. The machines name asynchronous facts by logical event; on the wire each is a signal declared once in `contracts` and listed in ADR-0027's table, which names sender and receiver:
  - `mailbox.wake` is `session.mailboxReady.v1` (messaging outbox dispatcher → `RunWorkflow`);
  - `run.fenced` is `session.runFenced.v1` (`WorkItemWorkflow` → `RunWorkflow`);
  - intake is `pipeline.intakeReceived.v1` (bound ingress dispatcher → `WorkItemWorkflow`);
  - a human report is `humanDesk.reportReceived.v1` (human desk dispatcher → `HumanStepWorkflow`);
  - a release approval is `releases.approvalResolved.v1` (declared approval dispatcher → `PromotionWorkflow`).
  - `external.observed` is not a signal: it is the result of the `humanDesk.observeStep.v1` activity, which `HumanStepWorkflow` calls itself.
  - `lease.granted`, an item's `approval.resolved`, `runtime.revoked`, `migration.required` and `linked.*` have no wire declaration yet. Each gets one in ADR-0027's table before its workflow ships; until then C6 fails on the name (ADR-0027).
- **Determinism rules:**
  - Workflows import only `kernel`, `contracts`, their own domains and the workflow runtime.
  - Workflows never branch on a ledger read. They branch only on activity results in history.
  - Promotion pointers are read only inside the selection activities (ADR-0006).
  - Activity results carry IDs, references and digests. They never carry content, tokens or credentials.
  - Clock and randomness come through `kernel`.
- **Activity retries.** `session.runTurn` (the model turn on a host) and `effect.dispatch` on a non-idempotent step run with at most one attempt: a lost turn is recovered by a new attempt under a new fence (ADR-0005), and an ambiguous dispatch is probed (ADR-0023), never retried by Temporal. Control-plane checkpoint activities retry without limit with backoff, so a Postgres outage holds the turn rather than failing it.
- **Continue-as-new:**
  - `WorkItemWorkflow` continues-as-new only at a stage boundary with no open child run, once history passes `item.history_soft_limit` or the server suggests it.
  - `RunWorkflow` continues-as-new every `run.turns_per_history` committed turns (default 50), only between turns.
  - Both carry their machine states, `effectSeq` and timers as absolute deadlines, so a timer restarts from its deadline. `effectSeq` keeps ledger fact identities from restarting. The identity is ADR-0032's UUIDv5 over `(namespace, projectId, workflowType, ownerId, effectKey)`; `effectSeq` is only the counter inside `effectKey`.
  - An ordinary continue-as-new never changes build. A move onto a new build is a migration: a continue-as-new with initial versioning behaviour `AUTO_UPGRADE` and an `ItemMigration` record (ADR-0006).
- **Interrupts.** Stop, cancel and `run.fenced` are one parent-level interrupt, serialized against the checkpoint (ADR-0005).
- **Worker versioning.** Workflow workers run with the Worker Deployments API and `PINNED` behaviour, set on every workflow and as the worker default. An execution stays on the build it started on, and new executions start on the current build. A human-step child is pinned to the build its parent was on when the child started.
- **Runners are not versioned.** Host-activity workers on `run.<hostId>` queues join no deployment. Activities are versioned by contract name (`.vN`), and a pinned workflow's activities reach unversioned runners on its own queue.
- **Deploy order:**
  1. Start the new build's workers.
  2. Set the version current, retrying until the server accepts it. A version registers only after its workers have polled.
  3. Keep the old build's workers running until the version is drained. A pinned execution whose build has no worker waits; it never moves.
- **Retirement.** Before a build's workers stop, each item pinned to it is sent `migration.required`; it either migrates or enters `parked_migration` on its own build's code. Retirement refuses while the version is not `DRAINED`. Open human-step children count as pinned work on their start build (inferred from the child's pin; not yet probed).
- **Replay gate, three parts:**
  1. **Self-replay:** every workflow test replays its own history against the same code. Required on every pull request.
  2. **Argument guard:** replay runs with a workflow outbound interceptor on activity schedules, child starts, signals and continue-as-new. It reports each command's input digest through a sink delivered during replay, and the gate compares it, per command, with the digest of the input recorded in history. A mismatch fails and names the command, its sequence number, its history event and both digests. The guard hashes with the worker's own payload converter, after decoding history payloads.
  3. **Compatibility class:** CI replays the released builds' recorded histories against the change, with the guard, and records `replay_compatible` or `new_build_required`. It is evidence, not a failure: every deploy is a new pinned build, so a new build never runs old executions. A build may take over another build's pinned executions (a hotfix by versioning override) only if it is `replay_compatible` with every recorded history of that build. The release record stores the class.
  - An activity whose input schema changes incompatibly still gets a new versioned name, which plain replay catches.

## Alternatives considered

- **A child workflow per task.** Rejected. A spike measured six child workflows at about 4.5 times the history of six activities (98–107 events and about 16 KB against 26 events and 3.6 KB), plus about 20 to 210 ms per stage at p50. Children buy their own ID, reset and cancel, which tasks do not need.
- **`patched()` markers as the versioning tool or its fallback.** Not built. Pinned builds won because a build's code never needs branches for histories that older builds started, and every step of the pinned-build path passed its probe.
- **Plain replay alone.** Rejected. A probe showed it passes a build in which only an activity's or a child's arguments changed.
- **Versioned runner workers.** Not needed. A probe showed activities of workflows pinned to the current build and to an older build both reach an unversioned runner.
- **Lifecycle logic in workflow code.** Rejected. It cannot be simulated or validated without Temporal, and a missed event would be dropped silently.

## Consequences

- Old builds keep their workers until each item drains, migrates or parks, so two live builds are normal.
- An open human step keeps its start build from draining until it closes, even after its parent migrated.
- `AUTO_UPGRADE` as an initial versioning behaviour is marked experimental in the SDK. The migration check is re-run on every SDK or server upgrade.
- The argument guard needs the worker's converter and codec. With a payload codec, the guard decodes history payloads before hashing (UNVERIFIED with a codec configured).
- The guard compares only commands present on both sides; a changed number of commands is plain replay's job. Local activities, timers, Updates and Nexus are not covered; none carries an effect.
- `item.history_soft_limit` has a proposed value (10k events) that is UNVERIFIED. A run turn calls about eight activities, so 50 turns project to about 1 500 events; per-turn and per-stage event budget tests settle both.

## Seam or foundational

Foundational. The pure machines, the three workflow types, the determinism rules and the pinned-build deploy rule are what the rest of the system is built on. The history limits (`item.history_soft_limit`, `run.turns_per_history`) are settings.

## How it's enforced and tested

- Every machine file passes `validate` and the scenario simulations. Each use case runs as an event sequence through the pure reducers, plus one rejected sequence per machine.
- Lint and the bundle check keep workflow imports inside the allowed set (ADR-0002, ADR-0003).
- The replay gate above runs in its own CI job on changes to workflow code or the domains it uses, and on `main`.
- A workflow compatibility suite runs two real builds on the local stack, on `main`, nightly and on changes to the lifecycle packages.
- Verified by probes on Temporal server 1.33 and TypeScript SDK 1.28:
  - `PINNED` holds: in-flight executions stay on their build, and new ones start on the current build.
  - Without its build's workers, a pinned execution waits.
  - A version registers only after its workers poll.
  - Replay catches changed command sequences and changed activity types. It does not catch changed arguments, of activities or of children; the argument guard fails both, and passes the unchanged build. The interceptor sees all four command kinds during replay.
  - A plain continue-as-new stays on its build. A continue-as-new with `AUTO_UPGRADE` lands on the current build with its state carried, and the new run is pinned there. `targetWorkerDeploymentVersionChanged` turns true in a run once a newer build is current.
  - An abandon-policy child stays running after its parent's continue-as-new, and the parent's next run reaches it by ID.
  - An activity with at most one attempt whose worker is killed is not started again; the workflow gets a `TimeoutFailure`, about 14 s after the kill with a 4 s start-to-close timeout.
  - Unversioned runner workers receive activities from workflows pinned to the current build and to an older one.
- UNVERIFIED, each settled by the compatibility suite on the exact server and SDK:
  - an item whose build is retired is reported as parked, not as a nondeterminism error;
  - an open human-step child keeps its build from draining after its parent migrated;
  - ramping, which this design does not use.
