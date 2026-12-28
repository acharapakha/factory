---
id: ADR-0029
feature: authorization-and-approvals
version: 3
status: proposed
date: 2026-12-28
repos: [factory]
supersedes: authorization-and-approvals.v2.md
superseded_by: null
related: [ADR-0036, ADR-0037]
knowledge_links: []
---

# ADR-0029 v3 — A program may acknowledge the checks on one gate

## Decision

An irreversible change can already have a clear direction. Waiting for the owner on every such change can hold up other deliveries. Keep [v2](authorization-and-approvals.v2.md) with one additional way to approve.

A program using its own login in the enabled project can send `checked` on `SubmitApprovalDecision`. It must name every distinct [check rule](ship-gate.v3.md) exactly once, in any order. For example, after reviewing both reasons on the displayed digest, it can run `factory approve <approval> --yes <digest> --checked stored_data,mode_guard`. It cannot approve any owner reason. Without the list a program still needs an empty mark. The CLI's `--unless-critical` still refuses every hit and any uncertainty.

The desk verifies the current evidence and history before admission and again under lock. The machine checks the gate, digest and rule names. The ledger records the program and its list. Send-back rights stay as in the ordinary case. A review by an agent inside the factory grants no authority.

## Consequences and verification

Accepting a blanket acknowledgement would also accept findings the program never saw. Explicit names make omissions detectable, although they cannot prove the quality of review. A mistaken approval can now ship changes to the approval rules themselves.

The switch remains a **seam**, off by default. Identity, exact coverage and digest binding are **foundational**. Policy and CLI tests cover exact matches and legacy refusals. PostgreSQL tests cover the recorded actor, list, owner decisions and concurrent changes.
