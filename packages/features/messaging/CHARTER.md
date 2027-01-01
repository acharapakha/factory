---
kind: feature
name: messaging
purpose: Own staged publications, mailbox deliveries and their resolution history.
owner: core
entries: ["./activities", "./activities/host"]
activities:
  imports: [contracts, domain-channel, domain-policy, platform-db, ports/artifact-store]
  implements:
    - messaging.bindBatch.v1
    - messaging.present.v1
    - messaging.publishOwner.v1
    - messaging.redirect.v1
    - messaging.resolveWait.v1
    - messaging.scanMailbox.v1
external:
  - { name: "@temporalio/activity", verdict: direct, reason: Final activity failures }
tables:
  owns:
    [
      owner_remarks,
      reached_remarks,
      messages,
      staged_messages,
      delegation_plans,
      deliveries,
      resolutions,
      asks,
      spawn_intents,
    ]
---

# Messaging

Messaging owns mailbox custody across attempts and logical turns, and what a turn is given to read.

## Boundary

The session checkpoint alone may also update staged requests and deliveries and publish messages.
The `asks` table links each question to one staged request. Only a posted message makes the question visible to its respondent. An answer links to a citation in `owner_remarks` and uses its turn binding. The spawn table remains reserved and spawns are still refused.
Intake stores the ticket text. A return from shipping names either a citation of the sender’s words or a finding for the writing assignment. Messaging only reads them.

## Interface

`./activities` exports `messagingActivities({ context, files })` for one project's control worker.

The closing writer reads each helper report as quoted, untrusted text. The objective includes the artifact and its labels only after matching the report to the completed helper's checkpoint. It adds no untrusted source for the report itself.

- `messaging.bindBatch.v1` gives a turn its objective and the pending inline messages addressed to this writer run, in sequence order.
  The objective includes the item's newest ticket text and quotes all owner return notes in order.
  It quotes program reports separately as untrusted evidence and keeps their labels.
  It names the handoffs of earlier runs in `handoffs` and adds their labels.
  Their text stays in the database, so a removed one leaves no copy, and the host quotes it when the turn starts.
  In an initial review, handoffs from the makers are `brief`.
  Code review objectives quote earlier completed review answers with verified, nonsensitive labels, excluding other reviewers of the current traversal.
  The objective prefers recent material when space is limited and names the earlier answers or handoffs it cannot include.
  An investigation or plan review also quotes the committed brief’s summary, questions and the direction selected by the owner, or the plan’s committed decided direction and reason, with the artifact’s labels.
  The planner correcting an objection receives the preceding report and the reasons of the independent reviewer that judged it, with their labels.
  The planner correcting an invalid ticket list receives the preceding report and a request for a valid list.
  The bug reproducer gets the triage finding.
  The writer gets the sealed test with an explicit warning that untrusted code can fabricate the failure report.
  Within a round, only a finding recorded with a return of that round can explain a pass.
  Only the writer gets the recorded finding on the pass right after its return, matched by artifact ID, digest, assignment and return number.
  After the ticket the writer also gets the latest completed review’s safe objections once, with the reviewers’ labels, even after a failed check or a new round.
  From the third review return on, a writer without a delegation also gets the findings of the last three review returns that aren't quoted yet, to compare them.
  Sensitive ones are left out.
  Only an automatic return proves a push.
  Outside a round, a later ordinary finding gets the usual wording.
  A review counts all returns and its own findings, but quotes no finding.
  A review and the item's writer, also one that takes over, get the owner's remarks, answered questions with the chosen options and send-backs across the ticket in time order, without binding them.
  For the writer this list repeats what its turn also quotes as new.
  The list skips decisions whose labels prevent disclosure.
  The content goes to the project's file store first and is then registered with the labels of everything it was made from.
  The digest, ordered membership and owner citations are bound together.
  A repeat keeps the first content.
  Tickets and findings count as untrusted, whoever stored them.
  The owner's words keep their own labels.
  The call refuses missing or empty ticket text or findings, missing owner notes and repeated passes within a round without a stored reason for that round.
- `messaging.present.v1` checks the recipient, refuses sensitive content unless every sensitive source is a recorded finding from a check or review return, and raises the run's labels in the transaction that records presentation. The host checks that record and gets the same digest and ordered IDs.
- `messaging.scanMailbox.v1` returns interrupted deliveries to pending with `possibly_seen` and lists pending IDs for this run. Only a checkpoint acknowledges the deliveries it consumed.
- `messaging.resolveWait.v1` reads or ends the wait of an owner question. An open question comes back with its end time. An observation can name an earlier end, which the owner then sees, never a later one. Once that has passed, the call records the timeout with the option the writer recommended. Repeats return the recorded end. `messaging.redirect.v1` and `messaging.publishOwner.v1` refuse with `invalid_request`.

A direct owner remark is quoted in the next objective of the item's writer.
An answer pairs the posted question with the label of the selected option.
After a timeout the next objective quotes the question and the writer's own recommendation as untrusted data, never as the owner's words, until a turn commits.
Conversation citations, facts citing them and turn content stay out of general evidence reads.
Registering the objective binds the remark to that turn.
For direct remarks, the runner can record receipt after model activity in the bound turn.
Receipt can be shown before a checkpoint, which still determines whether the remark needs another presentation.
A checkpoint makes an answer received, an abandoned turn leaves it pending for another try and a cancelled item ends delivery.
A pending direct remark belongs to the item, not to the run it was given to.
However that run ended, the item's next writer receives the remark, also on another assignment or traversal.
A turn that quotes the remark keeps it until that turn is abandoned, because it could still commit.
Reviewers, research runs and delegated helpers never do.
An answer is delivered only to the writer that asked or, after a provider switch, to its replacement on the same assignment and traversal.
Its row keeps the run that asked.
The conversation names the run whose turn received a direct remark.

A final refusal is not retried.
A refusal for unsafe content carries the detail `unsafe` and never the text.
A database or file store outage is retried.

`./activities/host` exports `contentReaders(files)` for the host next to the sandbox. `readLaunch(receipt)` and `readTurn(execution)` read the project's file store by digest and return only content that matches the receipt or execution. They need no database. Turn content does not name its run or turn, so the reader trusts the digest that the workflow puts in the execution. A wrong digest of the same project would open the content of another turn. Session stores the launch content and the assembly as canonical JSON under the digests of the receipt. The assembly names the profile. The reader checks the authority ceiling and sandbox image and returns the versions and digests of the program and adapter from that assembly.

## State

An immutable batch records the objective and ordered membership even for an objective without messages.
