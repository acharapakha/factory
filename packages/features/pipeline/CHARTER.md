---
kind: feature
name: pipeline
purpose: Work item lifecycle workflow interpreting work and effects domain machines.
owner: core
imports: []
machines: [ship_stage]
tables:
  owns:
    [
      item_links,
      items_projection,
      edge_counter_projection,
      stage_outputs,
      stage_turns,
      delivery_waits,
      delegation_steps,
      stage_finals,
      work_intervals,
      research_directions,
      suggestion_answers,
      untrusted_reproductions,
    ]
external:
  - name: "@temporalio/activity"
    verdict: direct
    reason: final activity failures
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
  - name: yaml
    verdict: direct
    dev: true
    reason: reads the shipped work types in tests
entries:
  - ./activities
  - ./workflows
api:
  dispatches: [pipeline.directionReceived.v1]
activities:
  imports: [contracts, domain-work, platform-db]
  implements:
    - pipeline.advanceDelegation.v1
    - pipeline.assessStage.v1
    - pipeline.endWait.v1
    - pipeline.readRound.v1
    - pipeline.recordTransition.v1
    - pipeline.startWait.v1
    - pipeline.takeTurn.v1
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
      - approval.readAnswer.v1
      - approval.request.v1
      - checkIn.assess.v1
      - effect.dispatch.v1
      - effect.probe.v1
      - effect.propose.v1
      - effect.reconcile.v1
      - effect.settleRound.v1
      - gate.assess.v1
      - gate.joinBase.v1
      - gate.outsideReview.v1
      - gate.planPublication.v1
      - gate.planShip.v1
      - gate.recordAccepted.v1
      - gate.returnCi.v1
      - gate.returnReview.v1
      - gate.verifyMain.v1
      - gate.verifyRepair.v1
      - humanDesk.requestStep.v1
      - intake.dismissAdmission.v1
      - intake.prepareAdmission.v1
      - intake.refreshTicket.v1
      - intake.startRepair.v1
      - lease.release.v1
      - pipeline.advanceDelegation.v1
      - pipeline.assessStage.v1
      - pipeline.endWait.v1
      - pipeline.readRound.v1
      - pipeline.recordTransition.v1
      - pipeline.startWait.v1
      - pipeline.takeTurn.v1
      - releases.checkMigration.v1
      - releases.resolveItemManifest.v1
      - releases.resolveRuntime.v1
      - session.reproduce.v1
      - settings.snapshot.v1
    children:
      - humanDesk.HumanStepWorkflow.v1
      - session.RunWorkflow.v1
    signals:
      - humanDesk.stepWithdrawn.v1
      - session.checkInGate.v1
      - session.runCommand.v1
      - session.runFenced.v1
  receives:
    signals:
      - pipeline.approvalResolved.v1
      - pipeline.checkInDue.v1
      - pipeline.directionReceived.v1
      - pipeline.humanStepClosed.v1
      - pipeline.humanStepRequested.v1
      - pipeline.intakeReceived.v1
      - pipeline.migrationRequired.v1
      - pipeline.runtimeRevoked.v1
      - pipeline.successorRequested.v1
    updates:
      - pipeline.ownerCommand.v1
---

# feature-pipeline (feature)

`WorkItemWorkflow` takes one work item from intake to its end. The domain machines decide what each event means; this package waits, calls and applies.

## Boundary

- **Owns:** the workflow and its state, the owner-command Update, the task runs and human-step waits of a stage, the ship stage, continue-as-new at a stage boundary, and the activities that store transitions, claim turns and check what a stage left behind.
- **Does not own:** transition rules (`domain-work`, `domain-effects`), any other activity, the run and human-step workflows, or API command dispatch.
- **May import:** `kernel`, `contracts`, `domain-work`, `domain-effects` and `@temporalio/workflow` in the workflow; `contracts`, `domain-work`, `platform-db` and `@temporalio/activity` in the activities; `@temporalio/testing` and `@temporalio/worker` in tests.

## Files

