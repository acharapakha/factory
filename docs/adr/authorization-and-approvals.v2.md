---
id: ADR-0029
feature: authorization-and-approvals
version: 2
status: proposed
date: 2026-12-23
repos: [factory]
supersedes: authorization-and-approvals.v1.md
superseded_by: null
related: [ADR-0010, ADR-0012, ADR-0013, ADR-0023, ADR-0026, ADR-0030, ADR-0031, ADR-0036, ADR-0037]
knowledge_links: []
---

# ADR-0029: A named program may approve a gate that no rule calls critical

Source: owner decision, 2026-12.

## Context

Version 1 lets only the owner approve. Every merge then waits for one person, also a merge that a revert would undo. The owner wants agents to approve such changes while the owner is away, and to be asked only about what can't be taken back. ADR-0036 marks these critical changes by fixed rules.

A program that uses the owner's own login could do this today. Then the record would say that the owner approved, and the service could not refuse the program anything.

## Decision

Version 1 stays as it is, except for the approver and the approval machine.

- **A second approver, off by default.** While the owner has switched it on in the file of a project, a program may, in that project alone and only if the owner owns it, approve a `gate`, on three conditions. It has a login of its own, issued on behalf of the owner. The stored mark that the approval's evidence names says that no rule calls the change critical. The program names the digest it saw. A missing, unreadable or foreign mark counts as critical.
- **It covers every work type and every protected path.** A protected file alone is no reason to ask the owner, because a revert undoes it. The gate still names it on the card.
- **One new row in the approval machine.** A program's answer is its own event, so no path leads from it into the owner's:

| From      | Event [guard]                                          | To         |
| --------- | ------------------------------------------------------ | ---------- |
| `pending` | `approve_without_owner` [`gate_with_nothing_critical`] | `approved` |

- **No step-up.** A program has no authenticator. The switch can't be on while the owner's own approvals need a code, or a line in a file would replace the code. The owner still answers a challenge (ADR-0037).
- **The record names the program.** `approvals.approver` holds the program's own actor. The ledger entry says that the owner did not approve, and the card's title says it too.
- **The smallest right.** Such a login reads the inbox, a card, its mark and the exact change. It approves, and takes back what it approved itself. It can't reject, answer a challenge, add words of its own, or start, stop or read work.
- **Switched off, it counts no more.** The final check before each step refuses an approval that a program gave while the switch is off.
- **Taking back.** `approved` goes to `voided` by `revoked` as long as no step has an invocation row, in any state. A released one shows only that a look found nothing, and the call can still land. The owner takes back any approval, a program only its own. No step-up is needed, because this only stops work.

## Alternatives considered

- **Let programs use the owner's login.** Rejected: the record would name the wrong approver, and only the program's own promise would hold it back.
- **An automatic `passed` state in the gate.** Rejected: nobody would then have looked at the change. A named program answers for it.
- **A grant per program and project.** Rejected for now: the login names the owner, and revoking it ends it at once. One owner needs no second list.
- **Reuse `approve` with a flag.** Rejected: a wrong flag would then pass for the owner.

## Consequences

- A model that read the content can approve a change that isn't critical. Version 1 excluded that. The fixed rules, the repository's checks and the revert stand against a wrong approval, and no judgment of the model does.
- The rules that work out the mark become a security boundary. A change to them is critical itself.
- Revoking a login ends its next request, not the approvals that it gave while it was valid. The worker reads no logins. The owner takes such an approval back or cancels the work.
- After an approval was taken back, only the owner can give the next one for that change.

## Seam or foundational

**Seam:** the switch, and which program holds a login. **Foundational:** the separate event, the recorded actor and the refusal of anything not known to be harmless.

## How it's enforced and tested

- The machine file passes `validate` and `simulate`, and a scenario fires the new row.
- On a real PostgreSQL: a program approves only with a stored harmless mark and is refused everything else. The record names it. With the switch off its login opens nothing. A withdrawal that meets a reservation comes too late.
