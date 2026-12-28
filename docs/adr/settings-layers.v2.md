---
id: ADR-0025
feature: settings-layers
version: 2
status: accepted
date: 2026-12-28
repos: [factory]
supersedes: settings-layers.v1.md
superseded_by: null
related: [ADR-0009, ADR-0026, ADR-0030, ADR-0012, ADR-0016, ADR-0019]
knowledge_links: []
---

# ADR-0025: Settings resolve from eight ordered layers by one merge rule per key; defaults are only a fallback, widening is an explicit delta, and floors apply last

Source: architecture review, 2026-12.

## What changed from v1

Floor 7 gets one exact exception: the owner may let the agents of a project ask questions. The section "The one exception to floor 7" says how. Setup also records from now on which entries of `policy.hard_deny` it adds itself. Everything else is as in v1.

**Why.** Setup denies a project every tool that nothing serves yet. It denied `pipeline_ask`, the tool for a question to the owner, in the same list that holds what the owner's file forbids. The tool is served now, but no entry leaves the list, so no project from before can use it. The stored revisions don't say whether setup or a person added an entry, so no update can decide it. Only the owner can.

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
| `union_deny`           | `L1 ∪ L2 ∪ … ∪ L8`; entries are only ever added, but for the exception to floor 7            | `policy.hard_deny`, `policy.protected_paths`                                                                                         |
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
7. No entry leaves `policy.hard_deny` or `policy.protected_paths`, with the one exception below, and no agent identity writes any layer.
8. Ledger retention is forever; it is not a key.

**The one exception to floor 7.** The command `AllowAgentQuestions` takes the entry `tool:pipeline_ask` out of the `policy.hard_deny` list in the `project` layer of one project.

- **It can do nothing else.** Its input is the project, the command ID and the revision that the owner saw. It has no field for a tool, an entry or a list: the entry is a constant in the code. It is an operation of its own beside `add_protected_path`, and checks that the new list is the old one without exactly this entry. The checks of an ordinary settings write don't change. They still refuse every dropped entry, also this one (`deny_entry_dropped`), and setup still keeps every stored entry. Storage enforces the floor as well: a layer revision that lacks an entry of `policy.hard_deny` or `policy.protected_paths` that the revision before it had, or lacks the whole list, is refused. Only the transaction of this command may leave out this one entry.
- **Only the owner in person gives it, with a code from the authenticator.** It uses the procedure that a new protected path uses today: owner of the installation and of the project, a login that is no chat, a six-digit code bound to the login, the project, the command, the setup in force and the exact change, and a second check of all of it under the lock. A recovery code or a plain yes isn't enough. `approvalCode: false` in the project file doesn't change that, because it is about approving merges.
- **The origin of the entry doesn't matter for the command.** The owner decides about exactly this entry and proves who they are. That is the newest word of the only person who may write this layer.
- **The project file is a standing word, and it wins.** If the file in force names the entry, the command is refused with one sentence that gives the file and the line. The factory never edits the file for this. A file that can't be read, or that isn't the one of the last setup, is refused too, because nobody can say then what is in force.
- **Other layers stay as they are.** The command refuses and names a denial by the owner's current `user` layer or by the installed pack. A denial by the pack of the last setup isn't seen, because a snapshot names only the last contributor to a list, and that is the project. It doesn't need to be: every session enforces the denials of the pack that it loads. The project holds only a copy of the `user` layer, from its last setup. So the command reads the owner's own layer in `_instance`, and holds it unchanged until the commit. If the copy is older, the command is refused and asks for a setup first. A deny for one work type, role, stage or session stays and goes on to apply there.
- **It is accepted at any time, also while tickets are open.** A factory that starts tickets by itself is hardly ever without one, so a refusal would leave the owner no moment to decide. It holds for tickets that start afterwards. Tickets that are open keep what they started with, and the answer says so in one sentence.
- **How an open ticket is held.** A new session reads the newest project layer, so the layer alone would give the tool to an open ticket too. The command therefore stores every ticket that is open, also one that is accepted but hasn't begun, in its own transaction, each with the project layer revision that was in force before. It holds the project lock that a ticket start needs, so a ticket either is on that list or starts after the change. The session assembly withholds the tool from a ticket on the list, for a new, restarted or resumed session. A ticket never leaves the list. A new attempt after its end is a new ticket in this sense and isn't on it. The list only ever takes this one tool away: a deny that is added still counts at once for every ticket.
- **It leaves approvals and running sessions valid.** `policyVersion` says what an approval and a session's ceiling rest on. Whether an agent may ask is no part of that: an answer approves nothing. So two policies are the same if they differ only in this entry and in `pipeline_ask` among the resolved `session.tools`, which the entry takes away there. The project keeps its `policyVersion` and `policyHash`, for open and for new tickets alike. The snapshot's values and its own hash show the entry as it is. Any other difference gives a new version as before. One case remains: after an update that changed another policy value, while a ticket is open and setup still waits, the command starts from the older setup and gives a new version. An approval given since the update is then void, and the owner approves again. The entry still counts at once when it is added, because the gateway reads the newest list and not the version.
- **Its apply point is `new_items` (ADR-0009).** Taking the entry out loosens, so it is `queued` and never `applied_live`. Adding an entry still counts at once. The catalogue declares the point for this key, and the classifier tells a removal from an addition. ADR-0009 also asks for a stored diff, stored obligations and an outbox event. No change of a project's settings has them yet, and this command may commit without them: the change history says what changed, and the list of open tickets holds the boundary. Once settings changes store them, this one does too.
- **One command, one removal.** One transaction writes the layer revision, the snapshot, the list of open tickets, one row in the project's change history with the reason `owner_allowed_questions`, and the receipt. Nothing repeats it by itself.
- **A refusal changes no setting,** and leaves no row in the change history and no applied receipt. A code that was entered can be spent all the same, for example if the settings change at that moment. The rules of the authenticator stay as they are.

