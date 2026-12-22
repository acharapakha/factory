---
id: ADR-0006
feature: runtime-pinning
version: 2
status: accepted
date: 2026-12-22
repos: [factory]
supersedes: runtime-pinning.v1.md
superseded_by: null
related: [ADR-0005, ADR-0007, ADR-0011, ADR-0016, ADR-0017, ADR-0021]
knowledge_links: []
---

# ADR-0006: Pin the item at admission and select the runtime once per stage traversal

Source: architecture review, 2026-12; core lifecycle design and its Temporal probes, 2026-12.

## What changed from v1

- **The migration mechanism is settled.** v1 said a move is a recorded continue-as-new. It is now a continue-as-new with initial versioning behaviour `AUTO_UPGRADE`, carrying a versioned `ItemTransfer`, after a `releases.checkMigration` activity authorizes it. A probe showed the move lands on the current build with its state, and that a plain continue-as-new stays on its build.
- **`patched()` is not the fallback.** v1 kept patch markers with replay CI as the fallback. It is not built; if the migration path ever fails its check, migration is unavailable and items park.
- **An item parks before its build stops.** v1 had the item report `MIGRATION_REQUIRED` when its build stops. The item now gets `migration.required` while its build's workers still run, and parks on its own build's code.

## Context

Work items run for days. During that time new skills, packs, adapters and CLI versions are promoted. The factory must decide which runtime set (the "assembly") each session gets, without two sessions of one stage running a combination that was never tested together, and without workflow replay ever depending on a mutable pointer.

## Decision

- **Admission pin.** When an item is admitted, a selection activity runs once and commits an `AdmissionSelection`: the `itemManifest` (workflow build, pack version, contract majors, cohort), `pinnedRuntimeRef`, the resolved follow policy, the work definition, and any canary experiment ID. A retry returns the committed selection even if a pointer has moved.
- **Stage selection (the default).** At each stage entry the traversal requests a selection keyed by `(projectId, itemId, traversalId)`:
  1. `project.skills.follow: promoted` (default) picks the newest eligible promoted runtime for the item's cohort; `pinned` keeps the runtime selected at admission.
  2. Eligibility is evidence, not a declaration: golden tasks against the item's pack and contract majors, plus mixed-set evidence for **every permitted artifact exchange**, including a later stage reading an earlier stage's artifacts and a rollback to an older reader.
  3. Not eligible: a compatible prior set stays selected if it is not revoked; otherwise `runtime.unavailable`, the traversal waits in `blocked_runtime` and the item parks (below).
  4. The row is committed to `stage_runtimes` (writer `promotion`) with any `version_set_advanced` fact **before** provisioning. A retried activity returns the recorded row.
- Every session of the traversal (parallel assignments, retries, failover) provisions from that row. `session.recordAssembly` records the exact assembly before the host provisions it; native resume keeps it.
- **Replay safety.** Workflow code never reads a pointer, a registry or the host's installed versions. It consumes recorded activity results.
- **Canary.** A stable item never joins a later canary. A canary item is bound to its experiment identity.
- **Item migration.** The item stays on its pinned workflow build; the migration setting defaults to `never`. An item moves only when the release declares a tested `nextStage` migration **and** the recorded rule (`at_stage_boundary`) or an owner decision (`ask`) authorizes it. The move is a recorded continue-as-new with an `ItemMigration` record; identity, counters, obligations, deadlines, approvals and evidence carry over. A gate whose position has passed is recorded as absent, never as passed.
- **Migration contract.** A migration moves only the state in a versioned `ItemTransfer`:
  - `transferMajor`; the item state; references to the intake record, item manifest and pinned runtime;
  - edge counters, extensions, open obligations (approvals with their scope, asks, human steps by workflow ID, leases waited on), deadlines as absolute instants;
  - assignment lineage and depth, `effectSeq`, committed effect keys, evidence IDs and linked waits.
  - It excludes open runs and in-flight activities: a migration runs only at a stage boundary, after the traversal closed, outstanding effects resolved and children joined.
  - The new build declares the transfer majors it accepts and reads older ones with a pure reader in `domain-releases`.
