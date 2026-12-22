---
kind: domain
name: releases
purpose: "The rules for factory releases: manifests, runtime selection, promotion, revocation and migration."
owner: core
imports: [kernel]
external: []
machines: [promotion, item_runtime_selection]
---

# domain-releases (domain)

Selects the runtime a stage runs on, tracks an item's selection through revocation and migration, decides whether an item may move to a new workflow build, and reads the state it carries there. It exists so updating the factory never strands or silently changes work in flight.

## Boundary

- **Owns:** stage-runtime selection, the item's selection lifecycle, migration rules, the item transfer format and its readers, the `promotion` and `item_runtime_selection` machine files with their generated tables.
- **Does not own:** deployment (`broker` dispatches the effects), evaluation (the `evaluation` port), persisting selections (the `promotion` feature's activities record them before returning), the item machine (`work`: the transfer carries its state without reading it), anything a replaying workflow reads directly.
- **May import:** `kernel`. Pure: no clock, randomness, I/O or locale; pointers, candidates and revocations arrive as recorded data.

## Interface

- `resolveRuntime(query: RuntimeQuery): Result<RuntimeChoice, NoRuntime>`: the first candidate (newest promotion first) of the item's cohort with compatibility evidence that the follow policy allows and that holds no revoked digest. `pinned` allows only the admitted runtime. A stable item never joins a canary; a canary item stays in its experiment. `NoRuntime.reason` is `runtime_revoked` when a set could serve the item but each such set holds a revoked digest, else `no_eligible_runtime`.
- `admitItem(): SelectionState` and `selectionTransition: Transition<SelectionState, SelectionEvent, ReleasesEffect, "invalid_transition">`, driven by the generated table. Guards are computed from the event: `substitute_available` when the event's `substitute` (from `resolveRuntime` with the revocation applied) is a runtime, `migration_authorized` when its `migration` (from `checkMigration`) is `authorized`. A revocation while a stage is active emits `fence_traversal` before anything else.
- `checkMigration(query: MigrationQuery): MigrationDisposition`: `not_needed` on the current build; `unavailable{transfer_not_accepted}` when the current build does not accept the item's transfer major; otherwise `authorized{toBuild}` only for a tested move the policy allows (`never` refuses; `ask` needs an approval for this item), else `unavailable` with the reason.
- `ItemTransfer` (major 1): the state a migration moves through continue-as-new. It never holds open runs or in-flight activities. `ACCEPTS_TRANSFER` lists the majors this build reads; `readTransfer(raw: unknown): Result<ItemTransfer, TransferRejection>` first copies each known field as bounded JSON, so the result shares nothing with its input: at most `TRANSFER_LIMITS` (nesting depth 32, 50 000 values in all, 4 096 characters per string or key; past one, `too_large` with the field and the limit), and a `__proto__`, `constructor` or `prototype` key at any depth is `malformed`. It then refuses another major (`major_not_accepted`), or a field of the wrong shape (`malformed`); a rejection names only the field, never an input value. Fields it does not know are dropped, in obligations and deadlines too; `item` and `extensions` are kept whole as JSON. It lives here rather than in `contracts` because a transfer passes only between two builds of the item workflow, and each build reads earlier majors with this domain's readers.
- The `promotion` machine has its file and generated table here; its typed code arrives with the part that builds promotion.

## State

Machines `promotion` and `item_runtime_selection` (`machines/`). The selection: `unadmitted → admitted → stage_active ⇄ between_stages → finished`; a revocation without a substitute parks in `parked_runtime_revoked` until a new eligible set is promoted; a revoked manifest without an authorized migration parks in `parked_migration_required`; `migrated` ends the selection for this build.

## Language

- **Release**: an immutable set of component versions. _Avoid_: deploy, build.
- **Manifest**: the record of exactly which release an item or stage runs on.
- **Runtime**: the set of skills, tools, image, CLI and adapter a stage traversal runs on.
- **Follow policy**: whether an item takes the newest promoted runtime at each stage or keeps the one it was admitted with.
- **Revocation**: forbidding a component everywhere, overriding pins.
- **Migration**: moving an item to a new workflow build at a stage boundary, carrying an item transfer. _Avoid_: upgrade.
- **Item transfer**: the versioned state a migration carries.
