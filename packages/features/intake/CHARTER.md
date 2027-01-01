---
kind: feature
name: intake
purpose: Read a scoped issue and prepare an item for admission.
owner: core
imports: []
entries: ["./activities", "./api"]
api:
  imports: [contracts, kernel, domain-work, platform-db, ports/work-source]
activities:
  imports: [contracts, kernel, domain-policy, platform-db, ports/artifact-store]
  implements: [intake.dismissAdmission.v1, intake.prepareAdmission.v1, intake.refreshTicket.v1, intake.startRepair.v1]
tables:
  owns: [intakes, tracker_updates, admission_policy]
external:
  - { name: "@temporalio/activity", verdict: direct, reason: Final activity failures }
  - { name: "@temporalio/testing", verdict: direct, dev: true, reason: An activity with a heartbeat in its tests }
---

# Intake

Prepare reproducible starts without trusting external ticket text.

## Boundary

The app supplies a project-scoped reader. The reader must refuse incomplete pages and cut fields. Intake retains at most 64 KiB of quoted JSON including labels and provenance. `platform-db` holds the storage of a start and its hand-over to the relay (`submitIntake`). The admission belongs here. The caller and the workflow do the rest.

## Interface

- `readTicket(reader, scope, identifier, selected?)` asks for the owner's ticket in an allowed team and accepts triage, backlog, unstarted and started issues.
  The preview carries the raw text under the same untrusted labels as the quoted objective.
  The returned ticket supplies tracker label names when available and formats its objective for the chosen kind of work.
  Its revision covers the connector, ticket ID and key, raw title, description and comment IDs and bodies in the order the agent receives them.
  It is independent of tracker revisions and planning fields.
- `readQueue(reader)` orders the open tickets through `domain-work` by priority (none last), age and key. It keeps source IDs separate from the display list. `withQueueWork` matches current work by source ID where available and by key otherwise, including dependencies the tracker reported closed.
- `chooseLabeledWorkType(labels, projectKind, workTypes, refused?)` checks the label choice and whether the chosen kind can run.
  A label for a refused own work type carries its startup diagnostic.
  The automatic selector and queue use the same check.
- `selectTicketWorkType(ticket, projectKind, workTypes, requested?, refused?)` serves both manual and automatic starts.
  An explicit request takes precedence over a matching label.
  Without either, a title starting with `Plan:` chooses research and other titles use the project's kind.
- `selectReadyTicket(query)` requires a kind that `kindOfWork` of `domain-work` calls a change and a fresh complete queue from the project's connector.
  Missing ticket revisions, missing or invalid source IDs, conflicting identities and tracker failures end the choice.
  The queue and selector use the same verification for a candidate whose dependencies appear closed.
  The candidate must belong to an allowed team.
  A reader with a separate blocker lookup may confirm completion in another team of the same tracker.
  Other readers check the candidate and blockers together in a scoped read.
  A changed candidate revision, changed dependencies, unknown relations, inaccessible tickets and unconfirmed completion make selection try the next candidate.
  The queue retains an unconfirmed dependency's reason for display and keeps candidate verification failures separate from dependency states.
  Its local overlay uses admission's stored refusals for tracker-closed dependencies.
  If none is left after that, the reason is `candidate_unconfirmed`.
  With no ready ticket left to verify, the reason is `no_eligible_candidate`.
  A ready answer carries the ticket identity, revision, blocker IDs, kind of work and try-one plan.
  An exact label match chooses a runnable read-only kind or a change that keeps every stage of the project's kind.
  Conflicting or disallowed labels report a refusal for that ticket and selection continues.
  The try-one plan is that of the project's kind and automatic admission builds the chosen kind's plan.
  Pass the selected ticket as the fourth argument to `readTicket` for an automatic start.
  The full read must still match the selected identity, revision, unstarted state and incoming blockers.
- `chooseWorkType(projectWorkType, workTypes, requested?)` applies the rule set by the owner in the project file.
  A ticket can select a change, a report or the built-in `research` kind.
  It defaults to `projectWorkType`, which must be a change.
  A change without a review is refused with `review_weakened` if the project's kind has one.
  Other types are refused with `unsupported_work_type`.
