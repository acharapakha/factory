---
id: ADR-0029
feature: authorization-and-approvals
version: 1
status: superseded
date: 2026-12-22
repos: [factory]
supersedes: null
superseded_by: authorization-and-approvals.v2.md
related: [ADR-0023, ADR-0013, ADR-0012, ADR-0031, ADR-0010, ADR-0026, ADR-0030]
knowledge_links: []
---

# ADR-0029: One authorization machine per effect request, one approval over an immutable list of step scopes, and one invocation row per approval and step scope

Source: architecture review, 2026-12.

## Context

An approval must authorize exactly what the approver saw, once. A ship gate covers several steps (push, PR, merge) under one owner decision, yet each step must be consumed on its own. A step can be reauthorized after its effect vanished. The review found that one invocation column per step lost the old approval's consumed record on reauthorization, and that a lookup by the approval-wide digest collides across the steps of one gate.

## Decision

- **Owners.** Both machines are pure functions in `domain-policy`. The `gateway` drives an authorization up to `allowed` or `approval_pending`; `broker` drives the final check and stores the step's current `AuthState`; `human-desk` writes approvals. Effect steps themselves belong to ADR-0023.

**Authorization machine**, one per proposed effect step or gated tool call (`denied`, `rejected` and `consumed` are final; first matching guard wins, a row without a guard is the fallback):

| From               | Event [guard]                                                                                                 | To                                        |
| ------------------ | ------------------------------------------------------------------------------------------------------------- | ----------------------------------------- |
| `received`         | `request` [`identity_invalid_or_superseded`: bad token, stale fence or wrong project] / otherwise             | `rejected` / `identified`                 |
| `identified`       | `evaluate` [`hard_deny_or_acl_deny`] / otherwise (labels, `reach`, `shipping`, tier under the current policy) | `denied` / `evaluated`                    |
| `evaluated`        | `decide` [`no_approval_needed`]                                                                               | `allowed`                                 |
| `evaluated`        | `decide` [`deterministic_eligible`]                                                                           | `det_checking`                            |
| `evaluated`        | `decide` [`floor_no_approver`] (checked before `approval_needed`)                                             | `denied`                                  |
| `evaluated`        | `decide` [`approval_needed`] / otherwise (fails closed)                                                       | `approval_pending` / `denied`             |
| `det_checking`     | `checks_pass` / `checks_fail_reviewable` / `checks_fail_final`                                                | `allowed` / `approval_pending` / `denied` |
| `approval_pending` | `approved` [`digest_unchanged`] / otherwise                                                                   | `allowed` / `denied`                      |
| `approval_pending` | `approval_denied`, `approval_expired`, `approval_voided`                                                      | `denied`                                  |
| `allowed`          | `dispatch_requested` (runs the final check)                                                                   | `rechecking`                              |
| `rechecking`       | `final_check_allowed` / `final_check_reassessment_required` (voids any approval for the step)                 | `authorized` / `evaluated`                |
| `rechecking`       | `final_check_condition_unmet` (approval kept) / `final_check_denied`                                          | `denied`                                  |
| `authorized`       | `dispatch_ended_without_effect` (no invocation consumed)                                                      | `allowed`                                 |
| `authorized`       | `effect_observed` (step `observed` or `verified`)                                                             | `consumed`                                |

- **No transition leaves `denied` or `consumed`.** A new request is a new machine from `received`. A denial before the final check sends `authorization_denied` to the step.
- **The final check** (`FinalCheck`) runs before every dispatch attempt. Its fields are `generationValid`, `targetPreconditionsMatch`, `digestMatches`, `audienceMatches`, `conditionsSatisfied`, `revocationClear` and `approvalValid`; its result is `allowed`, `denied` or `reassessment_required`. A denial with `conditionsSatisfied` as the only false field is `final_check_condition_unmet`; any other is `final_check_denied` (ADR-0023).

**Approval machine** (`denied`, `expired`, `voided` and `consumed` are final):

| From       | Event [guard]                                                                       | To                      |
| ---------- | ----------------------------------------------------------------------------------- | ----------------------- |
| `pending`  | `approve` [`eligible_approver_with_step_up`]                                        | `approved`              |
| `pending`  | `deny`                                                                              | `denied`                |
| `pending`  | `ttl_elapsed` [`kind_action`]                                                       | `expired`               |
| `pending`  | `digest_changed`, `policy_tightened`, `revoked`, `item_cancelled`                   | `voided`                |
| `approved` | `step_consumed` [`scopes_remain`] / otherwise                                       | `approved` / `consumed` |
| `approved` | `digest_changed`, `target_changed`, `revoked`, `item_cancelled`, `policy_tightened` | `voided`                |

