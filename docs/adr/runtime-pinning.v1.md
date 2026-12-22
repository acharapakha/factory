---
id: ADR-0006
feature: runtime-pinning
version: 1
status: superseded
date: 2026-12-22
repos: [factory]
supersedes: null
superseded_by: runtime-pinning.v2.md
related: [ADR-0005, ADR-0007, ADR-0011, ADR-0016, ADR-0017]
knowledge_links: []
---

# ADR-0006: Pin the item at admission and select the runtime once per stage traversal

Source: architecture review, 2026-12.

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
- **Two parked item states, kept distinct because a different event leaves each:**
  - `parked_migration` (status `parked{MIGRATION_REQUIRED}`): the pinned manifest cannot continue safely and no authorized migration exists. Left only by `migration.completed`;
  - `parked_runtime` (status `parked{runtime_revoked}`): the manifest is valid but no eligible runtime set exists for the traversal. Left only by `runtime.available`, sent when an eligible set is promoted; the same event moves the traversal `blocked_runtime → resolving_runtime`.
- **Revocation** (`runtime.revoked`) is taken in `resolving_runtime`, `planning`, `running` and `gating`: an affected traversal selects again and persists the new row; an unaffected one records an explicit no-op. Affected runs are fenced and replaced (ADR-0005, ADR-0017).

## Alternatives considered

- **`runtime.resolve_at: session` (kept as a configured alternative).** The selection (`releases.resolveRuntime.v1`) also runs at each fresh session, including failover and rehydration. A session may advance only when bidirectional producer↔consumer evidence covers every assembly active in the traversal; the check is serialized against the stage's active assembly set; a session never changes assembly mid-conversation. For it: no stage-wide lock on every compatible update. Why the default won: with one snapshot per stage, an untested combination cannot arise inside a stage.
- **Resolving inside workflow code** from a pointer or registry. Rejected: it breaks deterministic replay.

## Consequences

- One extra activity and one persisted row per stage traversal.
- Mixed-set evidence across stage exchanges must exist before a promoted set becomes eligible. If that task proves too costly per release, `project.skills.follow: pinned` becomes the default (UNVERIFIED cost; settled by a platform timing test).
- Long-running items can stay on old builds; old builds and readers must be kept until their items finish, migrate or park.

## Seam or foundational

Seam with a split default. Default: admission pin plus stage-traversal selection (`runtime.resolve_at: stage`, `project.skills.follow: promoted`). Swapped by the `runtime.resolve_at: session` setting, which unlocks only with bidirectional evidence, or by `project.skills.follow: pinned`. The admission pin and the replay rule are not configurable.

## How it's enforced and tested

- Runtime-selection acceptance tests: promote between admission and the first stage, between the selection commit and the activity completion, and during a parallel failover; revoke during an active turn and with no substitute. Required: immutable selections, a retried activity returns the recorded row, the fenced turn cannot commit, replay reads no pointer, and the item reaches `parked_runtime` and resumes on `runtime.available`.
- The item and stage-traversal machine files pass `validate` and the scenario simulations.
- Workflow compatibility test on the exact Temporal server and SDK: an item on build A survives a deploy of build B, migrates only with a declared migration plus authorization, and reports `MIGRATION_REQUIRED` (not a nondeterminism error) when its build stops. Replay CI runs recorded histories against their own build.
- Build-pinned worker versioning on the self-hosted server: verified by a spike (Temporal server 1.33, TypeScript SDK 1.28, Worker Deployments API with `PINNED`). In-flight executions stayed on build A after B became current, new ones started on B, and replaying A's history on B failed with a nondeterminism error. A pinned execution whose build has no running worker waits rather than moving, so old workers run until their version is drained (ADR-0021 `temporal-lifecycle`). `patched()` markers with replay CI remain the fallback, using the same `itemManifest.workflowBuild` field.