| File            | Holds                                                                          |
| --------------- | ------------------------------------------------------------------------------ |
| `work-item.ts`  | handlers, intake, the stage loop, continue-as-new, the end                     |
| `item-run.ts`   | the state and the only code that changes it; runs, human steps, owner commands |
| `traversal.ts`  | one pass of a stage: runtime, tasks, revocation, assess, route                 |
| `ship-stage.ts` | plan, propose, gate, join, approval, dispatch, wait for CI, probe, acceptance  |
| `decisions.ts`  | every choice that is not a domain machine's, pure and tested without Temporal  |
| `io.ts`         | the declared activities with their contract types and retry policy             |

`machines/ship_stage.machine.json` is the ship stage's machine. A workflow may not import the table generated from it, so `decisions.ts` holds the same table and a test compares the two for every state and event.

## Interface

The pipeline owns `work_intervals`, which holds workflow timing by item and traversal. The intervals are observations
with fixed kinds and carry no turn content or decision evidence.

- `./workflows` exports `WorkItemWorkflow`, its input, result and query types, and `decisions` for tests.
- `./activities` exports `pipelineActivities({ context, producer, servingBuild, lastChange?, refresh?, isAccepted?, writes?, workTypes?, joinLabels? })` for one project's control worker.
- `waitsOf(snapshot)` of `./activities` names the approval, human steps, runs and research direction that a running item waits for, or null when there are none or it is held on purpose.
  `ITEM_STATE` is the query that gives the snapshot.
- `stageChange` checks the stored final run, commit and journal for assessment and shipping.
  A published delegation requires a final, even after refusal.
  For an accepted delegation it returns the review stage required by `delegationReviewStage` or refuses the change.
- `assessChangeCheck` returns a local fix if the repository check on a finished writer commit exited nonzero, or if a command of the project's settings did not pass.
  This ends the round before shipping so the same item can start again with the checked commit and reason.
- `./activities` exports `workflowTiming(context, namespace)` for the control worker. Its `timing.run` sink queues writes to `work_intervals` without waiting for storage.
- `readInterruption(context, { runId, commandKey, causeRef })` of `./activities` says whether a run was stopped, let go on or cancelled: by the owner's stored command, or by its own item that gave it up. A declined command, a command for another item or run, and any other cause get no answer, and the session refuses the transition. Two things can't be checked in storage, and there the workflow is trusted: the item of a run whose first session isn't assembled yet, and the causes `workflow_failed`, `unfinishable`, `helper_time_over` and `stage_time_over`, because an item stores what follows only after its runs have closed.
  - A round begins with `pipeline.readRound.v1` and uses the stored position, owner decision, last finished head and shipment to resume a proved write under its original traversal, including acceptance and main verification after a merge, go on with the reason once a proved absence or definitive refusal closes the shipment, or wait with backoff while its outcome remains unknown.
  - `pipeline.recordTransition.v1` stores a transition once and answers with its number.
    A repeat gets the same number.
    An owner command is named by its delivery key and must be stored.
    The workflow is trusted to check that the command names the item and matches the transition.
  - `pipeline.takeTurn.v1` claims the turn queued by the stage entry. A ship gate needs a delivery turn, other stages an agent turn. The workflow keeps one claim ID through retries and revocations. The claim covers one traversal. A delivery without tasks asks for its turn only after its approval, with the approval's ID as the claim ID, so an unanswered card holds nobody up. Each later approval claims again. Returned work goes first. Agent stages may run in parallel. Deliveries take turns until the merge was sent to the host's queue. A stage change requires settled shipments. An outcome can leave a claim until the worker confirms cleanup.
  - `pipeline.startWait.v1` gives up the delivery turn and ticket place while waiting for a published change or, with a null publication, the target branch. A repeat keeps the first wait time and withdraws a request for a place.
  - `pipeline.endWait.v1` asks for the ticket place back. Repeating the request keeps its priority or returns the grant again. A grant still leaves the delivery to claim its turn.
  - `pipeline.advanceDelegation.v1` checks the completed writer for a published plan, records its decision and each part's end, and selects the closing writer's change before assessment.
    Plans and reports stay in storage.
    The next run uses a fixed profile on the writer's provider.
    The item counts admitted helpers across passes and rounds within one pass.
    Each helper has its own assignment.
    Cancelling one ends just that part.
    An uncertain end, a protected value or a spend stop ends the round.
    The closing writer keeps its assignment and works alone after a refusal.
    An enabled project gives an implementation that a review follows four hours unless the stage sets its own limit.
    A revoked runtime ends a split pass.
  - `pipeline.assessStage.v1` passes an implementation with that final even if a helper failed or supplied only a report.
    Otherwise it passes a stage of agents when the run that began last in each assignment is completed and committed a change with its summary.
    When two stages write, the first passes even when the repository check on its commit failed, and the second may leave the first commit unchanged on its initial pass if that commit passes the check.
    An earlier run doesn't count.
    Of a stage that `writes` says changes nothing, such as a review, it asks only for the completed run.
    Otherwise it answers with the finding `no_change_summary`.
    The answer isn't stored under its request ID: a repeat judges the stored facts again, and it is refused once the item has left the traversal.
    A shipped stage passes when `isAccepted` finds the stored acceptance.
    Without that function, or without the acceptance, it goes to a person.
