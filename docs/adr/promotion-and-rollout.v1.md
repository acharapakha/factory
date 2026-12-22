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

Source: the factory architecture review — final design for area A7 (§1.1, §3.4, §5) and the review verdict.

## Context

The factory updates its own parts while work is running: services, workflow builds, contracts, data migrations, packs, skills, tools, sandbox images, provider CLIs and adapters. A change that reaches live work without evidence can break items that wait for days. The factory also runs on a single host at first, where most services cannot run two builds side by side.

## Decision

- **One release, one manifest, one workflow.** A release names an immutable manifest. One `PromotionWorkflow` owns the release and its disposition. Changing the contents creates a new proposal.
- **Promotion machine:** `proposed → verifying → canary | awaiting_approval → stable → draining → retired`. Failure paths: `rejected`, `halted`, `rolled_back`, `needs_owner`, and `revoked` from every live state (see ADR-0017).
  - Entering `verifying` freezes the manifest, predecessor, target scope, source revision, evaluation suite and check plan, and records their digests.
  - A transient check failure, an unavailable gate, too little exposure or no free build slot leaves the release waiting with a typed reason. None of these is a pass.
  - `awaiting_approval` is a durable gate decision. In the first milestone the owner decides. An approval loses force when its bound inputs change.
- **Required check matrix.** Every change needs reproducible artifact identity, provenance, dependency and advisory checks, the isolated golden suite, a manifest diff and a tested recovery plan. Each component kind adds its own checks, for example:
  - workflow builds: determinism, replay of live histories, old-build routing, continue-as-new transfer;
  - contracts: schema validation, generated-code freshness, old-client fixtures, consumer inventory (ADR-0011);
  - database changes: expand/migrate/contract, mixed readers and writers, a backup restore exercise;
  - policy, hooks, evaluators: privilege diff and proof that the authoring session cannot activate its own change;
  - images, adapters and CLIs: isolation, egress and a fresh credential probe.
- **Pack validation across projects.** The candidate is resolved against every following project's settings, overrides included. An invalid override blocks activation for that project; an unknown override is never discarded or silently replaced by a pack default.
- **One rollout rule**, computed per component kind:
  - singleton or shared, unselectable change → `all_at_once`;
  - selectable family, auto-ship on, an eligible ring and shown capacity for representative exposure → `canary`;
  - otherwise → `all_at_once`, with `canary_skipped` recorded and owner review required.
  - The first milestone therefore uses reviewed `all_at_once`. The canary path ships in v1 and is exercised by an isolated golden task.
- **Exposure, not time.** A canary passes only on an `ExposureReport` that shows every changed capability exercised. Time alone never counts. A binding or fallback that is never selected adds zero exposure. An insufficient trial stays pending.
- **At most two live builds** of a selectable family, draining builds included. A third waits. Reservation is transactional across concurrent proposals.
- **Deployment is an effect.** `broker` dispatches each deploy step through the `deployment` port after a final authorization check. The database selection commit belongs to `promotion`.
- **Names.** Release commands and activities use the plural `releases.*` family: `releases.propose.v1`, `releases.requestPromotion.v1`, `releases.resolveItemManifest.v1`, `releases.resolveRuntime.v1`, `releases.checkMigration.v1`, `releases.requestRollback.v1`, `releases.revoke.v1`. Session assembly is recorded by `session.recordAssembly.v1`.

## Alternatives considered

- **`canary` as the nominal default wherever a ring exists.** One position phrased the default this way, the other as `all_at_once` until data shows enough exposure. Both give the same v1 behaviour, and the switch uses the same evidence test. The panel merged them into the one rule above.
- **Promotion after a soak time.** Rejected: elapsed time cannot show that an unexercised capability works.
- **A separate deploy executor inside the promotion feature.** Rejected: `broker` is the only effect executor, so deploy steps get the same receipts, probes and final checks as every other effect.
- **A canary-enable flag set per project alone.** Rejected: the project opt-in (`project.release.allow_canary`, default `false`) is intersected with a user-level eligibility ceiling, and a project cannot widen it.

## Consequences

- Single-host services always go `all_at_once`, with expand/contract and one-command rollback.
- Releases can wait a long time for exposure or for a build slot. This is intended.
- An owner exception can waive only an explicitly waivable quality check, never a security floor, replay safety, isolation, credential eligibility or a required regression test.

## Seam or foundational

- **Foundational:** the promotion machine, immutable identities, the two-build bound, and deployment through `broker`.
- **Seam:** the check matrix, the rollout rule and pack validation. The strategy is per-kind configuration (`promotion.strategy.<kind>`); singleton kinds stay `all_at_once`. The `evaluation`, `artifact-distribution` and `deployment` ports have default connectors and can be swapped.

## How it's enforced and tested

- The workflow compatibility suite (replay of old histories, mixed builds, continue-as-new, a third build waiting, zero exposure blocking automatic promotion).
- Scenario tests: a release across two projects with both gates and the skipped-ring owner path; a real canary including a reversible merge; a pack cap change that keeps a project override.
- An approval reused for another deploy step, audience or digest is denied or sent to reassessment.
- UNVERIFIED: whether there is enough canary exposure volume. Settled by measuring eligible work over the proposed window. Until then, reviewed rollout stays in force.
