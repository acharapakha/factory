---
id: ADR-0017
feature: revocation-and-recovery
version: 1
status: accepted
date: 2026-12-22
repos: [factory]
supersedes: null
superseded_by: null
related: [ADR-0016, ADR-0006, ADR-0005, ADR-0015, ADR-0007]
knowledge_links: []
---

# ADR-0017: Revocation overrides every pin; rollback restores the recorded predecessor; the supervisor runs only a pre-approved plan

Source: the factory architecture review — final design for area A7 (§1.3, §6.1, §7) and the review verdict.

## Context

Items pin their workflow build and runtime set so that running work is not disturbed by promotions (ADR-0006). A pin must not keep an unsafe component running. A failed release needs a quick way back. And a broken candidate control plane may be unable to run the very workflow that would restore it.

## Decision

**Ordinary rollback**

- `releases.requestRollback.v1` is one command. It runs the same gated deployment against the exact predecessor recorded when the release was frozen. It never rebuilds artifacts or guesses earlier versions from tags.
- Automatic rollback is allowed only for a deployment classified as reversible, under an authorized rule, to a verified compatible target. Two separate settings govern it: one for factory self-release, one for project application incidents. Both default to `false`, and neither grants authority over the other's target.
- A rollback never undoes or repeats an already verified external effect.
- A binary rollback leaves committed data migrations in place. If the predecessor cannot read current state, the result is `RECOVERY_PLAN_REQUIRED`.

**Revocation** (a `Revocation` record per digest and scope), in five steps:

1. **Revoke.** Commit the deny record. Stop selection, grants, launches, resumes and dispatches that use the digest. Unknown revocation freshness fails closed.
2. **Fence.** Advance attempt generations (ADR-0005) and withdraw authority. Probe uncertain effects under their original keys through `broker`.
3. **Identify impact** across manifests, assemblies, artifacts, approvals and consumers. Append impact notes per project; keep the original evidence.
4. **Substitute** at a fresh execution boundary with a compatible, verified assembly, recorded as `version_set_advanced`.
5. **Reassess or park.** Two distinct outcomes:
   - `parked{runtime_revoked}`: the item manifest is still valid but no eligible runtime substitute exists;
   - `parked{MIGRATION_REQUIRED}`: the workflow build, pack or item contract needs a migration that is unavailable or unauthorized.

- Revocation applies to every kind of pin: machine pins, admission pins, traversal snapshots, native sessions, provider alternatives and retained recovery artifacts. An earlier approval cannot authorize a revoked digest.
- Recovery never re-enables a revoked predecessor to satisfy the two-build limit.

**Deployment and the supervisor**

- A deployment is an effect operation with steps `prepare`, `activate`, `verify`, `commit_selection`. `broker` executes each step with a probe and a final check. An ambiguous observation never authorizes a retry.
- `apps/supervisor` stages and verifies the candidate, drains, activates, and checks health from outside the candidate process. It holds a read-only database role, runs no Temporal worker and has no general promotion credential.
- **The one independent-execution exception:** if the candidate control plane cannot run, the supervisor may run only the exact pre-approved recovery plan (target, healthy predecessor digest, restore steps, triggers, verification). It cannot pick another image or widen the scope.
- After a reboot between activation and pointer commit, reconciliation runs before admission resumes. A supervisor report alone never advances a release to `stable`.

**CLI integrity and drift**

- Provider CLIs run only from immutable, digest-verified images with auto-update disabled. Identity is verified at every launch and resume.
- A digest mismatch or protocol failure quarantines the installation and moves the provider health machine to `degraded_incompatible` (ADR-0007). A behavioural regression moves it to `degraded_behaviour` for the affected roles.
- Scheduled behavioural goldens catch server-side changes even when local digests are unchanged.

## Alternatives considered

- **Treating a runtime change as a migration.** Rejected: "migration" is reserved for a change to the item manifest. A runtime swap is `version_set_advanced`, and it cannot silently change the work definition, contract majors or workflow history.
- **One park state for all revocations.** Rejected: runtime-only revocation and a required item migration need different recovery, so they are separate outcomes.
- **A deploy executor outside `broker`, or a supervisor with general recovery authority.** Rejected: one effect executor keeps one receipt model. The supervisor's pre-approved plan is the single, narrow exception.
- **Rollback inferred from tags or by rebuild.** Rejected: the predecessor is the exact recorded manifest.

## Consequences

- Safe pins drain normally. Unsafe ones are fenced at once, whatever the pin.
- Some items may park and wait for the owner when no safe substitute exists.

## Seam or foundational

Foundational: rollback, revocation over every pin, CLI integrity and the supervisor's limits. The deployment connector behind the `deployment` port is a seam.

## How it's enforced and tested

- Workflow compatibility suite cases: revoke a pinned runtime during an active turn and during a pending approval (fencing before dispatch); revoke with no substitute, then a pinned build needing an unavailable transfer (two distinct park outcomes); kill the candidate control plane during activation (the supervisor restores only the pre-approved predecessor, cannot write database state, cannot widen scope).
- Scenario tests: two identical failures halt routing and restore the predecessor; a mismatched CLI or unknown flag is quarantined with no partial verdict; suppressed checkpoint behaviour with an unchanged digest is caught by scheduled goldens.
- UNVERIFIED: CLI auto-update controls (settled by attempting an update inside the immutable image, then kill and resume, and requiring unchanged digests); single-host recovery (settled by killing each service at each activation step).
