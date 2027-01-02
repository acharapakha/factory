---
kind: feature
name: session
purpose: Run agent sessions, record their turns once, and check complete output and proposed pushes on the host before release.
owner: core
imports: [platform-host-program] # Tests exercise the same turn handle as the connectors.
tables:
  reads: [question_holds]
  owns:
    [
      attempts,
      run_conversations,
      run_fences,
      runs,
      turns,
      turn_reservations,
      session_assemblies,
      assembly_results,
      earlier_change_results,
      transcripts,
      change_summaries,
      run_tokens,
      turn_usage,
      turn_meter,
      turn_usage_detail,
      turn_usage_bounds,
      turn_timing,
      agent_checkpoints,
      handoffs,
    ]
  co_writes:
    activity: session.commitTurn
    owner: messaging
    tables: [deliveries, messages, staged_messages, asks, spawn_intents]
    reason: A turn and its publications and acknowledgements must commit together.
external:
  - { name: yaml, verdict: direct, dev: true, reason: Reads the shipped packs in tests }
  - {
      name: "@temporalio/activity",
      verdict: direct,
      reason: "Final failures, heartbeats and cancellation of activities",
    }
  - { name: "@temporalio/workflow", verdict: direct, reason: Temporal workflow runtime and generated calls }
  - { name: "@temporalio/testing", verdict: direct, dev: true, reason: Time-skipping workflow tests }
  - { name: "@temporalio/worker", verdict: direct, dev: true, reason: Test workers and history replay }
  - { name: pg, verdict: direct, dev: true, reason: Seed projects for the control proof }
entries: ["./activities", "./activities/host", "./api", "./workflows"]
api:
  imports: [contracts, domain-policy, domain-usage, domain-work, platform-db]
activities:
  imports:
    [
      contracts,
      domain-channel,
      domain-policy,
      domain-runs,
      domain-usage,
      domain-work,
      platform-db,
      ports/artifact-store,
    ]
  implements:
    - session.abandonTurn.v1
    - session.bindRunToken.v1
    - session.commitTurn.v1
    - session.fenceAttempt.v1
    - session.meterTurn.v1
    - session.prepareCommit.v1
    - session.readTurn.v1
    - session.recordAssembly.v1
    - session.recordTransition.v1
    - session.reserveTurn.v1
workflow:
  imports: [contracts, domain-runs, kernel]
  types: [RunWorkflow]
  calls:
    activities:
      - checkIn.assess.v1
      - context.recordSummary.v1
      - messaging.bindBatch.v1
      - messaging.present.v1
      - messaging.redirect.v1
      - messaging.resolveWait.v1
      - messaging.scanMailbox.v1
      - recovery.ingestJournal.v1
      - releases.resolveRuntime.v1
      - scheduling.admit.v1
      - scheduling.chooseProfile.v1
      - scheduling.release.v1
      - session.abandonTurn.v1
      - session.bindRunToken.v1
      - session.commitTurn.v1
      - session.fenceAttempt.v1
      - session.meterTurn.v1
      - session.pollQuota.v1
      - session.prepareCommit.v1
      - session.provision.v1
      - session.readJournal.v1
      - session.readTurn.v1
      - session.recordAssembly.v1
      - session.recordTransition.v1
      - session.reserveTurn.v1
      - session.runTurn.v1
      - session.teardown.v1
      - session.workerStatus.v1
      - settings.snapshot.v1
      - usage.observe.v1
      - usage.quotaState.v1
      - usage.recordQuotaTurn.v1
    signals:
      - pipeline.checkInAdviceAccepted.v1
      - pipeline.checkInDue.v1
      - pipeline.checkInTurnClosed.v1
      - pipeline.spawnRequested.v1
      - pipeline.successorRequested.v1
  receives:
    signals:
      - session.checkInGate.v1
      - session.mailboxReady.v1
      - session.runCommand.v1
      - session.runFenced.v1
      - session.snapshotActivated.v1
      - session.spawnResolved.v1
      - session.successorStarted.v1
host_activities:
  implements:
    - session.pollQuota.v1
    - session.probe.v1
    - session.provision.v1
    - session.readJournal.v1
    - session.reproduce.v1
    - session.runTurn.v1
    - session.teardown.v1
    - session.workerStatus.v1
  imports:
    [
      contracts,
      domain-policy,
      domain-runs,
      domain-work,
      kernel,
      platform-scan,
      ports/code-host,
      ports/container-runtime,
      ports/secret-store,
      ports/test-runner,
      ports/worker-runtime,
      ports/workspace,
    ]
---

# feature-session (feature)

The session host checks each complete output before any content leaves private staging.

The workflow interprets the run, turn and fence machines. It exchanges references with control and host activities and leaves storage and provider access to them.

## Boundary

- **Owns** the workspace tools, buffering, exact scans, withholding, containment requests and pre-push checks in a fresh bare mirror.
- **Uses** the worker runtime's validated events, the container runtime's exec and stop, the secret store's list and get operations, platform-scan, domain-policy path matching, the code-host ref grammar, the change summary contract and kernel results.
- **Relies on** trusted host composition to bind the project and run, provide current and rotated credentials, keep content under its original access controls and open a secret incident. The host has no database access. It asks `./api` about the live run.

## Interface

The session owns `turn_timing`, which holds one numeric timing sample per executed turn and attempt. Only stored turn
lineage can authorize a sample. A late report can still describe a fenced attempt that held the turn.

`./workflows` exports `RunTimingSinks` and `RunInterval`. `RunWorkflow` reports slot waits, provisioning and turn
dispatches through the `timing.run` sink.

`./workflows` exports `RunWorkflow` under the child contract name `session.RunWorkflow.v1`.
It takes a `RunStart` and returns a final `RunOutcome`.
Open tickets keep their pinned launch settings when the factory is updated.
The `runState` query reports the current run state tag.
The `slotHeldBy` query names the runs that hold the slot this one waits for.

An agent turn interrupted by worker shutdown follows the same journal and fence recovery as a timed-out turn.
Worker shutdown and a stop recorded by the host cost no recovery, but a heartbeat timeout alone still counts.
On the runner's stop signal, `stopping()` marks prepared attempts so recovery can identify a stop even when the journal is missing or says only that the turn started.
A recorded loss still counts if the worker shuts down while saving the workspace.
Other run activities that exhaust their retries with `WorkerShutdown` are scheduled again with the same input.
An interrupted preparation gets up to five reschedules in all, including any that time out waiting for the host to return.
When the host has already issued or closed the attempt and cannot repeat preparation, the workflow tries once with a fresh fence.
A new turn that meets a stranded reservation waits up to sixty times for five seconds before returning the conflict.
When control finally refuses the text of a turn, the run gives the turn back and fails with `task_text_unsafe` or `task_text_unusable`.
Patch markers preserve the previous behaviour when replaying earlier history.

`compareAgents` compares the latest inventory with run records and the preceding look.
The host applies orders only to its own child handles or managed sandboxes.
The existing progress watch still decides when a working agent is silent.

An unavailable host during the initial worker check or provisioning ends the run with `provision_failed` once the fence is proved. A permanent profile refusal ends the run with `provision_failed`. Before provisioning, an exhausted binding waits without a slot and tries selection again when the timer expires. The owner can stop or cancel it. A new history carries the fence, pending commands, retry time and original eight-day limit. Each suspension counts against `run.turns_per_history` while the run has no session. A busy slot queues for at most eight days. If admission finds a provisioned account exhausted, the run gives up the request and ends with `failover_decided`. Every run that asked for a session requires the host to confirm its removal or absence before returning an outcome or opening a replacement. A turn slot alone proves nothing about the previous session. The workflow retries `cleanup_failed` after five and ten seconds within a single two-minute limit. If the host still cannot confirm cleanup, the run fails with `run_end_unproven` and carries its outcome in the details, even for completed work. A stop or replacement that cannot finish cleanup fails with `cleanup_failed`. An earlier error keeps its reason and cannot claim a safe end without that proof.

The workflow records a confirmed plan limit, a provider outage or a committed success once for the attempt that ran the turn. It also stores stream readings from a live result or its journal. An old or missing reading alone leaves admission open.

A run started by role gives up a turn interrupted by a plan limit or confirmed provider outage with `failover_fresh_session`.
A sealed or committed result wins first, even at the recovery limit.
The parent can replace the run only after the refusal is stored, the turn and slot are released, the run is fenced and the host confirms teardown.
The replacement marks its input as possibly seen and starts from the saved base or review head.
A writer's replacement goes on from the unfinished files of this run, also with another provider, if everything that its agents wrote was searched.

On an exact profile, a turn that hits a plan limit waits for the reported reset or uses exponential backoff if the reset is unknown. The run allows three retries, then ends with `quota_retries_exhausted`.

