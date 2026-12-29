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
      - intake.startRepair.v1
      - lease.release.v1
      - pipeline.advanceDelegation.v1
      - pipeline.assessStage.v1
      - pipeline.endWait.v1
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
| `pr-watch.ts`   | the next step for an open pull request, pure; nothing calls it yet             |

`machines/ship_stage.machine.json` is the ship stage's machine. A workflow may not import the table generated from it, so `decisions.ts` holds the same table and a test compares the two for every state and event.

## Interface

The pipeline owns `work_intervals`, which holds workflow timing by item and traversal. The intervals are observations
with fixed kinds and carry no turn content or decision evidence.

- `./workflows` exports `WorkItemWorkflow`, its input, result and query types, and `decisions` and `prWatch` for tests.
- `./activities` exports `pipelineActivities({ context, producer, servingBuild, isAccepted?, writes?, workTypes?, joinLabels? })` for one project's control worker.
- `stageChange` checks the stored final run, commit and journal for assessment and shipping. A published delegation requires a final, even after refusal. For an accepted delegation it returns the review stage required by `delegationReviewStage` or refuses the change.
- `./activities` exports `workflowTiming(context, namespace)` for the control worker. Its `timing.run` sink queues writes to `work_intervals` without waiting for storage.
- `readInterruption(context, { runId, commandKey, causeRef })` of `./activities` says whether a run was stopped, let go on or cancelled: by the owner's stored command, or by its own item that gave it up. A declined command, a command for another item or run, and any other cause get no answer, and the session refuses the transition. Two things can't be checked in storage, and there the workflow is trusted: the item of a run whose first session isn't assembled yet, and the causes `workflow_failed`, `unfinishable`, `helper_time_over` and `stage_time_over`, because an item stores what follows only after its runs have closed.
  - `pipeline.recordTransition.v1` stores a transition once and answers with its number. A repeat gets the same number. An owner command is named by its delivery key and must be stored. That the stored command is of this item and of this kind is not checked: the workflow is trusted.
  - `pipeline.takeTurn.v1` claims the turn queued by the stage entry. A ship gate needs a delivery turn, other stages an agent turn. The workflow keeps one claim ID through retries and revocations. The claim covers one traversal. A delivery without tasks asks for its turn only after its approval, with the approval's ID as the claim ID, so an unanswered card holds nobody up. Each later approval claims again. Returned work goes first. Agent stages may run in parallel. Deliveries take turns until the merge was sent to the host's queue. A stage change requires settled shipments. An outcome can leave a claim until the worker confirms cleanup.
  - `pipeline.startWait.v1` gives up the delivery turn and ticket place while waiting for a published change or, with a null publication, the target branch. A repeat keeps the first wait time and withdraws a request for a place.
  - `pipeline.endWait.v1` asks for the ticket place back. Repeating the request keeps its priority or returns the grant again. A grant still leaves the delivery to claim its turn.
  - `pipeline.advanceDelegation.v1` checks the completed writer for a published plan, records its decision and each part's end, and selects the closing writer's change before assessment. Plans and reports stay in storage. The next run uses a fixed profile on the writer's provider. The item counts admitted helpers across passes and rounds within one pass. Each helper has its own assignment. Cancelling one ends just that part. An uncertain end, a protected value or a spend stop ends the item. The closing writer keeps its assignment and works alone after a refusal. An enabled project gives an implementation that a review follows four hours unless the stage sets its own limit. A revoked runtime ends a split pass.
  - `pipeline.assessStage.v1` passes an implementation with that final even if a helper failed or supplied only a report. Otherwise it passes a stage of agents when the run that began last in each assignment is completed and committed a change with its summary. An earlier run doesn't count. Of a stage that `writes` says changes nothing, such as a review, it asks only for the completed run. Otherwise it answers with the finding `no_change_summary`. The answer isn't stored under its request ID: a repeat judges the stored facts again, and it is refused once the item has left the traversal. A shipped stage passes when `isAccepted` finds the stored acceptance. Without that function, or without the acceptance, it goes to a person.