- Update `pipeline.ownerCommand.v1` accepts pause, resume, stop, cancel and request_migration.
  Stop, cancel and resume may name one run.
  A delegated takeover delivers a whole-item cancellation under its own command key, which can authorize interrupting the item's runs.
  A resume of a run that the owner has not stopped is refused, and so is one for an item that is being cancelled.
  An item resume during a scheduled round retry records the command and releases the timer.
  A stop or resume of one run raises the item's revision before the run hears of it, so a resume decided before the stop and a cancel decided before the resume are stale.
  The run records its own phase separately, usually after it chooses a runtime.
  Until then a read can still show a stopped run with the new revision, and a cancel with that revision can succeed.
  The item gets no acknowledgement of that phase change, so waiting for signal delivery would leave the same gap.
  A resumed run that gets no sandbox ends the round with `run_not_resumed:<why>`.
  A key runs once, also for concurrent Updates.
  Even when a command throws, its Update gets an answer and the workflow checks storage for a move whose receipt was lost.
  The workflow refuses `approve` because only the desk can signal an approval.
  It also refuses `steer`, `extend`, `confirm_type` and `resolve_operation`.
- Signals: intake received, approval resolved, human step requested and closed, runtime revoked, migration required, check-in due, successor requested.
- Queries: `pipeline.cursor.v1` (`{ effectSeq, awaitingEvidenceIds }`) and `pipeline.state.v1` (the whole state and the held turn slots).

## Rules

- **One writer, one order.** Handlers put jobs in an inbox. At its waits, also while paused, the workflow runs them one at a time: revocations and owner commands first, then human steps, then run results.
- **The item moves when its move is stored.** Each record names the number of the last one, so a record that arrives late is refused. After a refusal the workflow still knows what storage has.
- **Ownership follows from state.** Held slots are the running tasks, waiters are the tasks waiting for a step, and each change of a task owes at most one lease release.
- A ship stage requires approval for the exact change, verified effects and a matching acceptance.
  After a merge the workflow retries acceptance and target checks with backoff under the same operation and traversal.
  Pending or unavailable checks poll quietly for two hours from the first verification, then show a warning and the next try.
  Red checks can trigger repair or a retry with a warning.
  Green checks or an explicit absence of checks at least ten minutes after verification began let delivery proceed.
  A new repeated failure can start one independent repair through intake.
  If intake gives no answer or temporarily refuses the repair, for example because automatic admission is off, the workflow repeats the same request every minute within the original two hours.
  When that wait ends, the next verification round can still start a repair unless intake started one or ruled it out permanently.
  The item polls for proof every minute for the first hour, every fifteen minutes for the rest of the first day and hourly for the next six days.
  Cancellation ends that wait immediately and leaves the repair running.