A run whose agent was shown a protected value isn't recovered or tried again, whether the turn or only its journal says so.
It is stored as failed, gives up its turn, slot and sandbox, and then fails with the error type `protected_value_shown`, since `RunOutcome` has no such cause.
A turn lost to a line of the program that the connector doesn't know (`unknown_frame`) ends the run the same way, with the error type `unknown_frame` and the line's name as its detail.
So does every other loss of the class `adapter_incompatible`, with the error type `program_mismatch` and the lost turn's reason: another attempt would meet the same program.
A run whose session control refused to assemble or the host failed to prepare ends the same way, with the error type `preparation_failed` and `<check>:<step>` as its detail.
A preparation that ran out of time has the detail `timed_out:provision`.
If the eight days of waiting for a provider end while its quota is still used up, the detail is `quota_wait_over`.
If the call for the assembly, the host or the run's token fails for good, the detail is the type of the error with the step `assembly`, `provision` or `token`.
The worker's log has both.
If the journal of an earlier turn is missing, the run ends with `run_end_unproven` instead.
**The run returns its outcome only if work may go on without it:** its last fence is stored, so nothing of it can write any more, and the host gave the end of every turn it was handed, or a journal that tells of one, without a protected value.
No journal, one that only says that the turn began, or one that can't be read within two minutes isn't enough.
The journal is read before the turn or its fence is given up, at a stop, a cancel and every failure, because control doesn't answer for it later.
Otherwise it fails with `run_end_unproven` and has the outcome in the details.
Only a run that completed before anybody cancelled it needs less: it returns its result also without a stored fence, and also if a turn was lost with its host and recovered.
**But a turn that was stopped must be known in every case.** After a stop the host reports only the stop, so a protected value stands in the journal alone.
If that journal can't be read, or names no end, it is asked for once more before the next fence of the run, at the latest when the run ends.
If it still says nothing, the run fails with `run_end_unproven`, also with a result.
A run that goes on in a new history carries the list of the turns that no journal tells of (`unread`).
Without that list, it counts as if a stopped turn had no journal.
A run that ends with an error says nothing, except `safe` in the details of `unknown_frame`, `program_mismatch`, `preparation_failed`, `progress_silent`, `progress_loop`, `protected_path`, a resume that got no sandbox, spending refusals `spend_limit` and `spend_unknown`, and the quota failures `quota_retries_exhausted` and `quota_reset_too_far`.
**Every end has limits:** a run that is cancelled, has failed or has to leave its provider stops waiting for whatever it hangs on after five minutes and fails with `end_overdue`.
Only a completed run waits on, so that an outage doesn't cost its result.
Then each run has three minutes for the journal and the fence, and two for its sandbox.
Only after a proven cleanup does it give its slot back.
It tries that until it succeeds or is cancelled, because a later run of the same item would wait for the slot, and an outage must not cost a ticket.
A cancelled or superseded run has two minutes.
A failed or superseded run that still holds the slot then cannot say that work may go on without it, so its item ends, and that frees the slot.
The same holds for any run that the owner cancelled by itself, because its item could start another one in the same stage.
The factory cancels a run only when its stage or item ends, which frees the slot anyway.
**Known limit:** if control refuses the release for good, a completed run still returns its result.
A later run of the item then waits for the slot until the item leaves the stage or is cancelled.
The worker's log says `The slot could not be given back`, with the project, item and run.
The run decides its end after teardown.
It then has ten minutes for its gates and mail, with up to one minute for its summary in parallel.
An end by an error leaves no summary.
Failures in the gates, mail or summary are logged and leave the end unchanged.
A stop tells a running turn to end at once.
Then the run stays `stopping` until it has read the turn's journal, two minutes at most, also if a cancel or a fence comes meanwhile.
A protected value in it ends the run with `protected_value_shown`, also if a resume is waiting.
A stop, cancel or fence overrules every resume that came before it, and a cancel holds for good.
A stopped run waits for a command or successor, without a limit.
It has two minutes each to give its slot and its sandbox back.
It retries a failed slot release before it goes on.
A resume that comes while the run is still stopping counts once it is stopped.
It keeps the run.
If the agent had finished the step before the stop, its result is handed in and nothing is set up.
Otherwise the run is `idle` again as soon as its provider is chosen and gets a new attempt in a new sandbox.
The host checks whether it can restore the conversation and the workspace.
A resume that gets no sandbox ends the run with the error type `provision_failed` or `auth_isolation_unsupported`.

A run already closing when the worker is updated may miss its summary.

What a run can still show after a stop, and so whether work may go on without it:

| What happens                          | Its fence                          | What it knows of its turns                                                                                            |
| ------------------------------------- | ---------------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| It is stopped                         | stored, so nothing of it can write | the journal of the stopped turn was read. If that failed, or it names no end, the run remembers it and asks once more |
| It is resumed                         | gone: a new attempt can write      | as before. The new turn is added when it is handed out                                                                |
| It completes after that               | stored as it closes                | its result counts only if the journal of the stopped turn is known by then                                            |
| It is given up while it is stopped    | stored since the stop              | shown, if every journal was read                                                                                      |
| It is given up after a resume         | stored again as it closes          | shown only if every turn is known, also those before the stop                                                         |
| Its resume gets no sandbox            | stored again as it closes          | the same. It fails with `provision_failed` or `auth_isolation_unsupported`, and says `safe` if it can                 |
| Its resume hangs until it is given up | stored again as it closes          | not shown: it ends with `end_overdue` after five minutes                                                              |

A run whose agent asked the owner gives up its session and its slot and waits. What each event does to that wait:

| Where the run is         | Event                                | Attempt                      | Question                                            | What follows                                                  |
| ------------------------ | ------------------------------------ | ---------------------------- | --------------------------------------------------- | ------------------------------------------------------------- |
| waits (`awaiting_input`) | answer or end of its time            | the live one                 | answered or timed out                               | the next session starts with the choice or the recommendation |
| waits                    | stop                                 | fenced                       | stays open, its time runs on                        | the run is `stopped`                                          |
| `stopped`                | answer                               | none                         | the choice is stored                                | the run stays stopped                                         |
| waits, or waits again    | the run is fenced for another reason | fenced                       | stays open, but an answer is refused until a resume | the run is `stopped`                                          |
| `stopped`                | resume, still open                   | a new one, without a session | stays open                                          | the run waits again, now as `idle`                            |
| `stopped`                | resume, answered or timed out        | a new one                    | read once                                           | the next session starts                                       |
| waits again (`idle`)     | answer or end of its time            | the one from the resume      | answered or timed out                               | the next session starts                                       |
| waits again              | stop                                 | fenced                       | stays open                                          | as at the first stop                                          |
| any of these             | cancel, or the run ends              | fenced                       | cancelled, nobody can answer it any more            | the run ends                                                  |

Storage takes an answer for a live attempt, or for a run that the owner stopped. It hands the answer out only to a live attempt, so a resume gets one before anything else.

A turn that nobody stopped can be lost with its host, for example when that crashes. Its journal then says only that it began. The run recovers and its result counts, because every restart would otherwise end the ticket. That holds also if the owner stops the run while the loss is still being stored. **Limit:** if the agent was shown a protected value in the last moment before the crash, nobody wrote that down, and nobody learns of it. A run that is cancelled or stopped after such a loss doesn't count without a journal for every turn.

### Control activities

`./activities` exports `sessionActivities(options)`. It takes every dependency as an argument and returns the validated handlers of one project. Each write calls one stored function in one transaction. The runs and channel domains hold the rules.

- `context` is the project's resolved storage scope. `service` names the worker and build recorded with each fact.
- `files.readJournal(journalId)` returns the journal file as the host wrote it. `files.readSummary(journalId, digest)` returns the change summary stored under the digest in the seal. `files.readAnswer(digest)` returns the answer of a review in the same way. Return `undefined` when a file is not there. The call is repeated, and after at least five misses over five minutes it fails for good with `journal_not_found`, `summary_not_found` or `answer_not_found`, which ends the run. A read that throws is no miss and is repeated without a limit. Worker and host must share these files.
- `modelPrices` supplies the registered model prices for turn admission.
- `tokenLifetimeMs` bounds a run token. A new attempt gets a new token.
- `interruption(request)` answers what the stored command, cancel or fence named by the request asked for: a stop, a cancel, a fence with its reason, a resume or a successor. The request itself doesn't say. Without an answer the transition is refused with `invalid_request` before anything is recorded, so every fence signal needs its `causeRef`. A cancel by Temporal names the run itself and needs no lookup.
- `session.prepareCommit.v1` checks the live reservation, the batch and the seal, and derives the command from the journal. It stores nothing. It refuses a journal that this attempt neither wrote nor took over. The checkpoint keeps the sealed summary digest even if another run adds labels to the same head. The checkpoint ID covers the turn and the seal, so `session.commitTurn.v1` can't store another completion than the prepared one.
- Every agent hands in its handoff through the workspace tool `handoff`, which checks the form and the secrets at once.
  Its final message keeps its form.
  The host seals the last one of the turn in the journal, with the start of the program and the short questions it asked for the turn.
  `session.commitTurn.v1` stores them with the result.
  A missing handoff never fails a turn: the storage writes one with the result or when the run ends.
- The agent of a short question has no tools, so it is asked once more in the same conversation for its handoff, which the host checks the same way.
  The host logs and keeps the question name and its accepted verdict or final error kind as factory facts, without model or program text.
  Its answer counts at once: the host goes on with it, and only the end of the turn waits for the handoff, half a minute at most.
  If the program keeps no conversation, the factory writes the handoff.
  `keepQuestion` stores the record at once, since the turn can still be stopped.
- The host reads earlier handoffs with `handoffs` each time it shows them, so a removed one is not shown again.
  If they can't be read, the turn goes on without them and says so.