| What comes                                                           | What happens                                                                  |
| -------------------------------------------------------------------- | ----------------------------------------------------------------------------- |
| the same command again                                               | the first receipt, and no new code is asked for                               |
| the same command ID with other input, also another expected revision | refused as a conflict                                                         |
| a new command, the entry isn't there                                 | refused. The answer says that the project's own list doesn't forbid it        |
| a setup afterwards                                                   | the entry stays away, because setup denies only what nothing serves           |
| a later file that names the entry                                    | the entry is back. It stays, also when the file no longer names it            |
| a setup by an older release that doesn't serve the tool              | the entry is back                                                             |
| a new command after the entry came back                              | checked like the first one, with a new code. The file must not name the entry |

**The history shows a removal.** The history of `policy.hard_deny` names the removed entry, the reason, who did it, the revision and both snapshots. Today it lists only what was added.

**Setup records what it adds.** In the same transaction as a new project layer revision, setup stores which entries of `policy.hard_deny` the file named and which ones setup added because nothing serves them. So the record survives a setup that fails later. If a setup reuses the revision it found, it stores the entries that its file names, unless the newest record says the same already. A setup that only compares releases while a ticket is open stores nothing. A record is only ever added, never changed. For the time before there is none, and none is made up. The record explains an entry to the owner. It takes nothing off the list: whether a tool that is served later may use it needs a new version of this ADR.

**A draft for another project doesn't spread the entry.** A draft made from a stored project copies its deny list. It leaves out this one entry unless the file of that project names it, and says so in what it shows the owner. The new project has a list of its own, and its setup decides about it like for any new project.

**The offer is quiet.** Where the owner looks at the project's settings, on the board or in the terminal, one line says that its agents can't ask, and offers the command. It appears only if the project's release serves the tool, the project's list holds the entry, and the file, the `user` layer and the pack don't. If no authenticator is set up yet, it says that in one sentence before the owner gives the command, and how to set one up. It never counts as something that waits for the owner, and no ticket waits for it. The inbox doesn't show it: an agent that isn't given the tool isn't told of it either, so nothing shows yet that it wanted to ask. An offer in the inbox needs such a signal first.

## Alternatives considered