- **The pull request comes first.** At every pass `gate.planPublication.v1` is asked before the merge is planned.
  A planned publication goes through the same proposal, approval and proof as a merge, but takes no delivery turn.
  The next pass finds the pull request open and plans the merge alone.
  After `not_now`, one approval covers push, pull request and merge.
  When target movement requires a join before the merge is sent, the change is joined on top of the published commit and published again.
  Before every push the broker checks the target again and a move returns `base_moved` for the same join as a move found at the gate.
  After the push a required merge queue can test the approved head against a newer target, so advancement alone does not require a join.
  A confirmed conflict on an open pull request takes the moved-target route without waiting for checks.
  While a published change waits for approval, the item checks for this conflict every 30 minutes and takes the same route if one appears.
  An incomplete publication or a refused merge can end the round.
- **What ships is planned when it ships.**
  Each new head has its own operation key, assessment and step digests.
  Without a head no approval is asked for.
- **Before admission**, a missing GitHub login or read permission holds the ticket without a task.
  One child per access round checks access under a request ID that stays fixed on replay.
  Its success lets the same intake fetch once more.
  A refused step or another loss of access starts the next round with the same intake.
  Cancellation withdraws the waiter and waits for the child to end.
- **An admission has 30 minutes**, because it updates the copy of the repository first. Its heartbeat tells of a killed worker within a minute.
- A merge goes to dispatch without waiting for a review on the code host.
  Earlier histories replay the recorded wait and reclaim any place they released.
- **A step waits under its approval.**
  While the broker answers `proposed`, the step is asked for again every minute with a new attempt ID, for at most two hours.
  A merge waits this way for unfinished checks, a failure shared with the target branch or one rerun of failed jobs on the approved commit.
  The rerun starts no writer or review round and keeps the original CI deadline.
  Any step can wait for a host that cannot be read.
  The proposal and the gate are asked again in the same way.
  The merge deadline is stored before the first dispatch, so recovery can use it even if the answer is lost.
  The limit is checked before every dispatch, also after a pause and after a call that never left.
  The broker reads the same deadline from the stored item because a request can wait in the queue.
  Past the deadline the round ends with the broker's reason, such as `ci_never_started`, `ci_check_missing:<name>`, `ci_base_failed`, `ci_failed:<names>` or `host_unreadable`, or else with `ci_wait_exhausted`.
  An expired merge queue wait asks the broker to settle the entry, even while the item is paused.
  A proved merge goes on to acceptance, and an unconfirmed outcome says to check the pull request.
  A void or a cancel ends the wait at once, a void also while the item is paused.
- **A killed worker is noticed within 30 seconds in a join**, because the owner may wait for it. The ship gate sends a heartbeat every ten seconds, so no step of a join may hold up the worker for long.
- A target move can join the change with the new target before the first send.
  A push that could still land rules out this join.
  When the gate returns the same approval ID after a proved join, the workflow keeps the original answer and listens for withdrawals under its original digest.
  A withdrawal received during assessment sends the joined change back through the usual reassessment before any step is sent.
  It checks for a stored denial before dispatch and uses the new step digests for the joined commit.
  A further clean join can keep the same approval.
  With no approval yet, the workflow asks once for the joined commit.
  The workflow numbers joins across the item and allows 25 per round.
  A revoked runtime waits for the join to finish.
- **Moves after a push count toward the same 25 joins.**
  At each move found at merge the broker must prove the push, the open pull request and the absence of a merge, then close the operation.
  If the target moves again before the joined commit is sent, the next join uses the same proved push.
  Each joined commit has the last proved push and the new target as parents.
  A decision already spent on the earlier operation cannot authorize another push.
  A runtime revoked while the old operation was under way is selected again before the new one is planned.
  If the broker refuses the pull request itself with `base_moved`, for example when the target branch is missing, the round ends without a join.