- A turn that waits, asks for approval or posts messages is refused before anything is written.
- Nothing sends messages between runs yet, so a run ends without unread ones and needs no hand-over. A redirect is refused with `invalid_request`.
- A repeated call gets its stored answer first, before any file or fact is looked up.
- **A finished turn is committed once, or the run ends with a reason.** A new attempt commits a journal that the lost one sealed, under the same turn number, also after a second crash and at the recovery limit. A stop or fence that arrives before the commit comes after it. If storage is already fenced, the run ends with `attempt_superseded`.
- A turn that was lost before it finished is given up with its stored reason. The next one has a new number and says that the agent may have seen the input. No turn continues in an old agent session, so a turn that hits a plan limit is given up too.
- Recovery retries the journal for up to five minutes after a lost turn.
  A stop, cancel or fence interrupts the wait.
  When the wait expires or is interrupted, the run checks the journal once more for up to two minutes and commits a sealed result before handling any command.
  If the host stays unreachable, a stored commit counts.
  Without one the run fails with `journal_unread` and never repeats the turn.
- A recovery waits at most five minutes for a journal that stays incomplete. Then the run ends with `recovery_exhausted`. A stop or cancel ends the wait at once and gives the turn up.
- Every end of a run ends its tokens, also an end by an error.

Known limits:

- The workflow is a trusted caller. Apart from an interruption, a committed turn and the final result, which must be stored, the handlers take its word for the state it asks for.
- The link to a predecessor run is not verified. No activity gets it.
- A failed provision is always recorded as `provision_failed`. The outcome of the run has the exact cause.
- A stop during a running turn gives the turn up, even if the host finishes it at that moment.

`./activities` also exports `recordAssembly(host)`. It implements `session.recordAssembly.v1` for one project. It builds the session from the stage's pinned release, the item's stage and a settings snapshot. Before it returns the receipt, it writes two files to the project's file store as canonical JSON:

- the launch content, under `launchContentDigest`;
- the `SessionAssembly`, under `assemblyDigest`. It names the profile.

Assembly checks `question_holds` for the item before selecting tools, including on resume and for closing runs. A listed item cannot use `pipeline_ask`.

The session host can check both without a token.
A tool outside `servedTools`, a skill the release lacks, a revoked release and an unknown model profile give a stored refusal.
With `shippedSkillDigests`, new assemblies pin the build's digest for each skill selected from the release.
A selected skill missing from that build gives a stored refusal and a message naming it.
A stage of the validator reviews the finished change that `reviewed(itemId, traversalId)` names, and fails when there is none.
For a `big` one each of the two reviewers gets a `focus` and its own task.
A reviewer returning alone to an objection keeps that assignment and checks both concerns on the entire correction.
Its launch content has `review`, its workspace is the commit under review, its rules ask for one JSON object as the last message, and it gets no tool of the factory.
The host quotes a scanned pull request brief from the change's commit messages and reports any omissions.
The initial review quotes brief writer handoffs.
A correction review quotes the writers' responses and earlier review handoffs, accounts for missing or shortened material, and verifies the effects of the correction across the change.
A rewrite gets a full review.
With `ownText`, the user's text for the role and stage stands at the end of all these rules, under a sentence that says it can't lift any rule.
It is read once for each session.
If it can't be used, the assembly is refused, so the run ends before it starts and a finished change stays.
With `ownSkills`, the user's own skills join those of the release, except each one that a deny names: `report` gets one line about it.
Their names and digests are read and stored once for each session, too.
If one that no deny names can't be used, the assembly is refused in the same way.
So it is when two skills of the run have the same files, because an assembly takes each digest once: `report` says so without their names.
A later attempt that resumes the session gets the first assembly, with the own skills of that time.
Assembly uses the work type captured at intake when present, or the installed definition for an older start without a snapshot.
Role definitions and common defaults come from the installed packs.

A researcher in either research stage runs in code mode on the original revision.
The host gives it a read-only clone, `read_file`, `search` and `handoff`, without a proxy.
The only factory tool it can get is `checkpoint`.
It discards the raw transcript and accepts only a valid brief, a plan's decided direction or a report after the last tool call.
Both the message and the bound artifact must fit in 64 KiB.
The host checks cited lines in regular files at the pinned revision.
Withholding ends the run immediately with `brief_withheld` or `report_withheld`.
After clean exact and pattern scans the host calls `keepArtifact` and seals `resultDigest` separately from a review.
Control checks the bytes from `files.readResult(digest)` before commit.
A missing file follows the same retry limit as a review and ends with `result_not_found`.

### Turn admission

For a capped start, the workflow calls `session.meterTurn.v1` after presentation and immediately before each host invocation. It uses the turn’s settings snapshot. A completed journal goes straight to commit. A stop before handoff or a confirmed failure before input marks the allowance as unused on abandonment. The host confirms it only when the session handle says that nothing was sent, and its journal has to say the same. Missing reports block both kinds of cap. A money cap also requires prices for earlier attempts and the proposed model. The usage domain compares upper bounds when the cache split is unknown. With the cap off the workflow skips admission and the host still reports usage.

### Project spend

`./api` exports `projectSpend(context, prices)` for the HTTP binding after it opens the project for its owner or a chat of theirs.
The binding supplies the registered model prices and the newest verification date.
The API reads starts and attempts in one snapshot and returns the usage domain's estimates, gaps and limit assessments.

`./api` exports `itemRunSpend(context, itemId, prices)` for the same callers.
It prices each attempt with its own model and gives the same subtotal as the ticket or unlinked start in project spend.
It describes each run from the stored launch, try and run order, verified review answers and run state.
A purpose or result without evidence reads `not recorded`.
The run includes its recorded conversation decision, or null when unknown.
It prefers a takeover, then a continuation from the previous round, then the latest start or resume.
Runs with no possible model call have zero usage, and runs with missing counts say so even when some reports were priced.

### Retro suggestions

`retroSuggestions` reads the suggestion block from a verified report, numbers the suggestions in order and reports their state from the stored answers.
An accepted setting is shown as `done`.
`readSuggestionWork` marks an accepted own-layer entry `done` when its commit time is supplied and measures it around that commit time once a week has passed, and `retroObjective` includes the quoted own instructions and other entry names.
`retroObjective` leaves out what is marked sensitive, counts it by kind in `omittedSensitive` and carries only the labels of what it quotes.
A sensitive ticket still counts in the numbers, but its key and objections are not named, and all its objections of the last week count as left out.
If every ticket of the two weeks is sensitive, the answer has `nothingReadable`, and intake ends the retro.
A daily retro needs a ticket that ended after the last retro began.
A retro that failed or was cancelled before its agent reported any use doesn't count as one, so the next day's retro looks at the same tickets.
`readRetroObjective` takes another builder only for a test, which shows on stored tickets what the builder before 6de73699b caused.

### Retro numbers

`./api` exports `readRetroNumbers(context, from, to)` and the pure `retroNumbers(items, from, to)` that it uses, with `shippedSummary`, which says whose added lines a try counts: those of its last join, or else of the commit that shipping would take from its last writing pass. Times are epoch milliseconds, and `to` is outside the period. The read takes one snapshot and, unlike project spend and item time, answers a service too: it gives only counts and reason codes.

Each try of a ticket that ended in the period counts, with all its facts, also those from before the period. `tickets` counts each ticket once. A delivered item that was closed since counts as delivered, at the time of its delivery. A sum or median covers only the tries that recorded the value, says how many those are, and is null if none did. A try's tokens are unknown if one of its attempts never reported. Added lines count delivered changes whose stored file list is whole, a joined change as its joined commit adds them to the target branch. **Limit:** a start that never got an item, or whose end has no stored time, is in no period.

### Answers for the host

A session host has no database. `./api` exports `hostStore({ db, principal, projectId })`, which reads the answers from PostgreSQL, and `serveHostQuestions(stores, key, port)`, which takes a map from project ID to store or a function returning the current map once per question. It serves the stores at `http://127.0.0.1:<port>/host/v1/projects/<projectId>/<question>`. `liveAnswers({ url, key, projectId })` of `./activities/host` asks there. The older address `/host/v1/<question>` works only with one project or a single store supplied directly.

- `binding` says whether a token is bound to the live attempt. `original` gives the batch ID and content digest that a lost attempt of the same run was given, and an explicit `null` when it was given none. An attempt that never held the turn is refused, so a finished turn can't pass for one that never began. `policy` gives the protected paths, the run's labels and the name of the branch. `turn` gives the execution that is stored for the attempt's turn, so the host refuses a request with another batch or content. `staged` lists the messages the turn has staged. Each of these checks the live attempt first. `ended` takes up to 100 runs and names those whose item has ended. `used` is the one that writes: it stores what an attempt at a turn used. It takes the run's ID, the numbers of the attempt and the turn, and counts of new input, cached input and output tokens. An optional `cacheWriteTokens` counts the part of new input written to the cache. The first report and its receipt time stay together, even when a later report has more detail. It doesn't check the live attempt, since a replaced one has used its tokens, too.
- `activity` accepts up to 32 mapped rows or an empty heartbeat for the live, reserved turn. Give each project's store the same `activityBuffer()` as `activity`. Its `read({ logicalTurn, fence })` returns the latest 200 rows and their freshness for that execution, or nothing. It grants no access. Check the reservation and the caller before reading. The buffer keeps ten executions. Six seconds of silence expires the rows. A newer batch can resume a stale turn. Only a newer launch under the same reservation can supersede a finished launch.
- `output` carries a scanned assistant message or a notice that messages were dropped, withheld or unavailable.
  Give the stores the same `outputBuffer()`.
  It keeps message windows for up to ten executions in memory, and the latest report of every live execution until the turn ends.
  Each window holds the latest 100 messages within 64 KiB, up to 16 KiB per message.
  Silence leaves the window intact.
  Final timing clears it.
  A restart loses it.