- Update `pipeline.ownerCommand.v1`: pause, resume, stop, cancel and request_migration; stop, cancel and resume may name one run. A resume of a run that the owner has not stopped is refused, and so is one for an item that is being cancelled. A stop or resume of one run raises the item's revision before the run hears of it, so a resume decided before the stop and a cancel decided before the resume are stale. The run records its own phase separately, usually after it chooses a runtime. Until then a read can still show a stopped run with the new revision, and a cancel with that revision can succeed. The item gets no acknowledgement of that phase change, so waiting for signal delivery would leave the same gap. A resumed run that gets no sandbox ends the item with `run_not_resumed:<why>`. A key runs once, also for concurrent Updates. approve is refused: an approval counts only as the desk's signal. steer, extend, confirm_type and resolve_operation are refused until this workflow carries them out.
- Signals: intake received, approval resolved, human step requested and closed, runtime revoked, migration required, check-in due, successor requested.
- Queries: `pipeline.cursor.v1` (`{ effectSeq, awaitingEvidenceIds }`) and `pipeline.state.v1` (the whole state and the held turn slots).

## Rules

- **One writer, one order.** Handlers put jobs in an inbox. At its waits, also while paused, the workflow runs them one at a time: revocations and owner commands first, then human steps, then run results.
- **The item moves when its move is stored.** Each record names the number of the last one, so a record that arrives late is refused. After a refusal the workflow still knows what storage has.
- **Ownership follows from state.** Held slots are the running tasks, waiters are the tasks waiting for a step, and each change of a task owes at most one lease release.
- **A ship stage passes one way:** the approval with the asked ID and digest, a dispatch under it, a probe that finds each step's effect on its own target, and a stored acceptance that names the same approval. An approval ID is asked for once in the item's life. Everything else reworks or stops the item.
- After recording a merge, the workflow checks its revision on the target branch every minute. A green result or ten minutes without checks lets delivery proceed. So does a failure that this change is not shown to have caused, or no result within two hours: the reason is stored with the delivery as a note. Only a failure that this change caused, and that no repair solved, ends the item as failed. A cancel waits for that result too. A new repeated failure can start one independent repair through intake. If intake gives no answer or reports `unproved` or `draining`, the workflow repeats the same request every minute within the original two hours. The item polls for proof every minute for the first hour, every fifteen minutes for the rest of the first day and hourly for the next six days. Cancellation ends that wait immediately and leaves the repair running.
- **The pull request comes first.** At every pass `gate.planPublication.v1` is asked before the merge is planned.
  A planned publication goes through the same proposal, approval and proof as a merge, but takes no delivery turn.
  The next pass finds the pull request open and plans the merge alone.
  After `not_now`, one approval covers push, pull request and merge.
  When target movement requires a join before the merge is sent, the change is joined on top of the published commit and published again.
  A required merge queue can test the approved head against a newer target, so target advancement alone does not require a join.
  A publication that fails halfway ends the item with its reason, and so does a target branch that moves after the host turned the merge away.
- **What ships is planned when it ships.** `gate.planShip.v1` is asked at every pass, so a new head has a new operation key and needs a new approval. Without a head no approval is asked for.
- **Before admission**, a missing GitHub login or read permission holds the ticket without a task. One child checks access. Its success lets the same intake fetch once more. Cancellation withdraws the waiter and waits for the child to end.
- **An admission has 30 minutes**, because it updates the copy of the repository first. Its heartbeat tells of a killed worker within a minute.
- **Outside review can hold a merge before dispatch.** The delivery gives up its place for a published pull request and checks it every 30 minutes for up to 30 days.
  A cancel or a withdrawn approval interrupts the wait.
  Before going on the delivery asks for its place back, and a merge that already landed goes to acceptance and target verification.