- **A review can send a change back before approval.**
  When the preceding stage was `review` and the return edge still leads to a stage, the first assessment that would ask for approval calls `gate.returnReview.v1` once per traversal.
  A recorded finding takes the same edge as an owner or check return, even if the runtime was revoked during the call.
  Before merge approval, the gate can ask for one `second_look` per review when the writer cannot correct the objection.
  One reviewer checks the earlier reasons on the same change, even for a big change.
  Its answer goes straight to the ordinary approval process without another automatic return to the writer.
  An owner who asked to see this version gets it with the objection: the app returns nothing, and with `ownerLook` an objection to a joined change doesn't end the round.
- **A merge refused for a failed check** can go back on the same route as an owner's return.
  Only the broker's denial identifies the attempt.
  The workflow asks for the return immediately, recording the CI wait first if the first poll already found the failure.
  The `first-poll-ci-wait` patch preserves earlier histories, including polls that answered `proposed` for a failed check.
  Only a stored answer from `gate.returnCi.v1` starts another pass.
  A refusal ends the round with its reason, and a missing answer with `ci_return_unconfirmed`.
  The return is possible for a joined commit too.
- **A correction of a pushed change is joined before it is planned**, because the agent's own commit lacks what a join added to the pushed one.
  The answer `unmoved` lets the pass go on.
  It counts as one of the 25 joins.
  Later moves are joined as for any other change.
  Within a round an unproved push prevents another join.
  The next round joins first even after an unproved push, using the last push storage can prove.
  A push that was proved absent and then verified by a retry counts as proved after a return.
  Each push names the commit it expects on the branch and the host compares it in the same step, so the late first attempt is refused unless somebody sets the branch back.
- **An approval taken back before the first step** is asked for again, also when the broker saw it before the signal came (`approval_withdrawn`). Then storage tells who took it back, because only the owner's own withdrawals are free.
- **A step held for its approval has no deadline.** After `approval_held` the item isn't in the wait for CI any more. The stage asks again under the same attempt ID, every hour of the first day and then once a day, and at once when a paused item goes on. So neither the operation nor the history grows much, and the hold needs no new run of the workflow. The two hours for CI begin anew after it. They also begin anew when a check failed for good during the hold, so that the finding can go back to the agent. Only the approval itself, a void, a denial for another reason or a cancel ends it.
- A stored denial or a declined direction cancels the item.
  An explicit `sentBack` asks for a correction along the work type's edge.
  The closed approval never counts again.
- **A merge denied for access, changed settings or a spent last attempt** ends the round with `access_withdrawn`, `policy_changed` or `ci_dispatch_exhausted`.
  No assessment could say more.
- **A definite host refusal ends the operation with the reason the broker recorded.**
  An older denial without that diagnostic still follows the recorded workflow's assessment path.
  A moved target can then give `head_moved`, and a later failed check cannot explain the refusal.
  Without another cause the round ends with the broker's reason, or with `merge_refused` for an unexplained host denial.
- **One attempt, one answer.**
  A dispatch without an answer is repeated as the same request with the same attempt ID, up to 125 times in about two hours, and then stops the round.
  So a merge that is done isn't given up while the database is away.
  Only a step the broker says it sent, or may have sent, is probed.
- **A call that never left is made again.** The broker alone says when an absence is proof. The step then goes the way of a first dispatch, with a new attempt ID and under the same approval, so a void, a cancel or a pause stops it.
- A cancel sends nothing more and waits for open runs and the outcome of sent steps.
  A verified merge can still deliver before cancellation finishes.
- **Storage has the last word on what the owner said.** A signal is taken in as it comes, but it can be late, and the relay gives it up after a day. So the stage also asks `approval.readAnswer.v1` for the answers of its pass before every new plan, before a join, before any other end of a stage that sent nothing, when storage refuses the next request, when the broker saw a withdrawal first, every six hours while it waits for the owner, and before each further attempt while an approved delivery waits for its turn. A no ends the pass as the owner said, whatever else the stage found. After a withdrawal the owner is asked again. If the owner stopped the item during the question, it is put again after the resume. An item that waits for a runtime is not stopped, so it waits for no resume. The question is also put again when they stopped and resumed it before the answer came. A question that fails for good, or for a day, and whose answer no signal told meanwhile, is not a "no answer": the item ends with `answer_unreadable`.
- A withdrawn runtime can start a pass with another runtime.
  A review starts again on that runtime even if the earlier reviewer had already answered.
  If no runtime is available the round ends.