- The same private `output` channel accepts the latest scanned workspace command for a live execution.
  Each snapshot replaces the last in memory and expires with the turn.
  `readRunCommand(context, runId, output, clean)` checks the verified owner, the reservation and the fence before applying the API's scan to the answer.
  A match hides this command even if later lines would pass.
  Commands never enter agent messages or progress reports.
- `readRunOutput(context, runId, output)` requires the verified owner's context. Both publication and reading check the live reservation and fence. An ended or replaced turn has no readable text. Show these untrusted statements as plain text with controls escaped. They prove nothing.
- `readRunActivity(context, runId, activity)` takes a freshly authorized owner context and that same buffer. It reads the stored phase and fence on every call. Only a matching live reservation in `in_turn` can show observations. Without observations the answer has `absent` freshness and no rows.
- `roundScope` reads a ticket's scope decision or sends one from the existing round design turn after three review objections.
  It checks the live turn and its labels.
  Writers and reviewers get the current decision verbatim from the tracker-backed reader.
  It follows the owner's decisions in the objective, and an owner's decision takes precedence, whichever came first.
  After the decision a review checks only whether its required points and open objections are settled and whether the last correction broke something.
  A full review of a rewrite also gets the diff since the last review, so it can tell what the correction broke from what was already missing.
  Without that diff it counts something as broken only if the code or an earlier objection shows that it worked before, and notes the rest.
  Reviewers note any other finding in the summary and still block on real harm or weaker protection.
  For objections of one kind that keep coming back, the design turn is told to set one rule instead of listing cases.
  It compares the earlier review findings that the writer's objective quotes.
  If the current decision cannot be read safely, the affected turn stops before sending its objective.
- `place` gives the runner the owner's choice that counts for one item, with its folders and commands on this computer, or `null` when the project file decides.
- `ticket` gives the control worker the task text of one item's ticket as its tracker has it now, or `null` for work without a ticket.
  It names no turn, because it is asked before the next one exists.
  A ticket that can't be read gives no answer.
- `allowance` says whether the live turn may start its program once more: `allow`, `spend_limit` or `spend_unknown`.
  It takes what the turn has used so far, because storage gets that only at the end of the turn.
  It decides like turn admission, with the settings the turn was admitted under, and stores nothing.
  A turn without a spending limit may always go on.
  Missing usage of this turn or of another one of the item is unknown.
- `split` sends a bounded ticket list from the private runner to the API after checking the live turn and its labels.
  The API allows up to 110 seconds for the tracker operation.
- `timing` stores the final counts and times against the executed turn's lineage, even after replacement. The app can pass separate repositories as `observations` to isolate these questions from the other calls.
- When supplied to `hostStore` by the app, `checked` runs after the project scope check and replaces the project's set of available profile digests in memory. The app takes only newer reports, ordered by `runnerStart` and then `sequence`. Each digest covers the profile ID, provider, program and adapter versions and their digests. The caller sends an empty set before reading the programs. This report never authorizes a launch.
- Each project address refuses a question about another project.
  Usage carries no project ID in the body, so the address alone selects the store.
  The caller needs the key.
  **It doesn't defend against programs of the same user:** they can read the key and could take the port.
  It defends against the agent, its container and web pages.
  A program that takes the port before the API does would receive the key, which is the same limit.
  A question and its answer each have at most 256 KiB.
  Answers other than split and round-scope results have ten seconds.
  A second `Host` is refused like a wrong one.
  Anything outside these questions is refused before the store is asked.
- **Limit:** `policy` fails for an item with more than 5,000 pieces of evidence, because it reads all their labels.
- **Without an answer the call fails**, whether nobody listens, the database is down or the answer is late. A superseded attempt gets `attempt_superseded`.
- A turn with bound messages gives `invalid_request` for `original`, because messages can't be delivered yet.

### Host activities

`serveEnvironments` keeps a checked failure report in the private project host directory for the refused item.
`environmentFailure` reads that untrusted text for the API.
Another request for the same item clears the previous report.
For a saved environment, the same service checks the freshly fetched target and records the result against the saved configuration and commit.
A request can check the project without creating an item or writing an image pin.
Existing pinned tickets retain their images.

`reviewChanges` compares sealed Git objects in a temporary bare repository and returns changed files and line counts (from the conflicted tree when there is one) or proof that the new target preserved the change.
It grants no approval.

`turnObservation(tools, startedAtMs, now)` maps one execution's runtime events to activity rows. Give it the full tool names enabled for that launch, the UTC start in milliseconds and a monotonic reading. Pass each event and a new reading to `observe`, and call `interrupt(now)` if the stream stops early. Activity rows carry no conversation text, commands, arguments, file contents or tool results. Only known, enabled tools get a name. Calls are numbered within the turn. The final update measures the interval from session start, counting overlapping tools once. Missing starts, unmatched calls and interruptions leave the measurement incomplete.

The read-only researcher can also return a triage finding or a single test for the unreleased bug route. `session.reproduce.v1` runs the sealed test on the original revision. The result is a report from untrusted code and cannot authorize shipping. **Before the bug route is released,** the host must ask control after writing the reproduction's marker whether the item still holds its turn, as it does for a session. Until then an item can give up its slot just before the reproduction starts, if its workflow is terminated from outside or the call times out on a slow host.

`await createSessionHost(options)` opens as many worker slots as `maxSessions` says, one if it is absent, shared by all profiles of a project. A run cannot take a slot until the session in it ends. Pass its `activities` to `registerActivities`. Use a dedicated private root on persistent local storage, outside every container mount. One host owns each root. Hosts in one runner can share a proxy settings file. Only that process may write it. Each successful update also removes credentials whose revocation failed. After ten seconds without a result the runner reports `proxy_writer_stopped` and refuses all further updates to that file. Each refused update repeats the advice. Check the disk, then stop the factory and start it again with the same projects so the runner can recover their cleanup plans. Supply the same data root to the workspace and container connectors.

- Supply `accountEmails` from `readAccountEmails(file)`. It gives the usable addresses of a private file with one `provider: address` line each, or none if there is no such file. Every run protects every listed address, and an unknown address stops nothing.
- Supply `profiles` keyed by ID with provider, model, effort and account reference.
  Supply `createRuntime` for the named provider and bare gateway tool names.
  The host adds the five sandbox tools.
  Each profile has its own runtime and native session references where supported.
  The host checks the CLI pins and the model and effort before launch.
  The same adapter version must match the release configuration digest.
  A different shipped adapter version uses its current checked configuration.
  Without a `probe` the assembly names the start options as `<provider>-<adapterVersion>`.
  For a runtime with a `probe`, use `await host.pins(profileId)` to build its request.
  A higher generation, a change to the checked program or settings, or a call to `onHostTool` withdraws its pass and calls `onInvalidated(profileId)` if supplied.
  The request ID identifies that evidence.
  Quota polling requires an available runtime for the configured provider and account.
- `session.workerStatus.v1` answers on the snapshot machine before profile selection.
  It reads the installed program, verifies the isolation pass where required and gives scheduling its versions, digests, account reference and polling capability or a fixed refusal.
  Before choice the workflow refreshes stale, missing or partial readings once per pollable account in the binding.
  An exact start checks only its named profile for polling and still asks scheduling for that exact pair.
  A refusal prompts a new poll of the affected account when possible.
  A run keeps its chosen profile through recovery and resume.
