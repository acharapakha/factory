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

A factory join needs a fresh assessment and approval. Only the newest join of this item on this ship pass can use the earlier review. Its record must name the reviewed commit as its source and the assessed commit as its result. The diff digest must match. The host must also have proved that the target and writer changed separate paths since the writer's original base, counting both names of a move. A clean merge alone proves too little. The desk checks again under lock and at dispatch. The ledger names both commits. An earlier owner or program approval never carries over.

The desk verifies that one provider ran the review and that no writer used it, including helpers and earlier passes. Scheduling alone cannot establish that. The desk checks the same [owner decisions](ship-gate.v3.md) as for programs under the approval lock. It records the service via `agent-review`, the run and any critical rules. The reviewer need not name those rules. The worker verifies the grant and evidence again at dispatch, including current project paths.

## Consequences and verification

Waiting for a separate answer after a passed review would duplicate the decision when nothing needs the owner. A mistaken review can now approve changes to the approval rules themselves. Missing or uncertain evidence leaves the request pending. The project switch is a **seam**. Identity and exact evidence binding remain **foundational**. Desk and worker tests cover independence, owner decisions and withdrawal of the grant. PostgreSQL tests cover the fact, signal, repeat and concurrent owner input.