- **A step waits under its approval.** While the broker answers `proposed`, the step is asked for again every minute with a new attempt ID, for at most two hours. A merge waits for CI this way, also for a while after a failed check, because the broker says so, and any step for a host that cannot be read. The proposal and the gate are asked again in the same way. That limit is checked before every dispatch, also after a pause and after a call that never left. The broker reads the same end from the stored item, because an ask can lie in the queue; past it the item ends with what the broker said it waited for, such as `ci_never_started`, `ci_check_missing:<name>`, `ci_failed:<names>` or `host_unreadable`, or else with `ci_wait_exhausted`. A void or a cancel ends the wait at once, a void also while the item is paused.
- **A killed worker is noticed within 30 seconds in a join**, because the owner may wait for it. The ship gate sends a heartbeat every ten seconds, so no step of a join may hold up the worker for long.
- **A target branch that moved before anything was sent is joined with the change.** A push that was proved absent can still land late, so it rules out a join. The gate or the broker finds it, `gate.joinBase.v1` makes the joined commit, and the next pass plans, assesses and asks the owner as for any new change. No approval carries over, but the gate is always told the newest one, so an earlier no still counts, also after a revoked runtime started the stage again or the branch went back. A move is no fault of the change. So an item is joined up to 25 times over all its passes, which only keeps the history of its run within what the server takes, even if the checks of every joined commit take two hours. After its first join since the writer finished, a change is joined again only if the branch has new commits. The count goes with each request as the join's number. A stop during a join holds the item until the resume. A revoked runtime waits for the end of a join, so that the next pass ships what the join made. A join that failed ends the item with `join_failed`, also after a revocation, because its worker could still be at it. A stopped item ends only after its resume, and a no of the owner goes first. Storage refuses the join of an ended item. Then, and when the branch hasn't moved after all, the item ends with `base_moved` or `head_moved`. A clash ends it with `base_clash:<files>`. The next try is started with the finished change if the ticket's text is the same. A move while the owner decides is found only after the answer.
- **Moves after a push count toward the same 25 joins.** At each move found at merge the broker must prove the push, the open pull request and the absence of a merge, then close the operation. If the target moves again before the joined commit is sent, the next join uses the same proved push. Each joined commit has the last proved push and the new target as parents and needs a new approval. A runtime revoked while the old operation was under way is selected again before the new one is planned. If the broker refuses the pull request itself with `base_moved`, for example when the target branch is missing, the item ends without a join.
- **A review can send a change back before approval.**
  When the preceding stage was `review` and the return edge still leads to a stage, the first assessment that would ask for approval calls `gate.returnReview.v1` once per traversal.
  A recorded finding takes the same edge as an owner or check return, even if the runtime was revoked during the call.
  Before merge approval, the gate can ask for one `second_look` per item when the writer cannot correct the objection or has no return left.
  One reviewer checks the earlier reasons on the same change, even for a big change.
  Its answer goes straight to the ordinary approval process without another automatic return to the writer.
- **A merge refused for a failed check** can go back on the same limited route as an owner's return. Only the broker's denial identifies the attempt. Only a stored answer from `gate.returnCi.v1` starts another pass. A refusal ends the ticket with its reason, a spent allowance with `ci_returns_exhausted`, and a missing answer with `ci_return_unconfirmed`. The return is possible for a joined commit too.
- **A correction of a pushed change is joined before it is planned** when the writer resumed its own commit, which can lack what a join added to the pushed one.
  The answer `unmoved` lets the pass go on.
  It counts as one of the 25 joins.
  Later moves are joined as for any other change.
  This needs the proof of the last push, from an automatic return or from the join after a push.
  A push tried since then without a proof rules every join out, and the item ends with `base_moved_after_push`.
  A push that was proved absent and then verified by a retry counts as proved after a return.
  Each push names the commit it expects on the branch and the host checks it in the same step, so the host refuses the late first attempt unless somebody sets the branch back.
