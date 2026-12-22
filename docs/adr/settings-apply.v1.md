---
id: ADR-0009
feature: settings-apply
version: 1
status: accepted
date: 2026-12-22
repos: [factory]
supersedes: null
superseded_by: null
related: [ADR-0005, ADR-0007, ADR-0008, ADR-0019]
knowledge_links: []
---

# ADR-0009: Settings change through immutable snapshots; tightening applies live, loosening waits for a boundary

Source: architecture review, 2026-12.

## Context

Settings change while work runs: policy, capacity, bindings, time boxes. A tightening must take effect quickly without killing sessions. A loosening must never widen what a running session can do. Agents must have no way to change any layer. Every change must be reproducible from a snapshot.

## Decision

- **One pipeline, two machines.** Every mutation goes through pure transition functions in `domain-settings`, orchestrated by the `settings` feature. The **revision** machine takes one write command to `committed` or `rejected`. Each changed key of a committed revision then gets one **apply obligation** with its own machine. Guards are tried in row order; an event with no row in the current state is rejected as an invalid transition.

**Revision machine** (`committed` and `rejected` are final):

| From                     | Event [guard]                                                                                                                        | To                                                                      |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------- |
| `draft_patch`            | `draft_checked` [actor is an agent]                                                                                                  | `rejected` (`FORBIDDEN_AGENT_CONFIG_WRITE`, security event)             |
| `draft_patch`            | `draft_checked` [schema error, unknown key, layer above the key's ceiling, a policy key at the `machine` layer, or a floor violated] | `rejected` (`SETTINGS_VALIDATION_FAILED` / `INVARIANT_FLOOR_VIOLATION`) |
| `draft_patch`            | `draft_checked` [a touched key has `widen_gate` `t3` or `t3_citation`]                                                               | `awaiting_step_up`                                                      |
| `draft_patch`            | `draft_checked` (every touched key has `widen_gate: none`)                                                                           | `validating_concurrency`                                                |
| `awaiting_step_up`       | `step_up_result` [step-up verified, plus grant and citation for `t3_citation`]                                                       | `validating_concurrency`                                                |
| `awaiting_step_up`       | `step_up_result` (otherwise)                                                                                                         | `rejected` (`STEP_UP_OR_CITATION_REQUIRED`)                             |
| `validating_concurrency` | `concurrency_checked` [stale revision, or the last profile removed from a binding in use]                                            | `rejected` (`OPTIMISTIC_LOCK_CONFLICT` / `EMPTY_ACTIVE_BINDING`)        |
| `validating_concurrency` | `concurrency_checked` (checks pass)                                                                                                  | `committed`                                                             |

- **Commit is one Postgres transaction:** the new layer revision, a resolved immutable `SettingsSnapshot` (with `revision`, `snapshotHash`, `policyHash`, `policyVersion`), keyed `(project_id, machine_id, revision)` with `revision` monotonic per project and machine, since machine-dependent operational keys resolve per host while policy is machine-independent, the `SettingsDiff`, one apply obligation in `pending` per changed key, and an outbox event. An empty diff creates no obligation.

**Apply obligation machine** (`applied_live`, `activated` and `superseded` are final):

| From      | Event [guard]                                                                        | To             |
| --------- | ------------------------------------------------------------------------------------ | -------------- |
| `pending` | `apply.classified` [key is `immediate`, or an ordered key moved to a stricter value] | `applied_live` |
| `pending` | `apply.classified` (a loosened ordered key, or a non-immediate unordered key)        | `queued`       |
| `queued`  | `apply_point.reached`                                                                | `activated`    |
| `queued`  | `newer_revision.committed` (same key changed again first)                            | `superseded`   |

- **Per-key attributes.** Every key declares its merge rule, ceiling (`max_layer`), `widen_gate: none | t3 | t3_citation` and `machine_settable`. Step-up follows `widen_gate`, never a key-name prefix; one gate covers the whole key. `machine_settable` is `false` for every policy key, so policy never depends on a host file.
- **Apply points.**
  - Ordered keys (`merge: restrict` or `min`) declare `apply_tighten` and `apply_loosen`.
  - Policy tightening: `next_tool_call`, and `next_egress` for the proxy. No session restart: the gateway checks every call against the current `policyVersion`, and the proxy consumes `settings.snapshot_activated.v1`.
  - Capacity tightening: `next_dispatch`. Scheduling stops starting runs and shows `draining`; live runs are never killed.
  - Loosening: `next_session` by default.
  - Unordered keys (`override`, `set_union_minus_deny`) declare one `apply`: `immediate`, `next_dispatch`, `next_turn`, `next_session`, `next_stage` or `new_items`. `immediate` is for emergency denials and revocations; affected operations are fenced.
- **What a revision does is the sum of its obligations:** all `applied_live` (immediate or tighten live); all `queued` (a boundary apply); or, for a mixed patch, tightening keys `applied_live` and loosening keys `queued`. Running sessions therefore get `intersectRestrictive(pinned, current)` at once, and a loosened grant waits for a genuinely new session.
- **A resumed session keeps its ceiling.** Restarting a container or process around an existing native session never expands its authority.
- **Snapshots are immutable**; work records the snapshot it ran under.
- **Not decided here:** the layers and merge algebra (planned ADR `settings-layers`), owner citations and privileged grants (planned ADR `privileged-settings`), and the gateway's behaviour during a policy-store outage (planned ADR `policy-outage-cache`, which this ADR does not restate).

## Alternatives considered

- **Routing step-up by key prefix** (`policy.*`). Replaced by the per-key `widen_gate` attribute, so every key states its own gate.
- **Apply outcomes as states of the revision machine.** Replaced: one revision can tighten some keys and loosen others, so apply is tracked per changed key.
- **A per-value gate on one key.** Not adopted: one gate per key keeps the step-up rule a lookup; a value too risky for the key's gate stays off until a new ADR version accepts it.
- **Applying every change at the next session.** Rejected: a tightening must take effect on a running session (next call or connection), not when it happens to restart.
- **Applying loosening live.** Rejected: a running session would gain authority it was not started with.
- **Killing sessions to enforce a capacity cut.** Rejected: draining stops new starts and lets live work finish.

## Consequences

- Every key in the catalogue must declare its merge rule, ceiling, `widen_gate`, `machine_settable` and apply points.
- Two snapshots can be live for one session at once (pinned and current); enforcement points must evaluate their intersection.
- Invalid writes fail synchronously and never reach the scheduler, gateway or proxy.

## Seam or foundational

Foundational: the two machines, directional apply and mixed intersection. Each key's value and apply point is a seam, set in the key catalogue.

## How it's enforced and tested

- Both machines pass `validate` and `simulate`; every row fires in simulation, including each rejection and `superseded`.
- Negative tests: an agent token writing settings returns `FORBIDDEN_AGENT_CONFIG_WRITE`; an invalid value (e.g. `max_sessions: -1`) or a policy key in the `machine` layer is rejected synchronously.
- Policy edit test: step-up required; tightening applies on the next gateway call and next egress connection; loosening waits for `next_session`.
- Capacity test: lowering `max_sessions` drains without killing sessions; a binding change applies at `next_session`; a time-box change at `next_turn`.
- Mixed-patch test (tightened keys `applied_live`, loosened keys `queued`); a second revision of a queued key supersedes it; a process-restart-around-a-native-session test proving authority does not expand.
- Generated `SettingsValues` and `SettingsPatch` types reject unknown keys at compile time.