- **Migration check.** `releases.checkMigration(itemId, boundaryTraversalId)` returns `not_needed`, `authorized{toBuild}` or `unavailable{reason}`. On `authorized`, the item continues-as-new with `{ kind: "migration", transfer, migration: ItemMigration }` and `AUTO_UPGRADE`; the new run is then pinned to the new build.
- **Migration triggers.** `migration.required` reaches the item from the retirement of its build, and from inside the workflow when `targetWorkerDeploymentVersionChanged` turns true (a newer build is current).
- **Two parked item states, kept distinct because a different event leaves each:**
  - `parked_migration` (status `parked{MIGRATION_REQUIRED}`): the pinned manifest cannot continue safely and no authorized migration exists. The item enters it on its own build's code when `migration.required` arrives, before that build's workers stop. Left only by `migration.completed`;
  - `parked_runtime` (status `parked{runtime_revoked}`): the manifest is valid but no eligible runtime set exists for the traversal. Left only by `runtime.available`, sent when an eligible set is promoted; the same event moves the traversal `blocked_runtime → resolving_runtime`.
- **Revocation** (`runtime.revoked`) is taken in `resolving_runtime`, `planning`, `running` and `gating`: an affected traversal selects again and persists the new row; an unaffected one records an explicit no-op. Affected runs are fenced and replaced (ADR-0005, ADR-0017).

## Alternatives considered

- **`patched()` markers as a migration fallback.** Not built. Every step of the pinned-build path passed its probe, and markers would add branches for histories older builds started.
- **`runtime.resolve_at: session` (kept as a configured alternative).** The selection (`releases.resolveRuntime.v1`) also runs at each fresh session, including failover and rehydration. A session may advance only when bidirectional producer↔consumer evidence covers every assembly active in the traversal; the check is serialized against the stage's active assembly set; a session never changes assembly mid-conversation. For it: no stage-wide lock on every compatible update. Why the default won: with one snapshot per stage, an untested combination cannot arise inside a stage.
- **Resolving inside workflow code** from a pointer or registry. Rejected: it breaks deterministic replay.

## Consequences

- One extra activity and one persisted row per stage traversal.
- Mixed-set evidence across stage exchanges must exist before a promoted set becomes eligible. If that task proves too costly per release, `project.skills.follow: pinned` becomes the default (UNVERIFIED cost; settled by a platform timing test).
- Long-running items can stay on old builds; old builds and readers must be kept until their items finish, migrate or park. Retirement refuses while the build is not drained.
- The `AUTO_UPGRADE` initial behaviour is marked experimental in the SDK, so the migration check is re-run on every SDK or server upgrade.
- Release-specific transfer recipes are not shipped yet, so the migration setting's default `never` holds in practice.

## Seam or foundational

Seam with a split default. Default: admission pin plus stage-traversal selection (`runtime.resolve_at: stage`, `project.skills.follow: promoted`). Swapped by the `runtime.resolve_at: session` setting, which unlocks only with bidirectional evidence, or by `project.skills.follow: pinned`. The admission pin and the replay rule are not configurable.

## How it's enforced and tested

- Runtime-selection acceptance tests: promote between admission and the first stage, between the selection commit and the activity completion, and during a parallel failover; revoke during an active turn and with no substitute. Required: immutable selections, a retried activity returns the recorded row, the fenced turn cannot commit, replay reads no pointer, and the item reaches `parked_runtime` and resumes on `runtime.available`.
- The item and stage-traversal machine files pass `validate` and the scenario simulations.
- Workflow compatibility suite on the exact Temporal server and SDK, with two real builds: an item on build A survives a deploy of build B; a plain continue-as-new stays on A; a migration lands on B with its transfer and an `ItemMigration` record; an item on a build being retired enters `parked_migration` on A's code when `migration.required` arrives, and retirement refuses while A is not drained. Replay CI runs recorded histories against their own build, with the argument guard (ADR-0021).
- Build-pinned worker versioning on the self-hosted server: verified by a spike (Temporal server 1.33, TypeScript SDK 1.28, Worker Deployments API with `PINNED`). In-flight executions stayed on build A after B became current, new ones started on B, and replaying A's history on B failed with a nondeterminism error. A pinned execution whose build has no running worker waits rather than moving, so old workers run until their version is drained (ADR-0021 `temporal-lifecycle`).
- Migration verified by a probe on the same server and SDK: a continue-as-new with `AUTO_UPGRADE` ran the next run on build B with state and the migration record carried, and the new run was pinned to B; a plain continue-as-new after B became current stayed on A, where `targetWorkerDeploymentVersionChanged` read true.
- UNVERIFIED: the parking path on a retiring build, settled by the compatibility suite.