- **Work that is sent back goes on from the agent's own last commit**, also when a joined one was shown.
  The joined commit holds other people's work, which the next diff would show as the agent's.
  The next pass joins it again before the owner is asked.
  That is one more of the 25 joins.
  The join number stays unique across rounds.
- **A round asks for at most 20 approvals**, so approvals that are revoked again and again cannot grow its history without end.
  Each return adds an approval for the next correction.
  An approval whose commit a join in the same pass replaced adds one as well, unless it was withdrawn or denied.
  So does one that only published.
- **A run gets an answer to what it waits for.**
  No accepted stage has a check-in gate, so the workflow releases each due check-in and records it in `releasedCheckIns`.
  An exact choice that needs another provider or a stopped run that signals `successorRequested` ends the round with `run_needs_another_provider` unless the stage may fail.
  A run that failed with `protected_value_shown` ends the round with that reason.
  One that failed with `unknown_frame` ends the round with `unknown_frame:<line>`, which names the line of the agent's program that the factory doesn't know.
  Any other mismatch with that program ends the round with `program_mismatch:<detail>`.
  A run whose session could not be prepared ends the round with `preparation_failed:<check>:<step>`, or with `preparation_failed` alone if its host was away or no account or slot was free.
  A run that runs out of fresh starts after a stall reports `progress_silent` or `progress_loop`.
  One whose commits still break the rule for protected files after its last fresh start ends the round with `protected_path`.
- **A task with a role binding can change providers.** Only a normal `failover_decided` return from its current running child allows a replacement. The task releases its leases and waits in `waiting_quota` with that run's ID. The next start goes through `ready` and names the predecessor, with the same assignment, runtime, traversal and deadline. It spends no return or join and changes no approval.
- **A round gets at most ten automatic replacements** across all tasks and passes, including after continue-as-new.
  Each waiting task reserves one until it starts or is cancelled.
  Once all ten are taken, a further request ends the round with `run_needs_another_provider`, or fails the stage if its failure leads on.
- **A stop of one run pauses the item only when it holds up a replacement.** The item records `paused`. Resuming the item releases the held replacements and leaves individually stopped open runs alone. Resuming the predecessor by ID releases its replacement and lifts the pause when the last hold is gone. Cancelling by that ID ends the task.
- **The item goes on without a run only on that run's own word.**
  A result that nobody cut short counts by itself, unless the run was stopped before and nobody knows what that turn showed.
  The run itself then fails.
  Any other end counts only if the run returns its outcome, which it does only when its fence is stored and the journals of its turns were read and name no protected value, or if it says so in the details of a program mismatch, failed preparation, repeated stall, failed resume or exhausted, unreadable or distant quota reset.
  If recovery runs out of time waiting for the journal host, the round ends with `journal_unread`, even for a review.
  Other ends without that word, such as a refused fence, end the round with `run_end_unproven`.
  This also holds for a run that the owner cancelled alone.
- **A stage whose failure leads to another stage doesn't end the round.**
  A review that failed, cannot switch providers or met an unknown program leads on to shipping, if its run showed that.
- When the selected runtime says `bigChange`, the review stage gets a second assignment, `secondReviewer`, for security and design beside the first one for correctness.
  If one of them fails, the stage fails like any review, and the owner decides.
  The session host asks once more for an answer that it can't read, so the stage repeats no review for that.
  An objection of either uses one return.
  The `review-judgement` patch lets the stage run only the objecting assignment or finish without a run for a proved identical change.
  The gate still verifies the review before approval.