- `readLaunch(receipt)` returns the authenticated receipt, profile ID, program and adapter versions and digests, and stored launch content.
  The host uses only the named profile and requires its current pins to match the release.
  With `review` in it, the host clones its own sealed copy of the change, or the checked copy of its join that `joinedMirror` names, read-only, without a network, and starts the session with the workspace tools alone.
  A review can import the previous reviewed commit from a sealed mirror before the read-only mount.
  With `mergeHead` it reproduces the conflicted tree and verifies its ID before offering the resolution diff.
  The checkout and answer stay on the new head.
  The content pins the optional local repository identity and base commit, model, effort, sandbox image digest, skill IDs and digests, and rules.
  A writer's prompt asks for a commit body of one short paragraph, or `## ` sections when the user's instructions name pull request sections, omitting any section that does not apply.
  With `workspace.start` the clone begins at the commit of an earlier turn, taken from that turn's mirror, and the agent is told so.
  The change still counts from the base commit.
  A review return with visible owner input can seal the clean starting commit again if the writer records how that input settles the objection in its handoff.
  The stored summary keeps its original checks and the next review judges the explanation alongside the owner input.
  When `workspace.nextWriter` is set, the repository check still records its result on the summary without prompting the first writer to repair a failure.
  When `workspace.start.adoptable` is explicitly false, the host verifies the owner's returned snapshot before showing it to the writer, who replaces the snapshot with the finished commit.
  When `workspace.start.adoptable` is true, a clean checkout left at the starting commit checks that commit, reports no missing commit when it passes, and records a failure observation on the completed turn when uncommitted edits remain or the check fails.
  The first stage of a new round receives its reason at the beginning of its rules.
  On every third return to work, `rulesWithRoundHistory` from `./activities` asks the writer to diagnose the latest round ends and pick one next step before editing.
  Helpers receive their assigned work without these instructions.
  The option to ask the user appears only when the question tool is available.
  When the host has a tool-free model, it asks for a diagnosis and next step before starting that writer.
  The model may propose a split when recent rounds show evidence of a change and the diagnosis establishes that size is the cause.
  A split decision assigns requirements and acceptance criteria to the original and the follow-ups, keeping tests with their implementation.
  The original keeps anything the follow-ups do not explicitly cover.
  The host keeps the scanned split privately before asking the API to publish the follow-ups for the live turn.
  It keeps other advice, too, so an interrupted round gets the same decision again.
  A conversation that began without a decision goes on without one.
  The host stops before starting a writer or reviewer if a split remains unconfirmed and reports the missing titles after scanning them.
  The writer and reviewer receive the scope of the confirmed follow-ups alongside the original ticket.
  The model gets the ticket, the retained round ends with their elapsed time and the recorded writer patches when the launch carries their digests and their labels allow it.
  The host also compares consecutive recorded target bases through the incoming base and includes the resulting diffs and the current changes in the workspace.
  The host scans these patches before sharing them with the model.
  Missing evidence is named together in the prompt.
  The host scans the advice before adding it to the writer's objective and reports `round_design_failed` if the writer must diagnose the round on its own.
  With `workspace.earlier` the host lays the finished change of the preceding round over a writer's fresh clone as uncommitted changes, with every conflict in it, and the first turn is told so, with any quoted reviewer objection.
  With `earlier.merge` it takes that commit from its sealed local copy into `refs/factory/finished` and merges it from the commit it began with, without committing, so the resolution becomes one commit on the target.
  It applies the stored diff instead when the copy is gone or the merge fails.
  A diff that is gone or can't be laid down leaves the clean clone and gives the writer the reason, the private diff reference and any objection.
  After a clash the round's rules name the resolution as the writer's only task.
  The run takes over `earlier.labels` when its assembly is stored.
  With `workspace.pushed` the host takes the last pushed commit from a sealed local copy into `refs/factory/last-pushed` without moving the checkout.
  The first turn points to the ref when the worker found fewer files in the carried change.
  A refused join is explained in the new round's rules with a step the writer can take.
  Resolve repository IDs to local paths and approved hosts.
  Supply skill files as relative names, executable bits and bytes.
  Use the private content store for launch, since the run has no bound bearer yet.
- `readLaunch` can name the run's own `place`, which then replaces the host's `machine` and `proxy` for that run alone.
  Supply both places as `places`, so that recovery can end what an earlier run left in either.
- With `machine`, the host prepares only writers, reviews and research with a workspace and no project environment image.
  The `ready` result echoes the launch image digest even though the host skips image checks, network creation and container startup.
  The prompt and the file tools name the run's real skills folder instead of the container's mount.
  `machine.open` receives the workspace path, that skills folder, the attempt's private scratch folder and the proxy environment.
  For a writer with allowed hosts, the host requires a local proxy and passes its port to `open`.
  A review or research run is opened as a reader, with the workspace as `kept`: it can't write to the checkout.
  It gets no proxy, allowed hosts or package registry, since its tools only read.
  The caller supplies an OS sandbox that enforces file access, sets a private `TMPDIR` and returns its command runtime and an ID.
  To recover parked work, the host calls `machine.open` again with the same workspace, skills and scratch folders, the parked folder as `kept`, an empty environment and no proxy port.
  Commands in both sandboxes may read the skills folder but never change it.
  The reader has no network and read-only access to the workspace and parked folder.
  It can write only in its own temporary folder.
  The host accepts a capture only after the reader's `endAll` confirms its processes have ended.
  If the read fails or times out, the host allows another 30 seconds for `open` to settle and `endAll` to confirm that the reader has stopped.
  A rejected `open` makes the capture unusable.
  If `open` stays pending or `endAll` fails to confirm the stop within that time, preparation fails with `machine_stop_failed` even for inherited work.
  The host records the machine run in its cleanup plan before opening the sandbox.
  It stops a finished writer through the sandbox runtime.
  After closing the program and tools, cleanup calls `machine.end(scratch)` even if preparation failed or the host restarted.
  The caller must find and end every process of the writer and its reader by the scratch path alone and return true only when none remain, including when none started.
  Without that confirmation the host revokes the proxy grant but keeps the marker and folders for another try.
  If recovery throws on startup, the host keeps the scratch folder whose operation ID matches the marker's filename, since it may be of a machine run.
  Once the processes have ended, the host parks unfinished work under the same conditions as for a container.
  Before removal it restores owner access to directories in the workspace and scratch folder without following symbolic links.
  Stopping and cleanup make no container engine calls.
  The host inventories machine agents without querying the container engine or reporting a container ID.
  A missing container cannot interrupt a machine agent.
- Provision returns the token hash.
  Control binds it to the project, fence and assembly.
  `binding(request)` must verify that complete binding against the live fence on every call.
  The proxy uses a separate random credential.
  Only the proxy token digest, proxy address and host list enter its settings file.
  The proxy environment bypasses the proxy for local loopback addresses.
- Supply `proxy` with a `settingsFile` and either a `containerId` or a `port`.
  The host connects a container proxy to the run's network and uses its address there on port 8080.
  With a port, it publishes `127.0.0.1` and uses that port without attaching the proxy to a network.
  Teardown revokes either grant and disconnects only a container proxy.
  Building a project environment requires a container proxy.
- `readTurn(execution)` authenticates the current reservation and returns its execution and stored objective plus ordered deliveries with IDs, labels and bodies.
- `checkRemarks(execution, reached)` checks for unbound direct remarks without returning their text.
  The runner can confirm delivery after model activity in the bound turn.
  An active writer with a waiting remark can yield after its tools finish, then take the new objective in the same workspace and conversation.
  For recovery, `original(request)` verifies that the fence is live and that the named attempt held the turn, and returns the stored batch ID and content digest, or `undefined` for a turn that was never presented.
  The host takes the rest of the execution from the sealed journal and refuses one of another run, turn, attempt, batch or content, or from a later fence.
  A live session keeps its native reference under its session ID.
  For a connector that supports restoration, the host also checkpoints the reference under the run as soon as the program names it.
  An interrupted run can restore its conversation under a new attempt after matching its launch, authority and current objective.
  For conversation recovery the host verifies the parked directory identity at its new location after an atomic move, with a recovery record saved before the move.
  A read-only workspace is rebuilt at the pinned revision.
  A crash leaves the checkpoint available for recovery, even when the worker that noticed it is still running.
  An unavailable conversation, a changed binding, missing files or a progress interruption starts a new conversation with the current preparation notes.
  A conversation that reached its length limit is forgotten while its workspace is kept for the replacement agent.
  Cleanup checks the saved directory identity before parking a workspace whose restoration was interrupted.
  A refusal before a session opens is handled in the same activity, after the old program has closed and its tool calls have ended.
  If the refused program's output could not be read in full, or one of its tool calls could not be searched, a writer's turn ends instead, and its files are not continued.
  The runner log and live work status say which choice was made and why.
  When a conversation opens, the host sends the fixed decision code to control for the run history.
  The objectives of continued rounds repeat the current review finding even when its wording is unchanged.
- Supply private output sinks, the list of rotated secrets and a scanner.
  `facts` returns trusted failures, staged requests and outstanding waits.
  A normal end without a wait is a result.
  The last message of a reviewer is its answer, if it is exactly one valid `ReviewAnswer` of at most 64 KiB about this commit and diff.
  Earlier messages, such as a progress line, are never part of it, whether or not a tool call stands between them, and this holds for every provider.
  A last message that is empty or blank is no answer, and no earlier message takes its place.
  The host cuts nothing out of the last message, so a progress line or any other words in it make the answer unreadable.
  A message that also calls a tool, a text said while a call runs and a text that the connector marks as `commentary` are no answer.
  Such a message or text after the object says that the work went on, so that object is no answer either.
  The same holds for a block that begins with a progress line inside the object, even if the joined text is valid JSON.
  Texts that the connector gives the same `message` are one message, and so are all pieces of a `fragmentedText` provider that names none.
  The host scans the answer, gives it to `keepArtifact` and seals its digest in the journal.
  Anything else is no answer: the host asks this reviewer once more in the same turn, about the same commit, and reports `review_asked_again`.
  Before that it asks `allowance` with what the turn has used.
  If the limit is reached, or the usage or the answer is missing, it reports `review_not_repeated` with the reason and starts nothing.
  A provider that ended well with `answer_missing` gets the same second go.
  Without a second go, without a valid answer to it, or when it doesn't come to an end, the host reports `review_unanswered`, and the run still completes.
  The other reviewer of a big change has a run of its own and isn't asked again.
- A writer that reports a workspace access blocker and finishes without a commit gets one retry within the turn's spending and time limits.
  If that retry also finishes without a commit, the host keeps the writer's checked final words in the item's handoff when the writer leaves no reason there.
  It can fall back to the first report if the retry has no words that can be kept.
