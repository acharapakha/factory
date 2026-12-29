---
kind: domain
name: work
purpose: The rules of a work item's life, from intake record through its graph of stages and tasks to its outcome.
owner: core
imports: [kernel, contracts]
external:
  - { name: yaml, verdict: direct, reason: "read work-type packs in tests", dev: true }
entries: ["."]
machines: [intake_record, item, stage_traversal, task, follow_up, check_in_trigger, check_in_action, delegation]
---

# domain-work (domain)

Decides how a work item moves: which intake records may be admitted, which stage or task comes next, when a human checkpoint blocks, how edges are counted and capped, and how linked items wait for each other. It exists so the workflow that runs an item only interprets decisions and never makes them.

## Boundary

- **Owns:** intake records and admission, candidate ordering and readiness, items, stage traversals, tasks (assignments), follow-up proposals, edge counters and caps, item links and lineage depth, joins, check-in gates.
- **Does not own:** runs and turns (`domain-runs`), effect operations and receipts (`domain-effects`), gate verdicts (`domain-decisions`; they arrive here as events), leases, steer messages (`domain-channel`), the work-type data itself (packs).
- **May import:** `kernel`, `contracts` (types and check-in input validation). Pure: no I/O, no Temporal, no SQL, no clock, randomness or locale (check C4). Generated work transitions use the kernel transition helper.

## Interface

