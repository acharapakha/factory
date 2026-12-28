---
id: ADR-0025
feature: settings-layers
version: 1
status: superseded
date: 2026-12-22
repos: [factory]
supersedes: null
superseded_by: settings-layers.v2.md
related: [ADR-0009, ADR-0026, ADR-0030, ADR-0012, ADR-0016, ADR-0019]
knowledge_links: []
---

# ADR-0025: Settings resolve from eight ordered layers by one merge rule per key; defaults are only a fallback, widening is an explicit delta, and floors apply last

Source: architecture review, 2026-12.

## Context

A setting can come from the released pack, the host, the owner, the project, the work type, the role, the stage, or one item or run. Every one of these places must be able to tighten. Very few may loosen, and only visibly. A policy key must resolve the same way on every host, or a project's `policyVersion` would mean different things on different machines. Some rules must hold whatever any layer says. ADR-0009 decides how a change is committed and applied. This ADR decides what a resolved value is.

## Decision

**Eight layers, lowest first.** No agent writes any layer (ADR-0009).

| #   | Layer                        | Stored in                                                                                                                  | Written by                   |
| --- | ---------------------------- | -------------------------------------------------------------------------------------------------------------------------- | ---------------------------- |
| 1   | `defaults`                   | `pack-core`, versioned data                                                                                                | release promotion (ADR-0016) |
| 2   | `machine`                    | host file, read-only to containers, mirrored as a `machine_layers` revision in `_instance`                                 | owner or host admin          |
| 3   | `user`                       | `settings_layers` in the reserved tenant `_instance` (ADR-0019); `user.yaml` is only an import through `settings.write.v1` | owner                        |
| 4   | `project`                    | `settings_layers` in the project's tenant                                                                                  | owner                        |
| 5–7 | `work_type`, `role`, `stage` | pack definition, plus a project override                                                                                   | pack promotion, owner        |
| 8   | `session`                    | per-item or per-run override                                                                                               | owner only                   |

**Per-key attributes.** Every key declares one `merge` rule, `max_layer` (the highest layer that may set it), `widen_gate` (ADR-0026), `machine_settable`, and its apply points (ADR-0009). `packages/contracts/schemas/settings.schema.json` is the only catalogue; the generated `SettingsValues` and `SettingsPatch` types are closed.

**Merge rules.**

| `merge`                | Resolved value                                                                               | Typical keys                                                                                                                         |
| ---------------------- | -------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| `min`                  | Smallest value among the owner-authored layers (2–8) that set the key                        | capacity ceilings, `policy.approval.action_ttl`, `policy.cache_max_age`, `research.release.max_bytes`                                |
| `restrict`             | Most restrictive value on the key's total order, among the owner-authored layers that set it | approval tiers, egress rules, `project.boundary`, `taint.*`, `project.ship_gate.policy`, `ci.tainted_mode`, `research.sensitive_web` |
| `union_deny`           | `L1 ∪ L2 ∪ … ∪ L8`; entries are only ever added                                              | `policy.hard_deny`, `policy.protected_paths`                                                                                         |
| `set_union_minus_deny` | `(common ∪ role ∪ work_type ∪ stage ∪ project) \ policy.hard_deny`                           | skill sets, tool allowlists                                                                                                          |
| `override`             | Highest layer at or below `max_layer` that sets the key, else layer 1; lists replace whole   | bindings, timeouts, loop caps, `runtime.resolve_at`                                                                                  |

- **Layer 1 is never an operand of `min` or `restrict`.** It supplies the value only when no owner-authored layer sets the key. A host that sets `machine.parallelism.max_sessions: 20` over a default of 12 gets 20. For a policy key the `machine` layer is no operand either, so the meet runs over layers 3–8.
- **Ceilings and extendable caps are separate keys.** Extending a cap for one item is a recorded owner decision (`settings.recordItemExtension.v1`), never a layer write.

**Widening order for policy keys:** `effective = meet(user, widen(preset, policy.widen.*), work_type, role, stage, session)`, each term only if its layer sets the key, then the floors.