- Supply a stable `hostId` for the pending usage folder under `usage/pending` and a bounded `used` request.
  The host saves running snapshot counts durably and keeps the connector's opaque recovery checkpoint until the invocation ends.
  The host reads the native record when the invocation ends without usable counts or when recovering its checkpoint on startup.
  Without a measurement the counts stay missing.
  A final measurement replaces that invocation's snapshot, and a second invocation adds its own total to the attempt.
  An upper-bound final measurement marks the attempt total as `atMost`.
  An omitted cache-write count in any invocation leaves the total cache-write count unknown.
  The host sends one total for the attempt to the store.
  The activity waits for the request afterward, up to cancellation or the host's deadline.
  On startup the host recovers its own checkpoints in the background, one at a time.
  When a connector reports cumulative counts, its saved conversation includes the latest counters reported by that connector.
  Call `retryUsage()` during periodic cleanup to resume a pass stopped by an unavailable store.
  Permanently refused, unreadable and invalid records are reported with fixed codes and discarded.
- Before the check below, the host looks for what `checkPush` would refuse as `protected_path` in the finished commit.
  A finding gives the writer, also a helper, one correction turn of its own in the same session, with the rule and up to 20 files of each kind.
  The names are scanned first, or the note says that they are withheld.
  A commit from the correction turn of the next paragraph gets the same look, unless the writer has had this correction.
  While commits stay refused, the factory check doesn't run, since it resets the workspace.
  The correction counts only if it commits any new files left by the first go and leaves nothing uncommitted.
  A writer who takes the refused commits back altogether ends without a commit.
  The look decides nothing: `checkPush` still checks the last commit, also when the look failed or its time ended.
  If `checkPush` then refuses it as `protected_path`, the turn is lost, and `report` gets the reason with the run and the scanned names.
  The run's next attempt gets the same rule and names with its objective, also when it restores the conversation.
  The host keeps at most eight of these notes in memory, and a restart loses them.
  A run whose last fresh start ends that way fails with `protected_path`.
  The workflow logs the run and the reason of every lost turn.
- When a writer ends with a commit, `runChangeChecks` from `./activities/host` reads the root scripts from the pinned base revision and runs `pnpm run check:changed` if the base defines it.
  Then it runs the build and the test command that `readLaunch` gives as `checkCommands`, in this order.
  They come from the project's settings, never from the change or a ticket.
  When an isolated writer finishes its assignment, the host looks for staged or untracked additions and for applied carried paths that are still dirty before running checks or accepting delegation.
  It gives the writer a correction in the same session and lists the paths after scanning them.
  The writer can commit the remaining work or restore it.
  If those paths are still dirty, the host reports the incomplete work and cleanup parks the workspace for recovery.
  For a helper, the host validates any commit against its assigned paths and includes a notice about the remaining files in the report the closing writer reads.
  For other writers, the host seals a normal completion without a change summary or delegation request, and a later round can still carry the last finished diff.
  The repository check runs for up to ten minutes in a fresh home in the writer's sandbox, on the finished commit with ignored files kept and `BASE` set to the pinned revision.
  It applies the same loopback proxy bypass to checks in existing sandboxes.
  The root scripts used during the check come from the base, including scripts called by `check:changed`.
  The settings' commands run like the agent's own, in the agent's home and with the same access, since an install step can put packages there.
  They may take up to an hour each and five idle minutes, and no install command runs again.
  They use the change's own scripts, and the approval's `package_commands` rule names a change to those.
  They run one after the other in one copy of the finished commit, as in a CI job, so the test finds everything the build left.
  Whatever they change there, the change that is delivered is the commit that the writer finished.
  A command that the turn's deadline ends keeps what it printed for the next round.
  The first command that fails ends the checks.
  A command of the settings must pass, so one that could not finish counts as failed, while an unfinished repository check has no verdict and the others still run.
  The summary's `checks` records each command, how it ended and its `place`: `sandbox`, or `machine` for work without a container.
  `fromSettings` marks the settings' commands.
  A check without a place is from an older summary and can be a command that a ticket named.
  The repository check can carry the fixed notice about database proofs deferred to pull request CI, independent of its exit code.
  For a failed check the output, including any notice, is limited to 2,000 bytes after the exact and pattern scans pass on both the raw and cleaned bytes.
  The host sets `BUN_OPTIONS` so that `bun test` also writes its JUnit report, and collects the reports of all runs in the check.
  Each check collects them through a pipe in a new private folder in the run's temporary folder and deletes that folder before the writer goes on, also when the check, the collection or a scan fails.
  The pipe leads to the host over the command's error stream, so the check writes no report file that a process left by a test could move or link.
  If a test moved, filled or replaced the pipe or its folder, reports can be missing and the check's verdict stands.
  If the folder can't be deleted, the host reports `check_report_not_deleted`, keeps the finished commit and gives the writer no further turn in that sandbox.
  From them it takes the first failed tests, each with its name and the first line of its message, and the number of the others.
  The report says only that a test timed out, so the limit comes from the result line in the output that has the same name and measured time.
  Without such a line the text says that the output doesn't give the limit.
  Nothing else in the output names a failed test or gives a message, because a test can print anything.
  If the runs count more failed tests than the reports name, the text gives the number that no report names.
  Reports that are incomplete or mixed name nothing, and if the report can't be set up, the check still runs.
  The writer and the summary get the same text about failed tests, and a sentence in it says what is left out.
  Below it the summary keeps up to 20 last lines of the output, as far as they fit.
  If failed tests are named and the output is at most 260 KiB long, only its line about failed steps follows.
  The host scans what each part was cut from, and then the note to the writer, the stored output and its form in the status, each exactly as it is shown.
  One finding withholds the output from all of them.
  The summary is scanned as it is stored when the commit is sealed, and a finding there keeps the output out of storage and the status.
  The result is evidence of mistakes in a workspace the writer also controlled.
  A nonzero exit gives the writer one correction turn in the same session, with the same text about failed tests and by the same rule up to 4 KB of the end of the output, framed as untrusted data.
  A file correction can precede or follow that check correction when both are needed.
  Without a clean scan the note says that the output is withheld.
  The host checks a new finished commit from that turn and otherwise keeps the first commit and result.
  Both end five minutes before the turn's time limit so the host can still seal the commit.
  `previousCheckFailure` from `./activities` frames the scanned output from the previous sealed summary for the new round's writer, using the output's digest so a retry gives the same frame.
  The note withholds the output if the summary or an earlier change in its lineage has sensitive labels.
  A summary that is stored already keeps its first `checks`.
- With `ask`, the host also takes one quick look at the first finished commit of a writer who works on the whole ticket: a small model gets the ticket, the added source lines without tests and generated files, the folders touched and the diff, and says whether the change is more than the ticket needs. A "yes" names at most three places and quotes the relevant requirement for each.
  The suggestions go to the writer in the same second go, so the look uses none of the item's returns.
  The writer preserves anything required by the ticket, an owner decision or a review finding. The look takes at most two minutes. If it fails, or a scan withholds its text, `report` gets `lean_look_failed` and the commit goes on unchanged. Its tokens are not in the turn's usage.
- On a changed result the host closes the tools, stops the sandbox and calls `checkPush` with the policy for that exact head. `stage` stores the summary, diff and private mirror location by journal ID. The mirror gets to that location just before the turn is sealed, so a turn that ends any other way leaves none. A summary without a completed journal names no mirror. The seal covers the summary digest. Unchanged work produces no mirror. **`removeEndedMirrors` removes the mirror after the item has ended.** Session teardown removes the disposable clone and preserves the mirror and journal.
- Optional `tracing` hooks register the proxy token, run token and digest for local redaction until attempt cleanup. Only a new execution starts a trace. Hooks receive turn identities, provider and model, and a success or failure indication. They must return immediately. The host never hands them the execution function.
- To observe actual executions, supply an optional dedicated Node worker as `observer`. The caller starts and stops it. In that worker, call `observeTurns(callback)`. Each `TurnObservation` carries the logical turn, fence, role, UTC start in milliseconds and mapped rows. A separate update with `output` carries no rows. The first update has no rows. The last includes timing, even on a failed launch or interruption. A sealed replay produces no updates. The runner supplies `publishTurns({ url, key, projectId })` as the callback. The host never waits for the callback. A slow or failed observer can lose updates. At most 200 updates can await acknowledgement, with the last place reserved for a final sample.
- `progress(line)` receives live warnings, recovery and the end of a warned invocation. The host checks for silence every 30 seconds. A `working` event resets silence without adding a step, releasing text or ending a warning about repeated failures. Provider retries can still look silent. An open tool suppresses silence warnings even if it hangs. After twelve silent minutes, or after the `quietMs` that the runtime names, the host interrupts the turn. It also interrupts after 20 matching failures in a row. For workspace tools the arguments and first line of the answer must match too. A call that throws counts with the fixed answer `the tool failed`.
- A silent or looping agent starts afresh within its recovery limit. At the limit it fails with `progress_silent` or `progress_loop`. Before recording the loss, the host has 30 seconds to take a writer's patch and scan it and the unquoted names and whole changed blobs from the temporary index, including link targets. The patch and raw data together must fit in 8 MiB. A protected value ends the run as `protected_value_shown`. A stop or deadline can still interrupt capture.
- Only a recorded stall leaves a note for the next attempt at the same starting revision. The host keeps at most eight entries in memory. A restart loses them. Incomplete or late capture reports `progress_capture_failed` and leaves only the reason and a warning that changes could not be kept.
- A clean patch goes into the new workspace as uncommitted changes. A failed apply reports `progress_apply_failed` and the attempt starts without those changes. After an interrupted apply the host resets and checks the tree first. If it cannot confirm a clean start, preparation fails with the same code.
- Interrupted writer work is parked by run and assignment, with its starting revision in the member name.
  The host uses the fresh clone's Git configuration and checks the parked index for staged additions.
  If a staged addition differs from its working copy, the host retains both versions in the original workspace because the handoff carries one tree.
  The host scans the patch, literal paths and changed blobs before restoration.
  The host verifies the applied patch against the captured tree, or restores from the tree and leaves overlaps with a moved target as unmerged index entries.
  A run without kept work of its own takes the newest that another run of the same assignment left, whichever provider that run had.
  A writer that ends normally without a commit of its own leaves its files in the same way.
  A run in which a protected value was seen keeps no work, also if the host crashes right after.
  Everything in a writer's request to the workspace tools is searched before it is answered, also its ID, a repeated name and what no tool would accept.
  A protected value in it ends the turn with `protected_value_shown`, except for the login of the run's own proxy.
  A call whose text could not be searched still runs, and one that could not be read, or is not valid UTF-8, is refused, but after either no later agent takes the work over.
  The search also covers the text that a connector tells as `dropped`, which is never stored and which no answer and no live view contains.
  If the output ended with something that could not be read, or could not be searched in full, no later agent takes the work over, not even one of the same run.
  This also holds after a stop or a silence, and for a stream without its last event.
  The folder stays until the item ends, the log names it, and the status of the next agent says that it started from the last finished change.
  Work that a crash of the host cut off stays with its own run, and no other run takes it.
  If the reader's stop cannot be confirmed, preparation fails with `machine_stop_failed` and the kept workspace stays in place, even for inherited work.
  If a handoff exceeds the size limit, the host sets the work aside until the item ends and the run starts without those edits.
  For other recovery failures, the run's own work stays for a later attempt and preparation fails.
  If the work came from another run, the host sets it aside until the item ends and the run starts without those edits.
  The writer's objective gives the reason and location of the latest retained copy for each reason in its run.
  Older copies move aside using the existing kept-work storage.
  The host records the verified replacement before retiring the kept workspace.
  The runner can still remove kept work from ended runs.