- A review judges one commit.
  The gate requests another review when a join lacks proof that Git alone updated the reviewed change.
  Without a usable edge the round ends.
  Exhausting the allowance never substitutes for proof.
- **A stage is given up as a whole:** when its time is over, or when it may fail and a run asks for a successor while stopped. Its runs are cancelled first. What they were doing when the cancel came decides. Only the run can tell, and it does: Temporal takes no end of a run that hasn't seen a cancel sent before it.

  | The run                                                 | It answers                                                | The stage                                                               |
  | ------------------------------------------------------- | --------------------------------------------------------- | ----------------------------------------------------------------------- |
  | had closed, or its workflow never saw the cancel        | its result                                                | was in time. The result counts as it is, also a no                      |
  | had completed, and the cancel came while it was closing | its result, if it can show that work may go on without it | the same                                                                |
  | was still working or waiting                            | `cancelled`, if it can show that                          | has failed. Its steps are withdrawn, and none of its tasks starts again |
  | can't show it                                           | an error                                                  | the round ends with `run_end_unproven`                                  |

- **A shown protected value is always the reason that a round ends with**, also when the owner cancels the item meanwhile or its workflow fails, and whatever another run of the stage ends with.
  It is noted when the run closes, before any job.
- **A stage may have a time limit** (`timeLimitMs` of its plan).
  It runs from the grant of the stage turn, also while the item is paused, and a revocation doesn't start it again.
  When it is over, the stage is given up with the cause `stage_time_over`.
  If the item is busy with a job at that moment, such as a pause that waits for storage, its runs are told to end one minute later all the same, and the rest follows after the job.
  The item goes on only once the runs have closed, which the session feature limits to minutes.
- Every stop ends the round with its exact reason.
  The workflow closes outstanding work, reads storage and continues as new on the same item.
  The next stage is `implement` once reached and the initial stage otherwise.
  Entry refreshes the target and pins the last finished change, base and reason together.
  The first round without a new finished writer commit starts immediately.
  Further consecutive rounds without a new finished writer commit wait one, two, four, eight, then ten minutes, regardless of their reasons.
  A new finished writer commit starts the next round immediately and resets the wait sequence.
  The workflow records the reason and next try time, and the transition activity closes open approvals before the timer starts.
  The retry appears in status once the item has entered its first stage.
  The owner can pause, resume or cancel during the wait.
  If the text of a stage's task is refused before its agent begins, the next round puts it together anew.
  If the same refusal of that stage follows, the item pauses itself with the reason and starts no further round.
  A failed preparation in between keeps the count of the refusal.
  A writer's change that exceeds a scan bound gets one correction round from the saved base.
  A second scan refusal pauses the item with its reason, and an unavailable scanner pauses it after local retries.
  Neither consumes a turn recovery or counts toward the rounds that trigger a change of approach.
  If the preparation fails with the same check in five rounds in a row, the item pauses itself with that reason, too.
  A host that is away names no check, and a runner whose places are all taken (`host_busy`) or whose container engine has an outage (`engine_unavailable`) isn't counted, so the item keeps trying as long as that lasts.
  If the eight days of waiting for a provider ended with its quota still used up (`quota_wait_over`), the item pauses itself at once.
  A plan review that could not be prepared is repeated alone, too, and counts the same way.
  If its run can't show that work may go on without it, the round ends with `run_end_unproven` instead.
  A resume then allows one more try.
  A refused plan review is repeated alone, on the same report and base.
  Right before the new attempt, and before the try after a resume, `intake.refreshTicket.v1` reads the ticket from its tracker, so both use an edit made by then.
  The rest of the task comes from what is stored for the item at that moment.
  While the ticket can't be read, no agent starts on the earlier text.
  The item then waits with the reason `ticket_unread` and asks again after one minute, doubling up to ten minutes.
  A pause during the read makes the item read the ticket again after the resume.
  Work that the factory started by itself has no ticket and keeps its text.
  A pause or stop before the first stage lets admission finish and pauses the item before any agent starts.
  A resume before that lifts it.
  A restart after a pass and a routed return to a writing stage both count, and the workflow carries the total, retained ends and recorded durations into its next run.
  Every third counted return supplies the history to the incoming writer.
  The third and subsequent automatic returns for review objections also supply the history, so a failed scope decision can be tried again.
  `reasons.ts` sorts every end into `goes_back`, `waits`, `fails` and `said_no`.
  An end that waits, and a clash or another move of the target branch, says nothing about the change and isn't counted.
  All of them still start the next round in the same way, with the wait described above.
  With two writing stages, returns go to the second writer without a designer turn or a ticket split.
  Routed returns to a writer use the same comparison.
  The `round-progress-backoff` patch preserves the timers already scheduled under the earlier backoff rules.
  The `unlimited-ticket-returns` patch applies the current return and second-look routes even when a ticket's stored definition has caps on those edges or a smaller transition budget.
  A workflow exception takes the same path.
  Storage and shipment reconciliation retry with their own backoff of up to ten minutes.
  Only proof of permanent loss permits failure.
  A lower revision warns and retries from the remembered position.
  Before the first transition the item has no stored revision yet.
  Histories before `same-item-rounds` replay the old terminal path.