- **Kinds.** `action` is asked while a run waits and expires to deny after `policy.approval.action_ttl`; `release` is an `actionKind` of it. `gate` (ship, deploy) has no time transition; reminders replace expiry. An answer in a final state is `late_answer` evidence, applied to nothing.
- **One decision, an immutable list of step scopes.** `ApprovalScope.steps` is an ordered, nonempty list of `ApprovalStepScope {operationKey, stepId, action, targetRef, audience, finalRepresentationDigest, artifactRevision?, evidenceDigest, conditions[], maximumInvocations, stepScopeDigest}`; `maximumInvocations` is 1 in v1. `scopeDigest` covers the whole list; the response's `expectedDigest` must equal it.
- **`stepScopeDigest = sha256(JCS(the ApprovalStepScope entry without stepScopeDigest))`**, with JCS per RFC 8785 and absent optional fields omitted, never `null`. One shared function in `contracts` computes it; no other unit computes or redefines it.
- **Invocation rows.** `step_invocations`, unique on `(approval_id, step_scope_digest)`, writer `broker`, with `invocation_state ∈ {reserved, consumed, released}`. A row is inserted `reserved` in the `dispatch.started` transaction (a `released` row returns to `reserved`). It becomes `consumed` on `observed` or `verified`, and `released` only from `reserved` on a definite failure or an authoritative absence reached from `uncertain`. `consumed` is final: never updated or deleted.
- **Usage is a count.** An approval's usage is the number of its rows in `reserved` or `consumed`; it decides admission, so a scope with a `reserved` row cannot dispatch a second time. `scopes_remain` reads only `consumed` rows: it is true while some scope has fewer `consumed` rows than its limit. A `reserved` row can still be released, so it never finalizes the approval; with two parallel reservations, the first consumption leaves the approval `approved` and the second step can retry under it after a release. The `approvals` row keeps the limit only. A step reauthorized under a fresh approval gets a second row; the first stays, so an exhausted scope never reopens. `steps.auth_state` holds only the current authorization and points at its row. The approval-wide `scopeDigest` is never an invocation key.
- **Matching.** At dispatch, `(operationKey, stepId, action, targetRef, finalRepresentationDigest)` must match one scope. Any other step, target or digest is `denied`, audited `scope_mismatch`; a replay at the limit is `denied`. A changed target, payload or higher `reach` voids the whole approval, unconsumed scopes included. An unmet condition voids nothing.
- **Tiers.** T0 automatic and logged; T1 automatic (task-branch push, private PR, channel post); T2 an action approval (new egress domain, new MCP server, new dependency, external publish, research release); T3 owner with step-up (protected-branch merge, deploy, secrets, policy or settings change, protected paths). Tiers and floors compose by taking the stricter.
- **Approver.** `approvals.approver` is `owner`. Never a model that read the content, never the validator. Deterministic authorization follows ADR-0013.

## Alternatives considered

- **One approval per step.** Rejected: a tainted ship would need three owner decisions instead of one.
- **A usage counter on the approval row.** Rejected: it cannot tell a reservation from a consumption, and recovery could count twice.
- **One invocation state column on the step.** Rejected by the review: reauthorizing under a fresh approval overwrote the consumed record and could reopen an exhausted scope.
- **The approval-wide digest as invocation key.** Rejected: every step of a gate shares it.
- **Each unit hashing its own view of a scope.** Rejected: two encodings give two keys for one scope.
- **Time expiry for gates**, and **a content-reading model as approver.** Rejected.

## Consequences

- The first milestone keeps one owner decision per ship. A re-ship is a new operation with a new approval.
- An observed effect that later proves absent needs a fresh approval for its step, from the owner.
- Approval usage is a query over `step_invocations`, not a stored number.

## Seam or foundational

**Foundational:** both machines, the final check, step scopes, the digest rule, invocation rows and the tiers. **Seam:** `approvals.approver` (default `owner`), `policy.approval.action_ttl` and `approvals.structured_facts_model` (default `off`). Privileged widening of these keys belongs to ADR-0026.

## How it's enforced and tested

- Both machine files pass `validate` and `simulate`; every transition fires.
- Replay: a gate's `push` scope presented for `merge`, for another ref, then the same push again gives `scope_mismatch` twice, then a denial at the limit. One push only.
- Parallel reservations: a gate's two independent scopes both reserve; the first is consumed and the approval stays `approved`; the second fails definitely, is released, retries under the same approval and is consumed; only then does the approval end `consumed`. Under a rule that counted `reserved` rows for `scopes_remain`, this scenario fails.
- Crash after approval and before dispatch, and after dispatch and before the receipt: one dispatch, one consumed invocation. A definite failure gives the reservation back once.
- Reauthorization scenario: a gate binds `push` and `open_pr`; `push` is consumed, vanishes and is redone under a fresh approval. The old approval stays `approved` with its `push` row `consumed`; a `push` replay under it is `final_check_denied`; `open_pr` then ends it `consumed`. A rerun with that row dropped must fail.
- `contracts` tests the digest function against fixed JCS vectors, including entries with absent optional fields.
- **UNVERIFIED:** the scenarios model the `scopes_remain` guard, not the table. A database test of the unique key and the usage count, on real Postgres, settles it in implementation.
- **UNVERIFIED:** whether a structured-facts approver model is safe. It stays `off`; only a test showing that the content it summarizes cannot steer it would justify turning it on.