- `buildWorkItemStart(project, workType, ticket, tryNumber = 1)` uses the primary profile for every agent unless the caller supplies role choices.
  The code researcher uses the models chosen for its role and falls back to the primary profile when no models are chosen.
  Automatic admission tries the accounts of the initial stage's role in chain order and checks that the account can run at least one of its profiles.
  A single profile for a role gives its task that exact provider and profile.
  With several, the task names the role so each new run can choose from the pinned chain.
  A missing profile or an empty choice for another role is refused.
  Each single execution stage gets one assignment.
  A review stage has at most 30 minutes, because at its provider's limit a run waits for days.
  An own work type's duration budget limits each stage with an assignment and can shorten the review.
  A ship stage gets no agent because the item workflow plans the ship step from the work.
  Apart from research and read-only kinds without required outputs, human checkpoints or completion predicates, a work type that `kindOfWork` refuses is refused with `unsupported_work_type` and its reason.
  Item identity stays stable across ticket edits within a try.
  The owner can explicitly start another item after the preceding one has ended.

- `./activities` exports `intakeActivities({ context, producer, files, updateSource, currentTicket })` for one project's control worker.
  `intake.prepareAdmission.v1` brings the repository's copy up to date with `updateSource`, stores the ticket's text for the first turn with its untrusted labels, and admits the intake with the fetched revision as its base.
  A retro marked `nothingReadable` is dismissed with `retro_nothing_readable` before any fetch, so no agent gets its text.
  An authentication or permission failure holds the intake for the owner.
  `intake.dismissAdmission.v1` ends that wait if the desk refuses or access fails again.
  A failed fetch leaves the observed intake in place for the next round.
  The worker never uses a stale copy.
  A file store refusal holds the intake with `ticket_not_stored` until a retry saves the text or the owner cancels.
  A thrown failure is tried again.
  The first admission or dismissal stays.
  Updates run one after another, so a try that Temporal gave up never works on the copy together with the next one, and a heartbeat every ten seconds shows that a long one is alive.

- `intake.refreshTicket.v1` asks `currentTicket` for the ticket as its tracker has it now and stores the text beside the earlier ones with its untrusted labels.
  Each later turn is built from the text that was read last.
  Without an answer the call fails and stores nothing.
  Work without a ticket in a tracker answers `no_ticket` and keeps its text.
- `intake.startRepair.v1` calls `startRepair`, which reads the accepted merge and asks the worker for a fresh scanned finding. A repeated failure starts an independent item with the original plans and fresh task IDs. A synthetic source names the original item and has no tracker state. The quoted ticket keeps its top-level fields, with the finding under `repair`. If the worker withholds the log, the objective asks the agent to run the check. Admission keeps all original labels and adds the untrusted source of the check.
- `settleDisabledUpdates(context, enabled)` handles switch-off before delivery. A pending update with zero claims and no target becomes superseded. Other pending updates, sending and verifying go to the owner with `status_updates_off`. Confirmed, superseded and owner decisions stay as they are. Only new owner decisions are returned.
- `trackerUpdates(context, include?)` repairs the queue for the selected connectors and teams from admissions, item outcomes and accepted revisions.
  An acceptance on the current route keeps the ticket in a started state until delivery.
  Delivery completes the ticket when it has such an acceptance, or when its start has no stage that ships, as for a plan or a report.
  A takeover keeps the ticket started, including after a confirmed return to Todo.
  Otherwise stopping pauses new writes.
  A failed or cancelled item stays as it is after a merge.
  Without a merge it waits for compensation before returning it to an unstarted state.
  An end replaces an unsent start.
  A send with an unknown outcome must be checked first.
  Owner decisions and skipped steps stay out of the queue until the desired status changes.
- `observeTrackerUpdate(context, update, read)` takes a fresh issue state and team workflow, or null after an uncertain send.
  It returns a new claim only for an authorized team with an unchanged previous state and a target of the desired kind.
  Prefer To Do, In Progress or Done for its kind when uniquely named, or use the only valid state of that kind.
  Ambiguity needs the owner.
  An unclaimed step with no valid state rests with `no_such_state` and leaves the last confirmed state as the baseline.
  Read back a sending or verifying row before proceeding.
  A fresh read at the expected state permits another claim up to three claims in all.
  After that, `write_not_applied` needs the owner only if the change is still wanted.
  An unchanged ticket settles a paused or obsolete send without an owner warning even after three claims.
  An archive, a move to another team or a change to the claimed mapping also needs the owner.
  A read without the workflow checks a stored target and cannot authorize a send.
  A stopped or obsolete change and an exhausted retry allowance need only that check.
  Pass `not_found` or `team_not_found` for every explicit miss on that issue or team.
  This lets a project with a deleted ticket be archived.
  A miss settles the update even during stopping or a change of desired status.
  A new resting update returns the desired status and reason after commit.
  Neither function contacts a tracker.

## State

The `intakes` table holds each start of a ticket, with its text, its try and its outcome.

The `tracker_updates` table keeps each item’s desired statuses, expected and claimed state IDs, delivery states and reasons.

The project's `admission_policy` holds the start mode, open ticket limit, revision and drain flag.