- For an owner takeover, `savedConversationId` returns the run's native conversation ID only when the kept folder's device and inode match the saved workspace.
  A missing or unreadable record or folder gives no ID.
  The offline operator requests strict reads to distinguish an unreadable checkpoint from a missing one.
- `report(code, next)` gives the owner fixed advice for an unreadable program, a failed probe, a missing or refused login, or a plan limit during a turn.
  It also names the fixed code of output that the connector doesn't know or can't read.
  It never includes program output.
- `report` receives `preparation_failed` for every preparation that the host could not finish, with the run, the kind of failure and the step.
  The kind is the code of a refusal, or the code or class of an unexpected error, never its text.
  The answer names an unexpected error as `unexpected_<step>_<kind>`.
  A container engine that can't be reached, doesn't answer in time or answers with status 503 gives `engine_unavailable`.
  Every other failure gives the name of the failed check, also a socket that the runner may not use.
  The text of the engine's answer never decides this, so a longer overload that it reports with another status counts, too.
  That holds for the image, the network, the proxy's connection, the sandbox and the cleanup that a new run waits for.
  Only its own word that it has no such image gives `image_missing`.
- `report` also receives fixed cleanup and missing-commit codes. A cleanup step that takes more than two minutes reports `cleanup_pending` and keeps the host occupied. The host retries failed program and view closes with their original handles while the worker lives. It empties the folders only after the agent’s container is known to be gone. The network and folders stay for a retry if inventory, removal or emptying failed. If a restarted worker finds the network gone, it makes it again to empty the folders. A completed turn keeps its result when its cleanup fails: the next provision or teardown tries again. Startup retries interrupted cleanup by operation ID. An attempt whose worker was killed before its token existed can be provisioned again, after a new check. Once a token was issued or teardown confirmed absence, even a delayed provision needs a new fence. `turn_lost` names every loss of a turn, `attempt_superseded` as its reason included. A run keeps its slot on the host until its teardown, also while it waits. When all slots are taken, another run gets `host_busy`, and its teardown answers `absent`. A sealed turn can be read again without dispatch.

### Live text

Every session prompt asks for a progress line about every three minutes and at the start of each part.
The live output window keeps the latest valid line of scanned text for each execution, even when the message leaves the window.
A cut last line, a replay or a malformed line cannot replace it.
Withholding or losing the scan clears it.
For a visible working run, `readAgentStatus` checks the current reservation and gives the launch or finish time, the timestamped progress line and the last observed agent event when available.
Empty heartbeats keep the activity window connected without changing the last event time.
The host can also publish a fixed conversation recovery report through this view.
The report has no effect on the run or its result.

Only complete `assistant.text` messages enter the live view.
The host groups consecutive pieces for providers that declare fragmented text.
Before cutting a message or giving it to the observer worker, the host checks all text of the turn so far, both joined directly and with a line break between the pieces that the program gave.
When the writer gets a second go in the same turn, its text is checked together with that of the first go, and a failed check still counts.
Both the exact scan and the pattern scan must pass.
A finding withholds this and all later messages.
Missing, failed or late scans stop release.
**Limit:** a fragment already shown before another message completes a secret cannot be recalled.

One scan runs at a time beside the turn, with five seconds for each message and room for eight waiting messages. A full queue drops the newest message and marks a gap. Its text still counts in later scans. The turn never waits for this view and a failed observation cannot fail it. The independent final transcript check still applies.

### Live commands

The host observes the workspace `run` command, including a review's requested Git diff.
File helpers, review preparation and cleanup commands are private to the host.
Only the latest command can send a changed snapshot, at most once per second.
The host checks the original command and the latest output with the same exact and pattern scans as live messages.
The output scan includes up to 64 KiB before the last 8 KiB, and only deeply indented base64 lines can exceed that margin of 16 times the maximum protected value length.
The host checks the displayed text again after replacing controls and shortening it to one command line and up to 20 output lines.
Only complete lines appear while running.
A normal exit completes the last line too, showing its tail if the line alone exceeds 8 KiB.
As with any streamed text, a fragment shorter than 16 characters can appear while a value is still being written.
A match withholds both texts for that command, and a failed or missing scan makes them unavailable after at most five seconds.
Neither affects the independent tool answer or starts containment.
A lost update, a newer command or the end of the turn can leave a command or its exit unseen.

For each live command the host samples CPU time and bytes written at the start and every 30 seconds.
The machine runtime must supply `usage` to report the run's CPU time in hundredths of a second including reaped children, and bytes written.
With `usage` the host takes one reading at a time and ignores any result arriving after the watch closes.
Without it the host starts a Node monitor in the sandbox that reports the keeper's starting counters and then the totals for the command and its descendants.
Those totals include work the keeper collects from reaped orphans and exclude the monitor itself.
The host counts elapsed monotonic time between readings when CPU use rose by less than 0.3 seconds and there were no writes or command output.
Activity resets `idleMs` to zero.
An unreadable reading or a gap of 35 seconds makes `idleMs` unknown and absent until a fresh interval can be measured.
The command never waits for a reading.
The same sweep ends the command and any in-sandbox monitor, and the host must confirm that both have ended before another command can run.
If the host cannot follow either to its end, it stops the container.
After five idle minutes the host ends the command with reason `idle` and tells the agent why even when the scan withholds the output.
The turn and workspace continue.

### Output checks

`./activities/host` exports `handleOutput(host, input)` and its host and input types.

- Supply one complete runtime stream for a transcript. Only assistant text contributes bytes. For a journal, artifact or log, supply the expected byte length and all writes for that payload. The exact scanner's input limit applies to the whole payload.
- From the secret store it is given, the host reads only values under `contained/<projectId>/`. A runner without a secret store gives an empty one. That is right only while no sandbox gets a project or factory secret, so a project that gives one to its sandbox must be refused. The project must fit one secret name segment. After these reads, `activeValues` supplies all private account addresses in `accountEmails` (matched without regard to ASCII case), any known provider values, replaced values, the run bearer and any proxy credential. Every batch must pass `scanExact`.
- Only the bound content sink receives clean transcript, journal or artifact bytes. Log text stays private. The result carries only kind and byte count or a fixed failure code.
- A match, missing values, failed scan, overflow or incomplete input withholds release. The session host checks the buffered bytes in memory for exposure and discards them. It requests containment with the reason alone, even if the exposure check fails. Sink errors are fixed codes.

`checkPush(host, input, report, signal)` checks a proposed push without contacting a remote. The connector owns transport. **An interruption is no finding.** Git, the scanner, the file system or `stage` can be stopped, or the machine can run out of space or handles. The check then runs again from the start, three times at most, and not after `signal`. Content whose scan never came to an end is withheld, whatever stopped the last try. After the last try the turn is refused as `untrusted_fetch`, `scan_failed` or `stage_failed`. A finding is never tried again. `report` gets `untrusted_fetch:<step>` with the step that failed. When the check ends with `scan_failed`, it also gets `scan_failed:<cause>` once: the `kind` that the scanner or the comparison with the values in use gave in the last try, or `threw` if one of them threw. Content above the scan limit is `input-too-large`, and an answer of the scanner that can't be read is `report-malformed`. The code holds nothing of the content or of an error.

For a writer's change, a scan refusal names its fixed cause and the file when it can be identified and its name passes the output checks.
The run retires the reservation and passes the reason to the item without a turn recovery.
Scanner interruptions use the local check retries before the run reports that the scanner could not finish.

