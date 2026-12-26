---
kind: feature
name: intake
purpose: Read a scoped issue and prepare an item for admission.
owner: core
imports: []
entries: ["./activities", "./api"]
api:
  imports: [contracts, kernel, domain-work, ports/work-source]
activities:
  imports: [contracts, kernel, platform-db, ports/artifact-store]
  implements: [intake.prepareAdmission.v1]
tables:
  owns: [intakes]
external:
  - { name: "@temporalio/activity", verdict: direct, reason: Final activity failures }
  - { name: "@temporalio/testing", verdict: direct, dev: true, reason: An activity with a heartbeat in its tests }
---

# Intake

Prepare reproducible starts without trusting external ticket text.

## Boundary

The app supplies a project-scoped reader. The reader must refuse incomplete pages and cut fields. Intake retains at most 64 KiB of quoted JSON including labels and provenance. `platform-db` holds the storage of a start and its hand-over to the relay (`submitIntake`). The admission belongs here. The caller and the workflow do the rest.

## Interface

- `readTicket(reader, scope, identifier, options?)` asks for one issue and checks its incoming blocking relations by reading each blocker by ID. Scope selects the connector and allowed teams. Manual mode accepts triage, backlog, unstarted and started issues; `mode: "auto"` accepts `unstarted` only and refuses issues that already have a local try. Any `unknown` relation, unreadable or out-of-scope blocker, uncompleted blocker, or blocker with open, unconfirmed or unreconciled failed local work refuses the read. Only the quoted objective carries external text.
- `readQueue(reader)` asks for the open tickets and orders them through `domain-work` by priority (none last), age and key, each with whether every ticket it waits for is closed (`cancelled` and `unknown` are not). It starts nothing. An answer that does not fit the wire schema is refused as a whole. A title over 500 characters is cut.
- `evaluateTicketQueue(list, options?)` applies `domain-work`'s candidate ordering, cycle detection and local try rules to a `TicketList`.
- `selectReadyTicket(query)` checks the project's work type and setup, evaluates a complete current `TicketList` with local try facts, re-reads the chosen `unstarted` issue by key and its blockers by ID, and returns the verified ticket with its try-1 start without storing or starting anything.
- `buildWorkItemStart(project, workType, ticket, tryNumber = 1)` uses the project's chosen profile and type. Each single execution stage gets one assignment. A review stage has 30 minutes, because at its provider's limit a run waits for days. A ship stage gets no agent: the item workflow plans the ship step from the work. A work type with required outputs, checkpoints, completion predicates, parallel agents or a gate other than `ship_gate` is refused with `unsupported_work_type` and the reason. Item identity stays stable across ticket edits within a try. Increment the try number to restart an ended item.

- `./activities` exports `intakeActivities({ context, producer, files, updateSource })` for one project's control worker. `intake.prepareAdmission.v1` brings the repository's copy up to date with `updateSource`, stores the ticket's text for the first turn with its untrusted labels, and admits the intake with the fetched revision as its base. An error of `updateSource` ends the start with `source_update_failed`; an old copy is never used. A file store that can never keep the text ends it with `ticket_not_stored`. A thrown failure is tried again. The first outcome stays. Updates run one after another, so a try that Temporal gave up never works on the copy together with the next one, and a heartbeat every ten seconds shows that a long one is alive.

## State

The `intakes` table: one row for each start of a ticket, with its text, its try and its outcome.
