---
id: ADR-0036
feature: ship-gate
version: 3
status: superseded
date: 2026-12-28
repos: [factory]
supersedes: ship-gate.v2.md
superseded_by: ship-gate.v4.md
related: [ADR-0029]
knowledge_links: []
---

# ADR-0036 v3 — Ask the owner about open decisions

## Decision

Keep the evidence and digest rules of [v2](ship-gate.v2.md). Removing critical findings would hide risks from approvers. Instead the policy derives a kind from each rule name, including on existing marks. The card starts with what the owner must decide.

- `owner` covers an earlier refusal or withdrawal, unconfirmed instructions sent back by the owner, an agent's open question and publication of private text, also when only the reviewer found it. Unreadable refusal history, unrecognized rules and new rules of the gate stay with the owner.
- `check` covers file rules including the approval guards, commands, reviews, comparisons after failed checks, answered questions, remarks and other findings. A program can approve only after [explicit review](authorization-and-approvals.v3.md).

## Consequences and verification

A protected file still triggers the same checks. A failed gate still blocks shipping. A posted question adds its ID to the mark until answered or cancelled. The gate never infers confirmation from delivery of the owner's words.

The rule list is a **seam**. Binding the reasons to the approval is **foundational**. Tests cover classification, question state, guard coverage and the mark digest.
