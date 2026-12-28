---
id: ADR-0029
feature: authorization-and-approvals
version: 4
status: proposed
date: 2026-12-28
repos: [factory]
supersedes: authorization-and-approvals.v3.md
superseded_by: null
related: [ADR-0036, ADR-0037]
knowledge_links: []
---

# ADR-0029 v4 — An independent review may approve the version it read

## Decision

Keep the program and owner rules of [v3](authorization-and-approvals.v3.md). A second agent's completed approval of the exact commit and diff on this pass can also answer the gate. The project enables it by default only with `approvalCode: false`. Setting `reviewApproval: false` disables it on the next start.

A factory join needs a fresh assessment and approval. The newest join of the finished change names the writer's visit and commit. Returning to the writer ends the reach of those joins even if the commit repeats. Returning to review keeps them. For a review to carry over, the diff digest must match and the host must name the exact reviewed commit in its proof of separate paths since that review's base. Both names of a move count. Missing proof and older boolean proofs do not count. The desk checks again under lock and at dispatch. The ledger names both commits. An earlier owner or program approval never carries over.

When a join alone displaces a completed yes and every critical rule is a check, shipping can return to review three times per item. Each pass reads the checked joined commit against the target that was joined, spends from the same budget and records a fresh answer. A later move is judged against that review. An objection, an absent answer, a spending refusal, an owner decision or a spent return allowance leaves the ordinary approval request in place. Earlier work definitions have no such return.

The desk verifies that one provider ran the review and that no writer used it, including helpers and earlier passes. Scheduling alone cannot establish that. The desk checks the same [owner decisions](ship-gate.v3.md) as for programs under the approval lock. It records the service via `agent-review`, the run and any critical rules. The reviewer need not name those rules. The worker verifies the grant and evidence again at dispatch, including current project paths.

## Consequences and verification

Waiting for a separate answer after a passed review would duplicate the decision when nothing needs the owner. A mistaken review can now approve changes to the approval rules themselves. Missing or uncertain evidence leaves the request pending. The project switch is a **seam**. Identity and exact evidence binding remain **foundational**. Desk and worker tests cover independence, owner decisions and withdrawal of the grant. PostgreSQL tests cover the fact, signal, repeat and concurrent owner input.
