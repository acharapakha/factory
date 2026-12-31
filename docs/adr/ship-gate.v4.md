---
id: ADR-0036
feature: ship-gate
version: 4
status: proposed
date: 2026-12-31
repos: [factory]
supersedes: ship-gate.v3.md
superseded_by: null
related: [ADR-0029]
knowledge_links: []
---

# ADR-0036 v4: A review can settle the words with which the owner sent a change back

## Decision

Keep the kinds and digest rules of [v3](ship-gate.v3.md), except for a change that its owner sent back.
The owner's words go to the agent and to the next review.
A review that was given all of them and approves the change settles them.
Without such a review the gate keeps the `owner` reason `sent_back`.
The recorded inputs of the review's objective prove what it was given, so the gate infers nothing from delivery to the agent.

The owner can ask to see the next version when they send a change back.
Then the `owner` reason `look_again` holds until they approve a version or send one back without that wish.
Nothing of such a version is pushed before their answer, and an objection reaches them instead of the agent.
Neither reason makes a change critical.
A missing review or an objection beside it only says why the owner is asked, unless the reviewer calls the change hard to undo.

## Consequences and verification

A review can wrongly find the words followed, as it can miss any other fault.
Projects without a review stage still ask the owner after every return.
Marks stored before this version keep their reason and wait for the owner.
Tests cover each answer of the review, a review without the words, the wish to look and the card's words.
