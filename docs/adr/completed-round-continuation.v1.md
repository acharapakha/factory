---
id: ADR-0040
feature: completed-round-continuation
version: 1
status: proposed
date: 2027-01-01
repos: [factory]
supersedes: null
superseded_by: null
related: [ADR-0006, ADR-0007, ADR-0018, ADR-0020, ADR-0022, ADR-0024]
knowledge_links: []
---

# Continue completed agent conversations across rounds

## Context

The session host saves conversation data for recovery under the run identity and removes it when the run finishes. Later writer and reviewer runs need a durable reference to the conversation that produced the committed result. Review feedback changes the next round's input even when the underlying task stays the same.

## Decision

Use the authenticated project, item, role and stable assignment as the conversation key. Resolve these fields from the trusted run binding. Use a distinct assignment for each reviewer and keep that assignment stable on re-review. Keep the provider reference private in durable project-scoped storage, with the original effective permissions, provider account, runtime and prompt assembly pins. Keep provider history in provider custody. The host checks the key, current authority and runtime pins before asking control to prove that the source turn committed.

| State     | Transition                                                                                                                                                                                                                                                 |
| --------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Active    | A bound run opens a fresh or retained conversation. Its in-flight state follows the existing reservation and recovery path.                                                                                                                                |
| Completed | The host saves the provider reference and input cursor with the checkpoint identity before it seals the final journal. A later round can use them once control proves that the checkpoint committed.                                                       |
| Lost      | The reference or its history is unavailable, the context is exhausted, or the provider refuses continuation. Account quota, an incompatible authority or runtime binding, or a confirmed change of task can also make a completed conversation ineligible. |
| Replaced  | The next run opens a fresh conversation with the current brief and available handoffs. Its successful commit becomes the next completed record for the assignment.                                                                                         |

Keep completed records separate from interrupted-turn checkpoints. The existing `nativeResumeAcrossRuns` gate still governs transfers of reserved turns. Require support for opening completed history under the current binding independently. Reserve the next turn before opening the retained reference to serialize use by successors. If an uncommitted attempt may have mutated the provider history, require existing recovery to resolve it or retire the reference before opening a fresh session. Retrying a commit must preserve its recorded outcome. Run cleanup releases active resources and retains completed history for later rounds, subject to project retention and revocation. An older item with no completed record starts a fresh conversation under the same rules.

Store digests of the delivered objective sections, entries in quoted lists and mailbox delivery IDs alongside the reference. Build the next prompt from the changes after that cursor, including new review findings, work or revision references, decisions and remarks. Use trusted task identity and scope to detect a changed task. Changes to the rendered brief alone carry no replacement authority. If scope compatibility cannot be established, start fresh with the full brief and handoffs. Acknowledgment and replay of mailbox deliveries remain governed by the turn commit.

Report successful continuation or replacement with a bounded reason in the ticket's live agent status and in the runner log. Keep provider references, permission details and conversation content out of status and logs.

## Alternatives considered

Keeping the run checkpoint after teardown would let interrupted-turn state and completed history share a lifecycle and would still leave successor runs looking under a different key. Comparing rendered objectives would treat normal review feedback as a change of task.

## Consequences

This seam adds durable lineage at the turn commit boundary and a compatibility check before provider restore. Provider history that cannot be reopened after teardown or a factory restart requires a fresh session with handoffs.

## How it's enforced and tested

Exercise a writer and two reviewers through multiple rounds with only new inputs on continuation. Restart the factory after review and reopen the same writer conversation. Verify cross-project, cross-role, cross-reviewer and changed-permission lookups fail closed. Cover provider refusal, quota, changed runtime and changed task, and verify that stale, abandoned or retried commits cannot advance the cursor or expose history in status. Verify that a crash after the turn commits and before cleanup leaves the completed record usable.
