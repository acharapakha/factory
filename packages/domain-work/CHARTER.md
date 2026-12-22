---
kind: domain
name: work
purpose: The rules of a work item's life, from intake record through its graph of stages and tasks to its outcome.
owner: core
imports: [kernel, contracts]
external:
  - { name: yaml, verdict: direct, reason: "read work-type packs in tests", dev: true }
  - { name: "@acharapakha/statechart", verdict: direct, reason: "simulate pack test events", dev: true }
entries: ["."]
machines: [intake_record, item, stage_traversal, task, follow_up]
---

# domain-work (domain)

Decides how a work item moves: which intake records may be admitted, which stage or task comes next, when a human checkpoint blocks, how edges are counted and capped, and how linked items wait for each other. It exists so the workflow that runs an item only interprets decisions and never makes them.

## Boundary

- **Owns:** intake records and admission, items, stage traversals, tasks (assignments), follow-up proposals, edge counters and caps, item links and lineage depth, joins.
- **Does not own:** runs and turns (`domain-runs`), effect operations and receipts (`domain-effects`), gate verdicts (`domain-decisions`; they arrive here as events), leases (`domain-leases`), steer messages (`domain-channel`), the work-type data itself (packs).
- **May import:** `kernel`, `contracts` (types only so far). Pure: no I/O, no Temporal, no SQL, no clock, randomness or locale (check C4).

## Interface

- `intakeTransition`, `itemTransition`, `stageTransition`, `taskTransition`, `followUpTransition`: each a kernel `Transition<State, Event, WorkEffect, InvalidTransition>` over its machine, with the state and event unions exported beside it. An event a state does not accept, or one whose guards all fail, returns `{ rejected: "invalid_transition", state, event }`, never a silent no-op. A state carries only its own data; guards are computed from the state and the event.
- Exported beside them: the value types their states and events carry (`IntakeRecordRef`, `TraversalRef`, `WorkTypeRef`, `FollowUpProposal`, outcomes and reasons) and `InvalidTransition`.
- `WorkEffect`: the closed union of what a transition asks the interpreter to do. Activities (admission and stage runtime selection, fencing a traversal's runs, creating assignments, requesting gates, a check-in assessment, voiding approvals, admitting a linked follow-up), Rule W releases (`release_turn_slot` and `release_run_leases` on entering every task wait; a human step declared as a verification hold keeps the leases), cancels of tasks, runs and human steps, a signal to each linked waiter, an event for the item, the observe-window timer, and facts (`WorkFact`, such as the wait-for edge of a queued lease) recorded beside the transition.
- Cancel reaches every child: a cancelled item emits `cancel_task` for each open task its `human_cancel` event names, and voids its approvals; a cancelled task emits `cancel_run` for its run and `cancel_human_step` for an open human step.
- A revocation affects a traversal when it names any artifact digest of the traversal's runtime set. Every entry into `gating` requests the gates, also for a failed outcome. `runtime_available` is delivered to both the blocked traversal and the parked item.
- Every terminal outcome of an item names its linked waiters: `linked_resumed` (with the updated criteria and inputs, which the waiting task keeps for its next run) or `linked_superseded` (with the replacing items) as the delivered outcome says, `linked_ended_unresolved` otherwise.
- `admit(record: IntakeRecord, manifest: ItemManifestRef): Result<AdmittedItem, AdmissionRejection>`: structural shape only. A record that already admitted an item is refused as `already_admitted`, a manifest of another project as `project_mismatch`; an admitted item carries what the intake machine's `admission_selected` event needs.
- `validateWorkType(definition: WorkDefinition): Result<ValidWorkType, readonly DefinitionError[]>`: takes the contracts `WorkDefinition` and returns a `ValidWorkType`: a deep-frozen plain-data copy (made without globals, refusing non-JSON values) behind a nominal type that only `validateWorkType` can make (no spread or literal passes for it), read through `.definition`; structural shape only, every error reported. Refuses no stages, a duplicate stage, an undeclared initial stage, an edge leaving or entering an undeclared stage, a duplicate required output or edge, a broken cap or on-cap chain, an undeclared termination outcome, a spawn without a matching route admission rule, and a transition limit that is not a positive safe integer. The full pack rules stay with the contracts pack validator.
- `resolveRoutingOutcome(exited, signals)` turns an exited traversal and its classified findings, shipping disposition, or remediation disposition into a routing outcome and reason. Missing classifications or contradictory verdicts escalate. Traversal failures take precedence over shipping, shipping over remediation, and remediation over stage findings.
- Routing after a traversal exits reads only a `ValidWorkType`: `candidateEdges(def, stage, outcome)` lists the edges leaving the stage on the outcome; `route` escalates with `no_route` when there are none, takes the only one, or asks the chooser (`choose`) and takes its answer, refusing one it was not offered with `not_a_candidate`. Each edge taken adds one to its counter (`EdgeCounters`, workflow state passed in and returned). An edge at its cap, raised by owner `EdgeExtension`s that keep the count, takes its on-cap edge instead (following the chain past any capped on-cap edge), never a silent skip; a capped edge's counter does not rise, and the decision's `capped` records the hit; a stage transition past `limits.maxTransitions` escalates with `max_transitions`. The decision carries what the transition record needs: from, edge, chosen by, capped edges, counters.
- `spawnOnAsk` binds a spawn on an ask to the stage's edge for its target, or refuses it with `no_edge_for_spawn`, and counts it like any route; a laddered ask counts its edge once, at step 1, and a later step takes the edge step 1 took (`firstStep`) uncounted. A spawn whose cap redirects it onto a stage edge is held to `limits.maxTransitions` like a route. Counting each spawn intent once on a replay is the caller's: intents are unique by `(requestIdentity, ladderStep)`.
- `childLineageDepth` gives a spawned item its depth (root 0, one per spawn) or refuses it with `depth_exceeded` past the limit; `addWaitForEdge` adds a wait to the project's wait-for graph or refuses it with `wait_cycle` and the cycle it would close. Escalating either is the caller's.
- Still to come with its own change: joins.

## State

Machines `intake_record`, `item`, `stage_traversal`, `task` and `follow_up`: the files in `machines/`, with their transition tables generated into `src/machines/` by `sim gen`. Nothing is stored here; the interpreting workflow holds the states.

## Language

- **Item**: one unit of work the factory owns from admission to outcome. _Avoid_: ticket, job.
- **Intake record**: an inbound request before admission. _Avoid_: event, issue.
- **Stage**: a step of a work type's graph. _Avoid_: phase.
- **Traversal**: one pass of an item through a stage; a rework edge back into the stage starts a new one.
- **Task** (assignment): one role's piece of work inside a traversal, run by successive runs.
- **Wait**: a task state that holds no turn slot and no run lease (Rule W).
- **Follow-up**: a linked item an outcome proposes; it starts only when the owner accepts it.
