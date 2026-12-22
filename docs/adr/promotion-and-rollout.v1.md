---
id: ADR-0016
feature: promotion-and-rollout
version: 1
status: accepted
date: 2026-12-22
repos: [factory]
supersedes: null
superseded_by: null
related: [ADR-0006, ADR-0011, ADR-0017, ADR-0018, ADR-0007]
knowledge_links: []
---

# ADR-0016: Each release is an immutable manifest promoted by one workflow, under one rollout rule

Source: architecture review, 2026-12.

## Context

The factory updates its own parts while work runs: services, workflow builds, contracts, migrations, packs, skills, tools, images, provider CLIs and adapters. A change that reaches live work without evidence can break items that wait for days. At first the factory runs on one host, where most services cannot run two builds side by side.

## Decision

- **One release, one manifest, one workflow.** A release names an immutable manifest; one `PromotionWorkflow` owns it and its disposition. New contents mean a new proposal.
- **Promotion machine:** `proposed → verifying → canary | awaiting_approval → stable → draining → retired`.
  - Failure paths: `rejected`, `halted` (containment, from every live state), `needs_owner` (no safe restore), `rolled_back`, and `revoked` (ADR-0017) from every live state, `halted` and `needs_owner` included.
  - `draining → stable` (`restored`): when a successor rolls back or is revoked, its predecessor is the live selection again.
  - Entering `verifying` freezes the manifest, predecessor, target scope, source revision, evaluation suite and check plan, and records their digests.
  - A transient check failure, an unavailable gate, too little exposure or no free build slot is a typed wait, never a pass.
  - `awaiting_approval` is a durable gate decision (the owner, in the first milestone) that loses force when its bound inputs change.
- **Required check matrix.** Every change needs reproducible artifact identity, provenance, dependency and advisory checks, the isolated golden suite, a manifest diff and a tested recovery plan. Each kind adds its own: history replay for workflow builds, consumer inventory for contracts (ADR-0011), a backup restore for database changes, a privilege diff for policy and evaluators (the authoring session cannot activate its own change), a fresh credential probe for images and CLIs.
- **Pack validation across projects.** The candidate is resolved against every following project's settings, overrides included. A settings edit during validation restarts that project's validation. An invalid override blocks activation for that project; an unknown override is never discarded or replaced by a pack default.
- **One rollout rule**, per component kind: a singleton or unselectable change → `all_at_once`; a selectable family with auto-ship on, an eligible ring and capacity for representative exposure → `canary`; otherwise `all_at_once` with `canary_skipped` recorded and owner review. The first milestone therefore uses reviewed `all_at_once`; the canary path ships in v1, exercised by an isolated golden task.
- **Exposure, not time.** A canary passes only on an `ExposureReport` showing every changed capability exercised. Time never counts; a binding or fallback never selected adds zero exposure; an insufficient trial stays pending.
- **At most two live builds** of a selectable family, draining builds included. A third waits. Reservation is transactional across concurrent proposals.
- **Deployment is an effect; selection is not.** `broker` dispatches every external deployment mutation through the `deployment` port, each after a final authorization check. The database selection commit belongs only to `promotion`: after verified deployment receipts, one transaction compares-and-swaps the pointer against its expected revision and predecessor and appends the release fact and its outbox entry.
- **Names.** Release commands, activities and signals use the `releases.*` family (`releases.propose.v1`, `releases.requestRollback.v1`, `releases.revoke.v1`, `releases.exposureChanged.v1`, …). Session assembly is `session.recordAssembly.v1`.

## Alternatives considered

- **`canary` as the nominal default wherever a ring exists.** Merged into the one rule above: it gives the same v1 behaviour as `all_at_once` until exposure data exists, and switches on the same evidence test.
- **Promotion after a soak time.** Rejected: elapsed time cannot show that an unexercised capability works.
- **A separate deploy executor inside `promotion`.** Rejected: `broker` is the only effect executor, so deploy steps get the same receipts, probes and final checks as every other effect.
- **A canary flag set per project alone.** Rejected: the project opt-in (`project.release.allow_canary`, default `false`) is intersected with a user-level ceiling that a project cannot widen.

## Consequences

- Single-host services always go `all_at_once`, with expand/contract and one-command rollback.
- Releases can wait long for exposure or a build slot. This is intended.
- An owner exception waives only an explicitly waivable quality check, never a security floor, replay safety, isolation, credential eligibility or a required regression test.

## Seam or foundational

- **Foundational:** the promotion machine, immutable identities, the two-build bound, deployment through `broker` and the selection commit in `promotion`.
- **Seam:** the check matrix, the rollout rule (`promotion.strategy.<kind>`; singleton kinds stay `all_at_once`) and pack validation. The `evaluation`, `artifact-distribution` and `deployment` ports have swappable default connectors.

## How it's enforced and tested

- Workflow compatibility suite: replay of old histories, mixed builds, continue-as-new, a third build waiting, zero exposure blocking automatic promotion.
- Scenarios: a release across two projects with both gates and the skipped-ring path; a real canary with a reversible merge; a pack cap change that keeps a project override.
- An approval reused for another deploy step, audience or digest is denied or sent to reassessment.
- Interrupting the pointer transaction leaves no half-committed selection: pointer, release fact and outbox entry commit together or not at all.
- UNVERIFIED: whether there is enough canary exposure volume. Settled by measuring eligible work over the proposed window. Until then, reviewed rollout stays in force.
