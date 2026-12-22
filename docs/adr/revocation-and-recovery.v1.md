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

Source: architecture review, 2026-12.

## Context

Items pin their workflow build and runtime set so promotions do not disturb running work (ADR-0006). A pin must not keep an unsafe component running. A failed release needs a quick way back. A broken candidate control plane may be unable to run the workflow that would restore it.

## Decision

**Ordinary rollback**

- `releases.requestRollback.v1` runs the same gated deployment against the exact predecessor recorded when the release was frozen. It never rebuilds artifacts or guesses versions from tags.
- A canary rollback unpublishes the experiment pointer. A stable rollback needs a new reviewed plan if later changes intervened; the restored predecessor returns to `stable` (ADR-0016).
- Automatic rollback needs a reversible deployment, an authorized rule and a verified compatible target. `user.release.auto_rollback` (factory) and `project.incident.auto_rollback` (project incidents) govern it separately; both default to `false`.
- A rollback never undoes or repeats a verified external effect. A binary rollback leaves committed migrations in place; if the predecessor cannot read current state, the result is `RECOVERY_PLAN_REQUIRED`.

**Revocation** (a `Revocation` record per digest and scope), in five steps:

1. **Revoke.** Commit the deny record; stop selection, grants, launches, resumes and dispatches using the digest. Unknown revocation freshness fails closed.
2. **Fence.** Advance attempt generations (ADR-0005) and withdraw authority. Each affected run gets `run.fenced{revoked}`, stops, and ends `superseded` when its successor starts. `broker` probes uncertain effects under their original keys.
3. **Identify impact** across manifests, assemblies, artifacts, approvals and consumers. Append impact notes per project; keep the original evidence.
4. **Substitute** at a fresh execution boundary with a compatible, verified assembly, recorded as `version_set_advanced`.
5. **Reassess or park.** Two distinct outcomes:
   - `parked{runtime_revoked}` (item state `parked_runtime`): the manifest is valid but no eligible runtime exists; it resumes when one does;
   - `parked{MIGRATION_REQUIRED}` (item state `parked_migration`): the build, pack or item contract needs an unavailable or unauthorized migration; it leaves only when one completes.

- Revocation applies to every pin: machine and admission pins, traversal snapshots, native sessions, provider alternatives, recovery artifacts. An earlier approval cannot authorize a revoked digest.
- A revoked `stable` release needs a recovery operation: restore an unrevoked predecessor, or leave no stable selection and let affected items park. Recovery never re-enables a revoked predecessor, not even for the two-build limit.

**Deployment and the supervisor**

- A deployment is an effect operation with default steps `prepare`, `activate`, `verify`, `commit_selection`. `broker` executes every external mutation among them, each with a probe and a final check; an ambiguous observation never authorizes a retry. The database selection commit itself belongs only to `promotion`, after the receipts verify (ADR-0016).
- `apps/supervisor` stages, drains, activates and health-checks from outside the candidate process. It has a read-only database role, no Temporal worker and no general promotion credential.
- **The one independent-execution exception:** if the candidate control plane cannot run, the supervisor may run only the exact pre-approved recovery plan (target, healthy predecessor digest, restore steps, triggers, verification). It cannot pick another image or widen the scope.
- After a reboot between activation and pointer commit, `broker` reconciles the original receipts and `promotion` commits the resulting selection before admission resumes. A supervisor report alone never advances a release to `stable`.

**CLI integrity and drift**

- Provider CLIs run only from immutable, digest-verified images with auto-update disabled; identity is verified at every launch and resume.
- A digest mismatch, unknown flag or protocol failure quarantines the installation: provider health `degraded_incompatible` (ADR-0007). A behavioural regression gives `degraded_behaviour` for the affected roles. Scheduled behavioural goldens catch server-side changes behind unchanged digests.

## Alternatives considered

- **Treating a runtime change as a migration.** Rejected: "migration" means a change to the item manifest. A runtime swap is `version_set_advanced` and cannot change the work definition, contract majors or workflow history.
- **One park state for all revocations.** Rejected: a runtime-only revocation and a required migration recover differently.
- **A deploy executor outside `broker`, or a supervisor with general recovery authority.** Rejected: one effect executor keeps one receipt model; the supervisor's pre-approved plan is the one narrow exception. Nor does `broker` commit the selection: the pointer has one writer, `promotion`.
- **Rollback inferred from tags or by rebuild.** Rejected: the predecessor is the exact recorded manifest.

## Consequences

- Safe pins drain normally. Unsafe ones are fenced at once, whatever the pin.
- Some items may park and wait for the owner when no safe substitute exists.

## Seam or foundational

Foundational: rollback, revocation over every pin, CLI integrity and the supervisor's limits. The deployment connector behind the `deployment` port is a seam.

## How it's enforced and tested

- Workflow compatibility suite: revoke a pinned runtime during an active turn and a pending approval (fencing before dispatch); revoke with no substitute, then a build needing an unavailable transfer (two park outcomes); kill the candidate control plane mid-activation (the supervisor restores only the pre-approved predecessor, writes no database state).
- Scenarios: two identical failures halt routing and restore the predecessor; a mismatched CLI or unknown flag is quarantined with no partial result; suppressed checkpoint behaviour behind an unchanged digest is caught by scheduled goldens.
- UNVERIFIED: CLI auto-update controls (settled by attempting an update inside the image, then kill and resume, requiring unchanged digests); single-host recovery (settled by killing each service at each activation step).