- `intakeTransition`, `itemTransition`, `stageTransition`, `taskTransition`, `followUpTransition`: each a kernel `Transition<State, Event, WorkEffect, InvalidTransition>` over its machine, with the state and event unions exported beside it. An event a state does not accept, or one whose guards all fail, returns `{ rejected: "invalid_transition", state, event }`, never a silent no-op. A state carries only its own data; guards are computed from the state and the event.
- `checkInTriggerTransition` collects against one designated turn and a fixed cutoff, marks the head ready for assessment, and invalidates collection or assessment on cancellation. `checkInActionTransition` applies a single assessment or verified owner decision. Advice applies only after its scoped acceptance. The interpreter retains the queue, serializes gate and item events, and verifies the authority of host observations and receipts.
- Exported beside them: the value types their states and events carry (`IntakeRecordRef`, `TraversalRef`, `WorkTypeRef`, `FollowUpProposal`, outcomes and reasons) and `InvalidTransition`.
- `WorkEffect`: the closed union of what a transition asks the interpreter to do. Activities (admission and stage runtime selection, fencing a traversal's runs, creating assignments, requesting gates, a check-in assessment, voiding approvals, admitting a linked follow-up), Rule W releases (each task wait releases the turn slot and either releases run leases or transfers them to a declared verification step, which releases them on exit), cancels of tasks, runs and human steps, a signal to each linked waiter, an event for the item, the observe-window timer, and facts (`WorkFact`, such as the wait-for edge of a queued lease) recorded beside the transition.
- A cancelled item is `stopping` until its interpreter reports that nothing it started is open. Then it is `cancelled`. A completion or a failure that came first counts instead, because a sent merge can't be taken back.
- Cancel reaches every child: a cancelled item emits `cancel_task` for each open task its `human_cancel` event names, and voids its approvals; a cancelled task emits `cancel_run` for its run and `cancel_human_step` for an open human step.
- A revocation affects a traversal when it names any artifact digest of the traversal's runtime set. Every entry into `gating` requests the gates, also for a failed outcome. `runtime_available` is delivered to both the blocked traversal and the parked item.
- Every terminal outcome of an item names its linked waiters: `linked_resumed` (with the updated criteria and inputs, which the waiting task keeps for its next run) or `linked_superseded` (with the replacing items) as the delivered outcome says, `linked_ended_unresolved` otherwise.
- `admit(record: IntakeRecord, manifest: ItemManifestRef): Result<AdmittedItem, AdmissionRejection>`: structural shape only. A record that already admitted an item is refused as `already_admitted`, a manifest of another project as `project_mismatch`; an admitted item carries what the intake machine's `admission_selected` event needs.
- `orderCandidates` orders normalized queue candidates by priority (none last), creation time and key, with the source IDs in `first` ahead of the others of their priority, and refuses malformed entries, conflicting identities and closed dependencies listed as open tickets. `assessCandidate` derives readiness from tracker facts and local tries. A key alias must agree with the source ID's fact.
- `kindOfWork({ definition, stageBindings })` classifies a kind by its stages as a change or report, or gives one sentence why it can't run.
  A report runs one researcher per stage and declares no gates or effects.
  A change has the stage `implement` with the role `lead` and the stage `ship` with the ship gate.
  A single writer may pass through `review` with the role `validator`, in which case no way leads to `ship` around it.
  With two writers, `secondWriter` names the other `lead` stage.
  Each writer passes directly to the next stage in order, from `implement` through the second writer and `review` to `ship`.
  A return for correction goes to the second writer and a review after a join goes to `review`.
  Only `ship` may end the work successfully.
  Outputs, checkpoints, completion predicates, parallel agents and other gates are not carried yet.
- `changeSize(files)` counts the added source lines and the parts of the repository of a change, without tests and generated files.
  `isBigChange(files)` is true for more than 600 lines or at least three parts: two reviewers then look at it at once.
  `secondReviewer(assignmentId)` names the assignment of the second.
- `isPlanTitle` tells whether a ticket's title asks for a plan: it starts with `Plan:`.
- `selectLabeledWorkType` matches exact work type IDs and refuses conflicts or choices that omit a required stage.
  `isReadOnlyWorkType` identifies kinds with only researcher stages and no writing permissions, gates or merges.
- `readSuggestions(findings)` gives the 0 to 3 `Suggestion`s of the one closed `json` block in a retro report's findings, or `undefined` if the block is missing, doubled, not JSON or of another form. All texts are filled in, `happened` names at least one ticket, and only the kind `factory` may have `own`. Nothing is repaired.
- `validateWorkType(definition: WorkDefinition): Result<ValidWorkType, readonly DefinitionError[]>`: takes the contracts `WorkDefinition` and returns a `ValidWorkType`: a deep-frozen plain-data copy (made without globals, refusing non-JSON values) behind a nominal type that only `validateWorkType` can make (no spread or literal passes for it), read through `.definition`; structural shape only, every error reported. Refuses no stages, a duplicate stage, an undeclared initial stage, an edge leaving or entering an undeclared stage, a duplicate required output or edge, a broken cap or on-cap chain, an undeclared termination outcome, a spawn without a matching route admission rule, and a transition limit that is not a positive safe integer. The full pack rules stay with the contracts pack validator.
- `resolveRoutingOutcome(exited, signals)` turns an exited traversal and its classified findings, shipping disposition, or remediation disposition into a routing outcome and reason. Missing classifications or contradictory verdicts escalate. Traversal failures take precedence over shipping, shipping over remediation, and remediation over stage findings.
- Routing after a traversal exits reads only a `ValidWorkType`: `candidateEdges(def, stage, outcome)` lists the edges leaving the stage on the outcome; `route` escalates with `no_route` when there are none, takes the only one, or asks the chooser (`choose`) and takes its answer, refusing one it was not offered with `not_a_candidate`. Each edge taken adds one to its counter (`EdgeCounters`, workflow state passed in and returned). An edge at its cap, raised by owner `EdgeExtension`s that keep the count, takes its on-cap edge instead (following the chain past any capped on-cap edge), never a silent skip; a capped edge's counter does not rise, and the decision's `capped` records the hit; a stage transition past `limits.maxTransitions` escalates with `max_transitions`. The decision carries what the transition record needs: from, edge, chosen by, capped edges, counters.
- `spawnOnAsk` binds a spawn on an ask to the stage's edge for its target, or refuses it with `no_edge_for_spawn`, and counts it like any route; a laddered ask counts its edge once, at step 1, and a later step takes the edge step 1 took (`firstStep`) uncounted. A spawn whose cap redirects it onto a stage edge is held to `limits.maxTransitions` like a route. Counting each spawn intent once on a replay is the caller's: intents are unique by `(requestIdentity, ladderStep)`.
- `childLineageDepth` gives a spawned item its depth (root 0, one per spawn) or refuses it with `depth_exceeded` past the limit; `addWaitForEdge` adds a wait to the project's wait-for graph or refuses it with `wait_cycle` and the cycle it would close. Escalating either is the caller's.
- `delegationTransition` models one implementation traversal. Start in `writing` with round zero and the item's admitted helper count. A published final request pins the decision. Admission checks folded roots for overlap and uses `delegationReviewStage(workType)` with the definition’s edges and the stage bindings. The only passed edge from `implement` must lead to a validator named `review`, the stage where shipping checks for a missing answer. In `helping` the next part is at `ends.length`. A refusal permits one solo result. A writer may stop with `needs_split` or `writer_failed`. The interpreter owns request replay, sealing (including renames and symlink targets), timers and proof that runs ended. `delegationDefaults` keeps the draft setting off.
- Still to come with its own change: joins.

## State

Machines `intake_record`, `item`, `stage_traversal`, `task`, `follow_up`, `check_in_trigger`, `check_in_action` and `delegation`: the files in `machines/`, with their transition tables generated into `src/machines/` by `sim gen`. Nothing is stored here; the interpreting workflow holds the states.

## Language

- **Item**: one unit of work the factory owns from admission to outcome. _Avoid_: ticket, job.
- **Candidate**: a queued external work entry considered for admission, before an intake record exists.
- **Intake record**: an inbound request before admission. _Avoid_: event, issue.
- **Stage**: a step of a work type's graph. _Avoid_: phase.
- **Traversal**: one pass of an item through a stage; a rework edge back into the stage starts a new one.
- **Task** (assignment): one role's piece of work inside a traversal, run by successive runs.
- **Wait**: a task state that holds no turn slot and no run lease (Rule W).
- **Follow-up**: a linked item an outcome proposes; it starts only when the owner accepts it.
