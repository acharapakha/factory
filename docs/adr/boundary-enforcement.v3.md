---
id: ADR-0002
feature: boundary-enforcement
version: 3
status: proposed
date: 2026-12-22
repos: [factory]
supersedes: boundary-enforcement.v2.md
superseded_by: null
related: [ADR-0001, ADR-0010]
knowledge_links: []
---

# ADR-0002 — Check Temporal obligations as features arrive

## Context

The catalogue precedes the features. Requiring every implementation with the first feature blocks independent pull requests. Skipping absent features lets a deleted declaration go unnoticed.

## Decision

Keep [v2](boundary-enforcement.v2.md) with one change to C6. Run it from the start and allow a missing charter declaration only for an exact unit, side and contract ID in the protected `packages/tooling/boundaries/pending.yaml`. The pull request that fulfils an obligation removes its entry.

## Consequences and enforcement

This is a foundational change to the gate. C6 reports outstanding work and rejects stale entries, unlisted gaps and invalid declarations. C10 puts changes to the list under owner review. C11 exercises an empty feature and proves that a pending entry cannot conceal a conflicting implementation, an unauthorized call, a receiver mismatch or an open input.