- After confirmed workflow closure and cleanup, a replacement execution reconciles the stored position before resuming the same item.
  It retains the revision, traversal, activity sequence, merge and cancellation.
  Earlier recoveries without a new output count as rounds, so the third one supplies the history for the design turn.
  Recovered research begins its rounds at `investigate` once its brief counts, and goes on publishing a plan that was already approved.
  A choice that was stored but not applied is applied to the brief it was made from, without a second brief.
  While a written brief waits for the owner's choice, research stays open without a restart, and a person can cancel it.
  Missing history leaves the item waiting for the next inspection.
- A cancel that leaves a ship operation behind has that as its reason.
- **What the owner should see is recorded when it changes:** the stage the item enters, and until when it waits for CI.
- **A stage passes only on its assessment.**
  After the tasks and operations succeed, `pipeline.assessStage.v1` checks the evidence.
  The workflow waits for pending evidence, routes findings and records delivery with the evidence of the last pass.
- **A setup step is owed by the task, not its run.** It is asked for until a human ended the step or the desk refused it, also for a run that replaces a revoked one, and no result counts before.
- **A wait that is over stays over.** A late request for a step already closed or withdrawn for that assignment starts none.
- The unreleased bug route uses a read-only triage and reproducer.
  Only a red report from untrusted code on the sealed test allows the writer to start.
  No gate or delivery is available.
- Research waits for a direction signal and checks the stored choice, except when a plan's first stage commits an already decided direction.
  A decline cancels the item.
  Delivery requires the chosen brief or decided plan direction and a verified report from the same route.
  A completed independent review of the current plan can return it to investigation, with the same backoff as other returns.
  For a plan the progress check compares the report findings across passes.
  An unavailable review is retried on the same investigation, and a missing reviewer ends the round.
  An approved report is recorded in its review traversal, and the item waits there for a matching publication receipt, carrying that traversal across workflow runs.
  An invalid ticket list returns to investigation for correction and another review.
  Other refusals retry publication on the same review until a receipt proves the tickets are ready.
  The `plan-review-returns` patch preserves the commands already recorded by earlier workflows.
- **Refused at the start:** a plan with gates, outputs or checkpoints that this workflow does not carry or record, a stage that would be repeated after its own failure, and a person's setup step in a stage that has a time limit or whose failure leads to another stage.

## State

One plain object, passed whole to continue-as-new: intake, item, stage and task states, open runs, the ship phase, the end of the wait for CI, the approval and the effect operation, the approvals used, the replacement count, the check-ins released, the setup steps owed, the waits for human steps that are over, pending migrations, owner commands with their answers, edge counters and `effectSeq`. The factory is updated only while no ticket is open, so a workflow never continues on another build. Continue-as-new waits for every handler and has no run open.
