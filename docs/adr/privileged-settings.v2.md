---
id: ADR-0026
feature: privileged-settings
version: 2
status: accepted
date: 2026-12-22
repos: [factory]
supersedes: privileged-settings.v1.md
superseded_by: null
related: [ADR-0009, ADR-0025, ADR-0015, ADR-0019, ADR-0013, ADR-0032]
knowledge_links: []
---

# ADR-0026: Citation-gated settings require a step-up and a grant tied to the write

Source: architecture review, 2026-12.

## What changed from v1

[ADR-0015 v2](credential-isolation.v2.md) records the readable-token exception for Claude, Codex and agy and requires three compensations at provisioning. The [settings catalogue](../../packages/contracts/settings/keys.yaml) still defaults `auth.allow_token_in_sandbox.{provider}` to `false`. Recording the decision does not enable the setting.

## Context

A step-up verifies a challenge for a particular write. For settings such as a readable provider token or a hosted decision model, the owner must also record the decision. The grant should reference the owner's verbatim citation without copying the text or the settings values into global storage.

## Decision

### Gate each key in the patch

The [command contract](../../packages/contracts/scripts/settings.ts) derives required references from each key's `widen_gate`. The gate applies whenever a patch touches the key, including a tightening or an allowed unset. The strongest requirement in the patch applies to the whole write.

| `widen_gate`  | Required references on `SettingsWriteCommand` |
| ------------- | --------------------------------------------- |
| `none`        | Neither reference                             |
| `t3`          | `stepUpProof`                                 |
| `t3_citation` | `stepUpProof` and `privilegedGrantRef`        |

The catalogue assigns `t3_citation` to the following keys. The generated contract expands `{provider}` into `claude`, `codex` and `agy` and keeps `policy.widen.{ruleId}` as a single map key.

- `auth.allow_token_in_sandbox.{provider}`, `decide.hosted.enabled` and `policy.approval.t2_quorum_allowed` are booleans that default to `false`.
- `approvals.structured_facts_model` defaults to `off` and also accepts `local`.
- `project.ship_gate.policy` defaults to `always_ask` and also accepts `two_way_auto`.
- `decide.ship_gate.quorum_voters` defaults to 2 and accepts integers of at least 1.
- `observability.capture_content` is a machine-layer boolean. It defaults to `false` and accepts `true` with the required proof and grant.
- `secrets.on_detect` accepts only `quarantine` as a stored value.
- `policy.widen.{ruleId}` is a project-only map of [policy deltas](../../packages/contracts/generated/types/settings/PolicyWidenDelta.ts).

### Verify the references against stored state

[Domain policy's `checkSettingsWrite`](../../packages/domain/policy/src/settings-write.ts) validates the command and context before checking the references. Missing required references make an otherwise well-formed command invalid (`invalid_command`). For a valid command the caller supplies the write digest and the stored records. The validator returns a list of violations.

- **Step-up.** The stored challenge must be in a valid `verified` state. Its ID must match `stepUpProof` and its aggregate digest must equal `writeDigest`. The time of the write must lie between the verification and the challenge's expiry (`issuedAt <= verifiedAt <= now < expiresAt`). A missing, mismatched or expired proof gives `step_up_invalid`.
- **Grant.** The stored `PrivilegedGrant` must be active. Its `grantRef` must match `privilegedGrantRef` and its `writeDigest` must match the same write. Its `keys` must include every `t3_citation` key in the patch. One grant can cover multiple keys. It must have a nonempty `citationRef`, and every non-null delta in the patch must cite that reference. A missing or mismatched grant gives `grant_invalid`.
- **Baseline.** A grant alone cannot loosen a widenable project value beyond the preset baseline. The write check requires a delta that covers that value from the supplied baseline. It also rechecks affected values when a stored delta changes or is removed.

The caller supplies the digest, so changing a value invalidates the old grant only if the caller binds the digest to the changed write. The validator checks the citation reference without resolving its text. The caller supplies the time of the write; without it every write that needs a step-up is refused. The validator has no actor or probe input.

### Admit a readable provider login separately

[Credential policy](../../packages/domain/policy/src/credentials.ts) takes resolved provider gates and probe evidence. `authModeFor` prefers an eligible injecting proxy. For native credentials it matches the provider, image digest, adapter version and native config digest. It requires a matching model-driven probe. Structural evidence from the same time or later can worsen the verdict.

| Native verdict         | Native mode                                                              |
| ---------------------- | ------------------------------------------------------------------------ |
| `isolated`             | `native_isolated`                                                        |
| `readable_compensated` | `token_in_sandbox_exception` only if the provider is in `tokenInSandbox` |
| `failed`               | No native mode, even with the exception                                  |

A complete model-driven probe must cover all seven vectors exactly once. A missing, repeated or indeterminate result fails the probe. Vector 6 must pass even under the exception.

ADR-0015 requires provisioning to enforce all three compensations on start and resume.

1. Keep other projects' and assignments' logins and session stores inaccessible. Verify vector 6 and mount only the assignment's harness home.
2. Use one provider login per runner. Serialize access to rotating logins such as Codex's `auth.json`.
3. Scan run output for the active provider token with [`scanExact`](../../packages/platform/scan/src/index.ts), including gateway payloads, transcripts, journals, messages, artifacts and pushes. Update the scanned values on refresh. Block output and open a secret incident on a match or scan failure.

The verdict checks vector 6. Neither `authModeFor` nor `checkSettingsWrite` verifies login serialization or output scanning.

## Consequences and limits

The write check and the credential check answer separate questions. A valid grant can authorize a settings change without making a provider schedulable. An inactive grant fails the next write check that needs it. The check itself cannot revoke a running session.

The broader design also calls for authenticating the owner, resolving immutable citations, checking grants when loading snapshots and imports, and rejecting privileged settings in packs in CI. These are integration requirements. The pure write check provides no enforcement on paths that do not call it.

## Verification

- [Contract tests](../../packages/contracts/tests/settings.test.ts) exercise layer restrictions and required references.
- [Write tests](../../packages/domain/policy/tests/settings-write.test.ts) exercise stored proofs, grant coverage and digests, citation mismatches and baseline changes.
- [Credential tests](../../packages/domain/policy/tests/credentials.test.ts) use synthetic evidence. Only a probe of the actual runtime can establish whether a provider needs the exception.
