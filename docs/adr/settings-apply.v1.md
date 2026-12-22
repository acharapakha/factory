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

Source: the factory architecture review — final design for area A4 (§1.1, §3.3) and the review verdict.

## Context

Settings change while work runs: policy, capacity, bindings, time boxes. A tightening must take effect quickly without killing sessions. A loosening must never widen what a running session can do. Agents must have no way to change any layer. Every change must be reproducible from a snapshot.

## Decision

- **One pipeline.** Every mutation goes through one pure transition function in `domain-settings`, orchestrated by the `settings` feature:

| From                    | Guard                                                                         | To                                                                      |
| ----------------------- | ----------------------------------------------------------------------------- | ----------------------------------------------------------------------- |
| `DraftPatch`            | actor is an agent                                                             | `Rejected` (`FORBIDDEN_AGENT_CONFIG_WRITE`, security event)             |
| `DraftPatch`            | schema error, unknown key, layer above the key's ceiling, or a floor violated | `Rejected` (`SETTINGS_VALIDATION_FAILED` / `INVARIANT_FLOOR_VIOLATION`) |
| `DraftPatch`            | a touched key has `widen_gate` `t3` or `t3_citation`                          | `AwaitingStepUp`                                                        |
| `AwaitingStepUp`        | step-up, grant or citation missing                                            | `Rejected` (`STEP_UP_OR_CITATION_REQUIRED`)                             |
| `ValidatingConcurrency` | stale revision / empty active binding                                         | `Rejected` (`OPTIMISTIC_LOCK_CONFLICT` / `EMPTY_ACTIVE_BINDING`)        |
| `ValidatingConcurrency` | checks pass                                                                   | `Committed`                                                             |
| `Committed`             | diff computed                                                                 | `EvaluatingApply` → one of four apply outcomes                          |

- **Commit is one Postgres transaction:** the new layer revision, a resolved immutable `SettingsSnapshot` (with `snapshotHash`, `policyHash`, `policyVersion`), the `SettingsDiff`, and an outbox event.
- **Step-up is driven by a per-key attribute**, `widen_gate: none | t3 | t3_citation`, never by key-name prefix.
- **Apply points.**
  - Ordered keys (`merge: restrict` or `min`) declare `apply_tighten` and `apply_loosen`.
  - Policy tightening: `next_tool_call`, and the next egress connection for the proxy. No session restart: the gateway checks every call against the current `policyVersion`, and the proxy consumes `settings.snapshot_activated.v1`.
  - Capacity tightening: `next_dispatch`. Scheduling stops starting runs and shows `draining`; live runs are never killed.
  - Loosening: `next_session` by default.
  - Unordered keys (`override`, `set_union_minus_deny`) declare one `apply`: `immediate`, `next_dispatch`, `next_turn`, `next_session`, `next_stage` or `new_items`.
  - `immediate` is for emergency denials and revocations; affected operations are fenced.
- **Four outcomes:** `AppliedImmediate`, `AppliedTightenLive`, `AppliedMixedIntersect`, `QueuedBoundary`.
- **Mixed change.** When one patch tightens rule A and loosens rule B, running sessions get `intersectRestrictive(pinned, current)` at once: A applies on the next call, B stays at the stricter pinned value until a genuinely new session.
- **A resumed session keeps its ceiling.** Restarting a container or process around an existing native session never expands its authority.
- **Snapshots are immutable**; work records the snapshot it ran under.
- **Not decided here:** the layers and merge algebra (planned ADR `settings-layers`), owner citations and privileged grants (planned ADR `privileged-settings`), and the gateway's behaviour during a policy-store outage. That rule is owned by the security policy design and will be its own ADR, `policy-outage-cache`; this ADR does not restate it.

## Alternatives considered

- **Routing step-up by key prefix** (`policy.*`). Replaced in review by the per-key `widen_gate` attribute across the whole catalogue, so every key states its own gate.
- **Applying every change at the next session.** Rejected: a tightening must take effect on a running session (next call or connection), not when it happens to restart.
- **Applying loosening live.** Rejected: a running session would gain authority it was not started with.
- **Killing sessions to enforce a capacity cut.** Rejected: draining stops new starts and lets live work finish.

## Consequences

- Every key in the catalogue must declare its merge rule, ceiling, `widen_gate` and apply points.
- Two snapshots can be live for one session at once (pinned and current); enforcement points must evaluate their intersection.
- Invalid writes fail synchronously and never reach the scheduler, gateway or proxy.

## Seam or foundational

Foundational: the snapshot machine, directional apply and mixed intersection. Each key's value and apply point is a seam, set in the key catalogue.

## How it's enforced and tested

- The transition function is pure and covered by simulation of each row, including one rejected sequence.
- Negative tests: an agent token writing settings returns `FORBIDDEN_AGENT_CONFIG_WRITE`; an invalid value (e.g. `max_sessions: -1`) is rejected synchronously.
- Policy edit test: step-up required; tightening applies on the next gateway call and next egress connection; loosening waits for `next_session`.
- Capacity test: lowering `max_sessions` drains without killing sessions; a binding change applies at `next_session`; a time-box change at `next_turn`.
- Mixed-patch test, and a process-restart-around-a-native-session test proving authority does not expand.
- Generated `SettingsValues` and `SettingsPatch` types reject unknown keys at compile time.