- The project term is the project's `policy.preset`, expanded, then widened by its `policy.widen.<ruleId>` entries (`PolicyWidenDelta`, gated by ADR-0026). The preset is the reference a delta is measured from (`fromBaseline`); a layer-1 value is not an operand of the meet.
- Only `project` may widen a preset rule, and only through a delta. A delta never overrides a stricter `user` value or a floor. A `min` policy key with a `user` ceiling (`policy.cache_max_age`) has no preset term: it is raised only at its own layer, under its `widen_gate` (ADR-0026), and the raise is queued like every policy loosening (ADR-0009).
- Layers 5–8 only tighten. A looser `restrict` value there, or any loosening above `project`, is rejected at validation.
- Presets `observe`, `restricted`, `supervised` (default) and `standard` expand into visible rules. Choosing `standard` over `supervised` is a widen. `settings.explain.v1` traces each value to its layer, preset or delta (`SettingsSnapshot.provenance`).

**Policy is machine-independent.** Every policy key has `machine_settable: false` and never `max_layer: machine`. Validation rejects a policy key in a `machine` layer on write and on every load of the mirrored host file (`SETTINGS_VALIDATION_FAILED`). So a project's `policyVersion` and `policyHash` are identical on every host. Operational keys (`machine.*`, `decide.local.*`, `evidence.*`, `outbox.*`) resolve per host.

**Snapshot key.** `settings_snapshots` rows are keyed `(project_id, machine_id, revision)`, with `revision` monotonic per project and machine. Each row references the project's one `policyVersion` and `policyHash`. The revision and apply machines are ADR-0009's.

**Floors**, applied in `domain-settings.resolve()` after all layers and deltas; a write that would break one is rejected with `INVARIANT_FLOOR_VIOLATION`:

1. No untested or failed credential isolation mode is ever granted (ADR-0015).
2. No layer clears an untrusted or sensitive label (ADR-0012).
3. No layer lowers the confidentiality or integrity floor (ADR-0012, ADR-0013).
4. Unknown is restrictive: no setting makes an unknown fact, reach or probe outcome count as inert.
5. A model that read the untrusted content is never the approver.
6. A component revocation is never ignored (ADR-0017).
7. No entry leaves `policy.hard_deny` or `policy.protected_paths`, and no agent identity writes any layer.
8. Ledger retention is forever; it is not a key.

## Alternatives considered

- **Layer 1 as an operand of `min` and `restrict`.** Rejected: the shipped default became a hidden ceiling. A host could not raise a ceiling above it, and a project's widen was capped by the baseline it widened.
- **`max_layer` alone keeping policy off the host.** Rejected: it is only a ceiling, so a key with `max_layer: project` could still be set at layer 2. Hence `machine_settable`.
- **A `machine` term in the policy meet.** Rejected: `policyVersion` would differ per host.
- **Snapshots keyed `(project_id, revision)`.** Rejected: operational keys differ per host, so one revision cannot name two hosts' values.
- **The `user` layer as a host file.** Rejected: a global ceiling must read the same on every host.
- **Widening by writing a looser value at `project`.** Rejected: a widen must be a typed, cited delta that `explain` shows.

## Consequences

- Every catalogue key needs all five attributes; the schema rejects a key without them.
- A loosened policy value appears only through a delta, so auditing widening is a query over `policy.widen.*`. Moving a policy key to the host, or adding a floor, needs a new version of this ADR.

## Seam or foundational

Foundational: the layer order, the five merge rules, the layer-1 rule, machine-independent policy and the floors. Each key's default is a seam set in the catalogue; the preset is a seam, `policy.preset` (default `supervised`).

## How it's enforced and tested

- Property tests over all eight layers for each merge rule, including the layer-1 fallback; a host ceiling above the default resolves to the host value; of two projects, one with a cited delta to `two_way_auto` resolves to it while the other stays `always_ask`.
- Negative tests: a policy key in a `machine` file is rejected on load; a looser `restrict` value at `stage` is rejected; a delta never beats a stricter `user` value; removing a `policy.hard_deny` entry gives `INVARIANT_FLOOR_VIOLATION`.
- Two hosts with different `machine` layers resolve one project to the same `policyHash` and to independent `revision` sequences.
- Not decided here: the canonical JSON form behind `snapshotHash` and `policyHash` (RFC 8785 is proposed), and the expiry rules of a scoped "remember this" rule in the `session` layer.