- **Taking the entry out with the update.** Rejected: no stored fact proves that setup added it. The file and setup were merged into one list, a file that names a held entry leaves no new revision, and only the newest file has a digest.
- **A command that takes any entry off the list.** Rejected: it would end floor 7. A name in the input is one mistake or one injected text away from another entry.
- **Serving the tool under another name.** Rejected: it gets past a deny without anyone deciding it.
- **A step-up only in projects with `approvalCode: true`.** Rejected: that switch is about merges, and a change that loosens a setting gets no easier proof than one that tightens it.
- **Refusing it while a ticket is open,** as for a new protected path. Rejected: a project that starts tickets by itself is never quiet, so the owner could practically never allow it.
- **Storing the click and applying it at the first quiet moment.** Rejected: that moment may never come in such a project, and a stored wish needs states, a place on the page and a new check of its proof. The list of open tickets is smaller and works at once.
- **Pinning the whole settings revision for an open ticket.** Rejected: a tightening must reach it at once (ADR-0009), and only this one tool needs holding.
- **Refusing it for good once a person named the entry or the command was used.** Rejected: the owner could then never let agents ask again, although nobody but the owner decides about it.

- **Layer 1 as an operand of `min` and `restrict`.** Rejected: the shipped default became a hidden ceiling. A host could not raise a ceiling above it, and a project's widen was capped by the baseline it widened.
- **`max_layer` alone keeping policy off the host.** Rejected: it is only a ceiling, so a key with `max_layer: project` could still be set at layer 2. Hence `machine_settable`.
- **A `machine` term in the policy meet.** Rejected: `policyVersion` would differ per host.
- **Snapshots keyed `(project_id, revision)`.** Rejected: operational keys differ per host, so one revision cannot name two hosts' values.
- **The `user` layer as a host file.** Rejected: a global ceiling must read the same on every host.
- **Widening by writing a looser value at `project`.** Rejected: a widen must be a typed, cited delta that `explain` shows.

## Consequences

- Every catalogue key needs all five attributes; the schema rejects a key without them.
- A loosened policy value appears only through a delta, so auditing widening is a query over `policy.widen.*`. The exception to floor 7 is no delta. It is found in the project's change history. Moving a policy key to the host, or adding a floor or an exception to one, needs a new version of this ADR.

## Seam or foundational

Foundational: the layer order, the five merge rules, the layer-1 rule, machine-independent policy and the floors. Each key's default is a seam set in the catalogue; the preset is a seam, `policy.preset` (default `supervised`).

## How it's enforced and tested

- Property tests over all eight layers for each merge rule, including the layer-1 fallback; a host ceiling above the default resolves to the host value; of two projects, one with a cited delta to `two_way_auto` resolves to it while the other stays `always_ask`.
- Negative tests: a policy key in a `machine` file is rejected on load; a looser `restrict` value at `stage` is rejected; a delta never beats a stricter `user` value; removing a `policy.hard_deny` entry gives `INVARIANT_FLOOR_VIOLATION`.
- The exception, on a real database: it removes exactly the one entry and leaves every other one. An ordinary write that drops the same entry is refused. A member, a chat login, a service, a recovery code, a missing, foreign, expired or spent code, a stale revision, an unreadable or changed file, and an entry in the file, the user layer or the pack are refused and change no setting. Each row of the table has a test. A deny that the owner adds to the `user` layer before the command, or while the code is asked for, is refused too.
- Storage refuses a layer revision that lacks a held entry or the whole list, whoever writes it.
- The removal gives `queued` obligations, an addition `applied_live`, and the diff names a tool that is added through it.
- With a ticket open, the command is accepted. A new, a restarted and a resumed session of that ticket don't get the tool, and a ticket started afterwards does. A deny added later reaches both.
- The command between the approval of a merge and the merge: the approval stays valid and the merge goes through. The same with any other policy change voids it as before. Both hold also in a project whose `session.tools` names the tool. Another tool that is added or removed there gives a new version. Snapshots of open and new tickets, taken in turn, keep one policy version. A session assembled before the command resumes with its own tools.
- A ticket start and the command at the same moment: the ticket is on the list, or it starts after the change. Never neither.
- The history gives back the removed entry with its reason, person, revision and snapshots.
- Setup's record: a file that names an entry that is already held leaves a record without a new revision. It survives a later setup without that line. An entry that setup added is on record even if that setup fails afterwards, and an unchanged retry adds no second record.
- A draft leaves the entry out only if the source's file doesn't name it.
- Two hosts with different `machine` layers resolve one project to the same `policyHash` and to independent `revision` sequences.
- Not decided here: the canonical JSON form behind `snapshotHash` and `policyHash` (RFC 8785 is proposed), and the expiry rules of a scoped "remember this" rule in the `session` layer.