After a conflict-free merge, `joinBase` compares the actual commit tree with Git's merge tree.
It also compares the changed files from the input head's base to that head and from the target to the joined commit.
The proof names the input head, target and joined commit only when the trees match and both lists have the same paths, modes and blob IDs.
So a target that touched one of these files gives no proof.
A clash still returns the conflicting files.

`joinBase(host, request)` joins a finished change with a target branch that moved, as one commit on top of the branch with the messages of the change's commits. Before a push those commits stay behind because publishing them could show what a later one took out again. After a verified push, the pushed commit is the first parent and the new target the second. `onto` names the last push for a correction that doesn't hold it: the correction is merged with the new target alone, the pushed commit becomes the first parent, and only the messages since that push go on. The check compares each join with its target, also the earlier ones that `joins` names. Git runs in a new bare repository with none of the settings, hooks, filters or merge drivers of either side. The joined commit passes the same check as a push, once. An interruption throws, so that the activity tries the whole join again. A refusal is final, and an `untrusted_fetch` names its step in the answer. Only the comparison with the login is left out: the caller has no login, and all commits of the change passed it when its turn ended. Git joins by whole lines, and a login is one line, so a join can't put one together. Two sides whose objects are together larger than 4 GiB are refused (`too_large`), because a join copies them. What earlier attempts left behind doesn't count. The answer names the files of a clash.

- Trusted composition supplies a frozen assignment clone, a new mirror path under private host storage, the repository, full base and head commit IDs, source and destination branch names, labels and a private diff reference. Git reads only the clone's object store. The host checks a fresh pack with strict fsck and refuses gitlinks, submodule declarations and incomplete history.
- Supply the pinned scanner, the compiled policy's protected paths, masked directory roots, contract test paths, exact paths amended for this item and head, and all prior PoC records for the repository.
  The host checks the combined diff and individual changes, including commit metadata and raw changed blobs.
  A protected file in the combined diff goes on, because the ship gate names it to whoever approves.
  A join also names a protected path touched only in the history going out with the push as a modified file with zero added or deleted lines.
  The staged diff still describes the net tree change.
  A direct push check still refuses an intermediate protected path missing from its combined diff.
  Unsafe links and links to protected paths are still refused.
  The host scans whole parts in portions of at most 8 MiB and refuses a single part above 8 MiB or a total above 64 MiB.
  Every portion must pass, the scan digest covers all parts, and private quarantine holds at most the portion that failed.
  A scan failure or finding withholds the push and requests containment.
  The rules for secrets judge what a change adds: a finding counts unless each of its lines already stood in the same file, before every commit that brought this content.
  In a patch, added lines count.
  If a file is encoded too deeply to scan, it is scanned again with its old lines shortened: of a word that is too deep by itself only the end stays, at most 200 characters and as much as can be scanned.
  So a name at the end of an old line still counts for a new value on the next one.
  If the file is still too deep, the push is refused.
  The values in use are compared with everything, old lines included.
- For a `poc/*` destination, use the fork point as base and retain the returned commit and stable patch IDs, including the combined patch ID. A null ID means an empty diff. Ordinary pushes refuse PoC sources, ancestry and matching patches. Partial squashes and rewrites can have different patch IDs.
- Only after all four checks pass does `stage` receive the validated `ChangeSummary` and corresponding diff bytes. The result binds the verdict digests to the checked head. Errors carry fixed codes.

`serveWorkspaceTools({ runtime, containerId, scope, token, scan, review })` returns `{ url, names, identicalFailures, endCalls, close }`.
By default it serves `read_file`, `write_file`, `edit_file`, `search` and `run`.
The description of `run` names the allowed hosts, describes public internet access for `hosts: "any"`, or says that there is no network.
Only with `hosts: "any"` does `run` use Node in the sandbox to ask the run's proxy for recent refusals after a command.
The request has two seconds and a failed lookup adds nothing to the answer.
Host names can come from the command, so up to 20 scanned lines appear in their own untrusted frame under the fixed heading `Proxy refusals`.
The command keeps its full 40,000-byte output budget.
With `review: { baseRevision, headRevision }` it lists and accepts only `read_file`, `search` and `run`.
Then `run` calls Git directly with the pinned revisions and accepts only `git diff BASE HEAD`, `git diff --stat BASE HEAD` and `git diff BASE HEAD -- PATH`.
A later review also accepts these three commands with `fullBaseRevision` as BASE, which show what the change itself adds to the target branch.
The review rules use that difference only to decide whether the change does more than the ticket asks.
`reviewRules` of `./activities` words those rules and is exported so that a test can hold them against these commands.
Generated file attributes come from `fullBaseRevision` whenever it is given.
Everything after `-- ` is one literal path.
A path with no changes is refused.
Git shows the diff as text even for files marked binary.
The full diff omits files marked with `linguist-generated` in the base commit and names them as generated and checked by CI.
Files matching `*.lock` and files named `pnpm-lock.yaml` or `package-lock.json` stay in the patch.
If the attributes cannot be read or the list would fill the answer, the full patch is used.
The stat includes all changed files, and a diff for a literal path can still show a generated file.
If the diff is cut, the reviewer is told to ask file by file.
When a file diff or `--stat` is cut, the reviewer repeats the command with the separate `start_byte` argument from the cut until the output ends.
The host scans the whole decoded command output before showing each page.
Reviewers may skip generated files named by the tool but still report any problems they see in them.
A cut diff is never an objection or a reason for `unsure`.
The agent's CLI on the host has no other way to act.

- **Address and token.** MCP over HTTP at `http://127.0.0.1:<port>/mcp`. Every request needs `Authorization: Bearer <token>` with this run's token. A request with an origin or another host name is refused. The worker process that created the container must serve it.
- **Paths** are relative to the workspace, by default `/workspace`.
  Only `read_file` and `search` also accept the skills folder, by default `/etc/factory/skills`.
  The host can supply both real absolute paths in `fileRoots` and never touches the files itself.
  The sandbox program opens each path before checking the open descriptor through `/proc/self/fd`.
  Without it the program may check resolved names only when the caller sets `osSandboxed` to confirm that the operating system enforces the same limits even if a path changes.
- **One call at a time.** When a command ends, reaches its time limit or is cancelled, every process in the container but its first is killed. If that fails or isn't confirmed, or the command can't be followed to its end, the container is stopped, and each later call says so. A closed connection, a cancel notice and `close()` cancel. If the container could not be stopped, `close()` returns `container_not_stopped`, and the caller must remove it by force.
- **Limits:** 40,000 bytes shown of each output, 1 MiB for a file, 64 MiB written by a command and 30 seconds for a file tool.
  The agent can ask for a time limit of up to an hour on a command.
  Otherwise a working command can continue until the turn ends.
  An answer says when it is cut.
- **Output** passes `scan` whole, with a margin around each cut, before it leaves the host. Anything but a clean scan withholds it. It is framed as untrusted under a random number. The caller's `scan` also starts containment. An answer with a protected value also ends the turn as failed with `protected_value_shown`, because the agent has the value in its container and could commit it in another form. The same holds for the agent's own text, its commits and the result. The journal says so even after a stop, and a journal read waits until a running turn has ended and its last record is written, but not until its sandbox is cleared away. One value is an exception: the login for the run's own proxy is in the container's environment, so it is only withheld. The search goes on after a match, so that login can't hide another value. A turn ends only when every tool request is done, also one whose client is gone, and a value found by then decides how it ends. The margin is 256 KiB, which covers every encoding the scan undoes, with one exception: a value in base64 lines with so much indentation that it is longer than the margin. Across a cut, a part of it can be shown.
- Not offered: more than one call at a time, processes that outlive their command, images and other binary files.

`canAbandonTurn(root, turn, lineage)` checks the host after the run workflow closes. It returns false while cleanup is pending or when an attempt sealed a completion or limit. An unreadable journal rejects the check.

`removeMirrors(root, journalIds)` deletes the Git mirrors of these turns at `<root>/<journalId>.git`. The host itself calls it for a turn that is lost. For an ended item, call it on the host after the item's workflow has closed, because a push can read a mirror until then. It can be repeated, and it refuses a name that could lead out of the folder. The root itself is trusted: it is a private folder of the owner, and a link in its place is followed.

`savedChanges(root, projectId, runs)` verifies the on-disk journals and returns the sealed mirror revisions for the specified project and runs.
The offline operator uses these revisions to restore finished work before runner cleanup.

`removeEndedMirrors(root, ended)` does this for every mirror in the folder whose item has ended, as `ended` says of its run. A mirror without a whole journal stays, and is returned, because nothing says whose it is.

`emptyRunFolders(runtime, sandbox)` empties a run's home, and its workspace if the agent could write there, as the sandbox user in a new container. Call it after the run's own container is removed and before its network and folders are.

## State

The host follows the session preparation machine and, for runtimes that require a check, the credential probe machine. The active bearer and runtime handles live in memory. The private root holds an attempt marker, a cleanup plan while resources exist, atomically replaced turn journals and verified mirrors. The host keeps one bounded buffer per call. The caller owns the verified mirror on success and keeps it stable through push. On denial the host attempts to remove the private mirror. Temporal history carries the run state, effect sequence, check-in counters and pending signals across turns.

### Item time

`./api` exports `workTiming(context, itemId)` for the owner, from one snapshot, and `divideTiming`, which divides an item's elapsed time among its stored intervals and turn samples without counting any millisecond twice.