- **An approval taken back before the first step** is asked for again, also when the broker saw it before the signal came (`approval_withdrawn`). Then storage tells who took it back, because only the owner's own withdrawals are free.
- **A step held for its approval has no deadline.** After `approval_held` the item isn't in the wait for CI any more. The stage asks again under the same attempt ID, every hour of the first day and then once a day, and at once when a paused item goes on. So neither the operation nor the history grows much, and the hold needs no new run of the workflow. The two hours for CI begin anew after it. They also begin anew when a check failed for good during the hold, so that the finding can go back to the agent. Only the approval itself, a void, a denial for another reason or a cancel ends it.
- **A no of the owner ends the item, unless it says `sentBack`.** Then the work type decides, by its edge for `sent_back`, whether the work is done again. The closed approval never counts again.
- **A merge denied for access, changed settings or a spent last attempt** ends with `access_withdrawn`, `policy_changed` or `ci_dispatch_exhausted`. No assessment could say more.
- **Any other refused merge is assessed once more.** A target that moved gives `head_moved`. A later failed check cannot explain the refusal. If the assessment finds no other cause or gives no answer, the item ends with the broker's `approval_outdated`, or if the broker gave no reason, with `merge_refused`, because then the code host refused, or with why there was no answer. A refused step before the merge stops the operation.
- **One attempt, one answer.** A dispatch without an answer is repeated as the same request with the same attempt ID, up to 125 times in about two hours, and then stops the item. So a merge that is done isn't given up while the database is away. Only a step the broker says it sent, or may have sent, is probed.
- **A call that never left is made again.** The broker alone says when an absence is proof. The step then goes the way of a first dispatch, with a new attempt ID and under the same approval, so a void, a cancel or a pause stops it.
- **What was sent is proved.** A cancel sends nothing more. The item is `stopping` until its runs have closed and the last sent step is proved or its time for that is over. If the change was merged and verified, the item is assessed and delivered. A merge that could not be recorded ends as a failure. A recorded merge that broke the target branch ends as `cancelled` with `cancelled_after_merge`.
- **Storage has the last word on what the owner said.** A signal is taken in as it comes, but it can be late, and the relay gives it up after a day. So the stage also asks `approval.readAnswer.v1` for the answers of its pass before every new plan, before a join, before any other end of a stage that sent nothing, when storage refuses the next request, when the broker saw a withdrawal first, every six hours while it waits for the owner, and before each further attempt while an approved delivery waits for its turn. A no ends the pass as the owner said, whatever else the stage found. After a withdrawal the owner is asked again. If the owner stopped the item during the question, it is put again after the resume. An item that waits for a runtime is not stopped, so it waits for no resume. The question is also put again when they stopped and resumed it before the answer came. A question that fails for good, or for a day, and whose answer no signal told meanwhile, is not a "no answer": the item ends with `answer_unreadable`.
- **A revoked runtime ends the item today.** Storage has no other release for an item, so the next selection is refused and the item ends with `runtime_revoked`. When the owner had said no, the reason goes on with `:sent_back` or `:rejected`. The workflow also accepts another runtime and then goes on with it. A review starts again on that runtime even if the earlier reviewer had already answered.
- **Work that is sent back goes on from the writer's last commit**, except when the review objected to a joined commit.
  Then the writer starts from the checked join and the next pass needs no join for the same target, even after a push.
  Joins and returns have a limit each, and both count over the whole item.
- **An item asks for at most 20 approvals**, so approvals that are revoked again and again cannot grow its history without end. Each return adds one, so the last one can be sent back too. An approval whose commit a join in the same pass replaced adds one as well, unless it was withdrawn or denied. So does one that only published.
- **A run gets an answer to what it waits for.** No accepted stage has a check-in gate, so a due check-in is released and recorded in `releasedCheckIns`: nobody looked. An exact choice that needs another provider or a stopped run that signals `successorRequested` ends the item with `run_needs_another_provider` unless the stage may fail. A run that failed with `protected_value_shown` ends the item with that reason. One that failed with `unknown_frame` ends it with `unknown_frame:<line>`, which names the line of the agent's program that the factory doesn't know. Any other mismatch with that program ends it with `program_mismatch:<detail>`. A run that runs out of fresh starts after a stall reports `progress_silent` or `progress_loop`.
- **A task with a role binding can change providers.** Only a normal `failover_decided` return from its current running child allows a replacement. The task releases its leases and waits in `waiting_quota` with that run's ID. The next start goes through `ready` and names the predecessor, with the same assignment, runtime, traversal and deadline. It spends no return or join and changes no approval.
- **An item gets at most ten automatic replacements** across all tasks and passes, including after continue-as-new. Each waiting task reserves one until it starts or is cancelled. Once all ten are taken, a further request ends the item with `run_needs_another_provider`, or fails the stage if its failure leads on.
- **A stop of one run pauses the item only when it holds up a replacement.** The item records `paused`. Resuming the item releases the held replacements and leaves individually stopped open runs alone. Resuming the predecessor by ID releases its replacement and lifts the pause when the last hold is gone. Cancelling by that ID ends the task.
- **The item goes on without a run only on that run's own word.** A result that nobody cut short counts by itself, unless the run was stopped before and nobody knows what that turn showed. The run itself then fails. Any other end counts only if the run returns its outcome, which it does only when its fence is stored and the journals of its turns were read and name no protected value, or if it says so in the details of a program mismatch, repeated stall, failed resume or exhausted, unreadable or distant quota reset. If recovery runs out of time waiting for the journal host, the item ends with `journal_unread`, even for a review. Other ends without that word, such as a refused fence, end the item with `run_end_unproven`. So a new way to fail stops the item until somebody looks. This also holds for a run that the owner cancelled alone.
- **A stage whose failure leads to another stage doesn't end the item.** A review that failed, cannot switch providers or met an unknown program leads on to shipping, if its run showed that.
- **A big change has two reviewers at once.** When the selected runtime says `bigChange`, the review stage gets a second assignment, `secondReviewer`, for security and design beside the first one for correctness. If one of them ends without an answer, the stage fails like any review, and the owner decides. An objection of either uses one return.
- **A review is about one commit.**
  Work that is sent back goes through the review again, with its whole time limit.
  A join after the review makes another commit, so the ship stage goes back to the review by the edge for `review_after_join`, and the joined commit is reviewed like the first.
  After three such reviews, or without that edge, the stage asks for an approval instead.
  An objection to the first commit stays.
  It goes back to the writer also after a join, and is asked about only if it can't.
  An objection to a joined commit takes the same limited `sent_back` edge when the finding is stored.
  Without a return left or a stored finding the ticket ends with `review_objected`.
  No objection grants approval.
  `status` names the commit that was reviewed.
