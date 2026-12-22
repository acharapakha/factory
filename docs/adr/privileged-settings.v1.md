---
id: ADR-0026
feature: privileged-settings
version: 1
status: superseded
date: 2026-12-22
repos: [factory]
supersedes: null
superseded_by: privileged-settings.v2.md
related: [ADR-0009, ADR-0025, ADR-0015, ADR-0019, ADR-0013, ADR-0032]
knowledge_links: []
---

# ADR-0026: A privileged setting is widened only by a T3 step-up plus a content-free grant tied to the owner's verbatim citation, checked on write, on every load, and in CI

Source: architecture review, 2026-12.

## Context

Some keys change the factory's security posture when widened: a readable token in the sandbox, a hosted decision model, a widened policy preset, an automatic ship gate. A step-up proves the owner is present. It does not record why the owner chose this. Settings can also arrive outside the API: a `user.yaml` import, an edited host file, a checked-in pack. Each path must be unable to enable such a key without the owner's own words on record. Global tables must stay content-free (ADR-0019).

## Decision

**One gate per key.** Every key declares `widen_gate`. The gate is a lookup on the key, never a key-name prefix (ADR-0009).

| `widen_gate`  | A write that touches the key needs                                                                  |
| ------------- | --------------------------------------------------------------------------------------------------- |
| `none`        | an owner write; no step-up                                                                          |
| `t3`          | a fresh T3 step-up proof (`stepUpProof`)                                                            |
| `t3_citation` | the step-up, plus `privilegedGrantRef` to a matching `privileged_grants` row and its owner citation |

The step-up and grant check run in `awaiting_step_up` of ADR-0009's revision machine; failure is `STEP_UP_OR_CITATION_REQUIRED`.

**`t3_citation` keys in v1.** `auth.allow_token_in_sandbox.<provider>`, `decide.hosted.enabled`, `policy.widen.<ruleId>`, `approvals.structured_facts_model`, `policy.approval.t2_quorum_allowed`, `project.ship_gate.policy` (to `two_way_auto`), `decide.ship_gate.quorum_voters` (below 2), `observability.capture_content` and `secrets.on_detect`. Each is off or at its strict value by default; the last two accept no widening value in v1.

**Citation and grant.**

- The owner's words are stored verbatim in `citations` (`kind = owner_verbatim`, insert-only). Only `human-desk` inserts one, from an authenticated owner channel. A project key's citation lives in the project's tenant; a `user` or `machine` key's citation lives in `_instance`.
- On the step-up, `human-desk` inserts a global row: `privileged_grants(grant_id, citation_ref, key, value_digest, step_up_ref, granted_at, revokes_grant_id)`. It holds IDs and a digest of the canonical target value, never the value or the text. It is insert-only; a revocation is a new row naming `revokes_grant_id`.
- `PolicyWidenDelta {widen: true, targetKey, fromBaseline, toValue, reason, citationRef, expiresAt?}` is the typed form of a preset widen. It never overrides a stricter `user` value or a floor (ADR-0025).

**Three checkpoints.**

1. **Write gate** (`settings` feature). A `t3_citation` write is accepted only when `actor.kind` is `human` with a fresh step-up, and the grant row matches the exact key and `value_digest`, has a valid `step_up_ref`, and its citation resolves to an immutable owner citation. `auth.allow_token_in_sandbox.<provider>` also needs a ledgered exception, a probe outcome of `readable_compensated` (never `failed`), and its five compensations verified active (ADR-0015).
2. **Pure validator** (`domain-settings.validatePrivilegedKeys`). It runs on every write and on every snapshot load, imports and mirrored host files included. A widened `t3_citation` key with no matching grant fails closed with `PRIVILEGED_KEY_UNCITED`: the key stays at its restrictive default and a security alert is raised.
3. **CI.** Pack definitions and checked-in config are linted; any privileged key there fails the build.

A widened privileged key changes no other rule. A hosted `decide` call still passes the broker's `reach` check (ADR-0013).

## Alternatives considered

- **Step-up alone.** Rejected: it proves presence, not intent, and leaves no trail to the owner's words.
- **The citation text in the global grant row.** Rejected: global tables are content-free; the row keeps a ref and a digest.
- **Checking only at write time.** Rejected: an imported `user.yaml` or an edited host file never passes the API. The loader checks every load.
- **Routing by prefix (`policy.*`), or a per-value gate on one key.** Rejected in ADR-0009.
- **Letting a pack ship a privileged value.** Rejected: a release would then widen every project without an owner decision.

## Consequences

- Only the owner, on an authenticated channel, can widen a privileged key. No agent and no file edit can.
- A grant is bound to one key and one value. A different value needs a new grant and citation.
- A revoked grant no longer matches, so the next write or snapshot load of that key fails closed. The design states no trigger that reloads a live snapshot on revocation; until one is added, revocation takes effect at the next load.
- Global tables gain no text column; the registry check of ADR-0019 covers `privileged_grants`.

## Seam or foundational

Foundational: the grant-plus-citation rule, the three checkpoints and the content-free grant. Which gate each key carries is a seam, set per key in the catalogue (`widen_gate`); every privileged key defaults to off or its strict value.

## How it's enforced and tested

- Negative tests:
  - a `t3_citation` write with a step-up but no grant returns `STEP_UP_OR_CITATION_REQUIRED`;
  - a grant whose `value_digest` names another value is rejected;
  - an imported `user.yaml` that sets `decide.hosted.enabled: true` without a grant loads as `false` with `PRIVILEGED_KEY_UNCITED` and an alert;
  - a pack that sets a privileged key fails CI;
  - an agent token writing any layer returns `FORBIDDEN_AGENT_CONFIG_WRITE`.
- The hosted decision connector refuses to initialize without a verified grant.
- `auth.allow_token_in_sandbox.<provider>` without `readable_compensated`, or with a compensation missing, fails closed.
- A cited `policy.widen.<ruleId>` succeeds yet loses to a stricter `user` value.
- **UNVERIFIED:** whether any provider needs the readable-token exception at all. Settled by the credential probe of ADR-0015.
- **UNVERIFIED:** `approvals.structured_facts_model: local`. It stays `off`; settled only by an owner-cited decision after its own verification.
- Not decided here: step-up on a headless host, and the canonical JSON form behind `value_digest` (RFC 8785 is proposed).