- **A stage is given up as a whole:** when its time is over, or when it may fail and a run asks for a successor while stopped. Its runs are cancelled first. What they were doing when the cancel came decides. Only the run can tell, and it does: Temporal takes no end of a run that hasn't seen a cancel sent before it.

  | The run                                                 | It answers                                                | The stage                                                               |
  | ------------------------------------------------------- | --------------------------------------------------------- | ----------------------------------------------------------------------- |
  | had closed, or its workflow never saw the cancel        | its result                                                | was in time. The result counts as it is, also a no                      |
  | had completed, and the cancel came while it was closing | its result, if it can show that work may go on without it | the same                                                                |
  | was still working or waiting                            | `cancelled`, if it can show that                          | has failed. Its steps are withdrawn, and none of its tasks starts again |
  | can't show it                                           | an error                                                  | the item ends with `run_end_unproven`                                   |

- **A shown protected value is always the reason that an item ends with**, also when the owner cancels the item meanwhile or its workflow fails, and whatever another run of the stage ends with. It is noted when the run closes, before any job.
- **A stage may have a time limit** (`timeLimitMs` of its plan). It runs from the grant of the stage turn, also while the item is paused, and a revocation doesn't start it again. When it is over, the stage is given up with the cause `stage_time_over`. If the item is busy with a job at that moment, such as a pause that waits for storage, its runs are told to end one minute later all the same, and the rest follows after the job. The item goes on only once the runs have closed, which the session feature limits to minutes.
- **An item ends with the exact reason**, such as `ci_failed`, not with the name of the outcome. Every reason is listed in `reasons.ts`, and the command line has words for each. It is stored with the end, and it is in the state query and in the result. A workflow that fails before its item has an outcome stores `workflow_failed` once its runs have closed, also when it never ran, because an open item keeps the next one from starting. If storage refuses that end, too, the failure of the workflow says so and the item stays open until the owner cancels it.
- **Never terminate the workflow of an item by hand.** It would store no end. The item then keeps its last status, and every other start of the project is refused with `open_item` until the owner cancels the item. The relay stores that end once the workflow and its runs are confirmed as gone. What was sent is not proved any more. If the workflow of a run was terminated, too, the runner still holds its session and refuses the next run with `host_busy` until it is restarted. Use `cancel` first.
- A cancel that leaves a ship operation behind has that as its reason.
- **What the owner should see is recorded when it changes:** the stage the item enters, and until when it waits for CI.
- **A stage passes only on its assessment.** A stage whose tasks and ship operation succeeded is assessed by `pipeline.assessStage.v1`; pending evidence is asked for again, a finding is routed, and the delivery is recorded with the evidence of the last pass.
- **A setup step is owed by the task, not its run.** It is asked for until a human ended the step or the desk refused it, also for a run that replaces a revoked one, and no result counts before.
- **A wait that is over stays over.** A late request for a step already closed or withdrawn for that assignment starts none.
- The unreleased bug route uses a read-only triage and reproducer. Only a red report from untrusted code on the sealed test allows the writer to start. No gate or delivery is available.
- Research waits for a direction signal and checks the stored choice. A decline ends the item. Delivery requires the chosen brief and a verified report from the same route.
- **Refused at the start:** a plan with gates, outputs or checkpoints that this workflow does not carry or record, a stage that would be repeated after its own failure, and a person's setup step in a stage that has a time limit or whose failure leads to another stage.

## State

One plain object, passed whole to continue-as-new: intake, item, stage and task states, open runs, the ship phase, the end of the wait for CI, the approval and the effect operation, the approvals used, the replacement count, the check-ins released, the setup steps owed, the waits for human steps that are over, pending migrations, owner commands with their answers, edge counters and `effectSeq`. The factory is updated only while no ticket is open, so a workflow never continues on another build. Continue-as-new waits for every handler and has no run open.
