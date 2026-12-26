---
id: ADR-0036
feature: ship-gate
version: 1
status: superseded
date: 2026-12-22
repos: [factory]
supersedes: null
superseded_by: ship-gate.v2.md
related: [ADR-0001, ADR-0010, ADR-0012, ADR-0023, ADR-0029, ADR-0031, ADR-0032]
knowledge_links: []
---

# ADR-0036: Deterministic ship-gate assessment with self-loaded evidence, inline non-expiring T3 approval scopes, and no automatic merge before model calibration

Source: architecture design, 2026-12.

## Context

Every shippable change must pass a ship gate before merging to a protected branch. The gate judges three questions — reversibility (one-way or two-way door), risk, and feature toggling — alongside policy, taint labels (ADR-0012), protected paths, declared scope, contract tests, owner steers, and CI results, then either fails, asks the project owner for approval, or (once decision models are selected and calibrated) allows an automatic merge under explicit project settings.

Several failure modes must be ruled out by construction:

- Before a decision model is chosen and calibrated, any automatic-merge state or uncalibrated model advice could cause an unauthorized merge or mislead the approver.
- If the calling workflow supplied labels, scope reports, or validation references in the gate input, a stale or omitted reference could bypass taint or scope checks.
- If an agent's justification for an out-of-scope file cleared the violation silently, an agent could authorize its own scope expansion once automatic shipping is enabled.
- Merging an approved revision requires an immutable `AcceptedRevision` record that preserves monotonic labels across repository ancestry (ADR-0012).

## Decision

Foundational, with calibrated model evaluation behind the `DecisionBackend` port as a later seam.

1. **The gate assesses and never acts; it loads every fact itself.** `gate.assess.v1` accepts only `{ gateKind, scope, operationKey, previousApprovalId? }`. Inside one project-scoped read-only transaction, `feature-ship` loads the planned ship operation and its broker-recorded `StepScopeFacts`, the mirror-derived `ChangeSummary` (computed with rename detection off so renames appear as both a deletion and an addition), committed stage outputs (`validation_contract`, `change_set`, `validation_report`), steer states, and the active policy snapshot. Missing or inconsistent binding facts fail closed as `inputs_unbound`.
2. **No `passed` state and no model call before calibration.** In its initial milestone, `gate_assessment` has only four states (`loading → ruling → failed | owner_required`, plus `loading → failed` on unbound inputs). Even when `project.ship_gate.policy` is `two_way_auto`, the gate asks the owner with `auto_ship_unavailable`. The three ship questions (`reversibility`, `risk`, `toggle`) report `one_way` or `high` only when deterministic path rules prove them, and `undetermined` (`basis: "not_judged"`) otherwise — never assuming absence of risk.
3. **Complete rule evaluation with deterministic priority and full owner reasons.** Pure `assessGate` in `domain-decisions` runs every blocking rule (`B1`–`B7`, evaluating `head_moved` before `ci_failed`) and every owner-review rule (`O1`–`O8`), recording every finding that fired. Any blocking finding yields `failed` with the first blocking rule's `GateReasonCode`; otherwise `owner_required` returns the complete deduplicated set of `GateOwnerReason`s and an inline `T3`, non-expiring `gate` `ApprovalScope` covering all planned steps in order (ADR-0029, ADR-0031).
4. **Agent claims never clear human or independent oversight.**
   - An agent justification for an out-of-scope file must match the exact normalized repository path (never a glob, folder, or unreadable path), carry a non-empty reason, and match the assessed head revision. It lifts `out_of_scope` (`B6`) into `out_of_scope_justified` (`O8`), which always requires the owner.
   - Changing a contract test fails with `contract_unamended` (`B5`) unless covered by an amendment approved by the owner or an independent validator other than the amendment's author.
   - Protected and one-way path lists use widening `matchProtected`, while declared scope uses exact, narrow `outsideScope` in `domain-policy`, so unreadable paths and unsupported globs fail closed in both directions.
5. **Committed assessment ledger entry and accepted-revision recording.** `gate.assess.v1` appends the full `GateAssessment` as a `gate_assessed` ledger fact (ADR-0032) and returns only after commit. After the ship operation completes, `gate.recordAccepted.v1` writes an `AcceptedRevision` joining parent snapshot labels with the approved change-set labels (or marking both `untrusted` and `sensitive` when parent ancestry is unrecorded).
6. **Withdrawable approvals before first step reservation.** An owner may withdraw an unused `approved` ship approval without step-up under the approval's row lock (shared with broker reservation); before any step starts, a void or withdrawal re-enters assessment carrying `previousApprovalId`.

## Alternatives considered

- **Include `passed` in the initial machine and rely on `always_ask` as the default setting.** Rejected: a misconfigured setting or rule bug could merge code before any judge exists or is calibrated.
- **Show advisory uncalibrated model answers on the owner's card.** Rejected: uncalibrated probabilities beside an approval prompt invite unwarranted trust.
- **Caller-supplied evidence references and labels in `GateAssessmentInput`, or returning an approval-scope reference instead of inline `ApprovalScope`.** Rejected: caller-supplied facts allow omission bugs across a trust boundary, and an out-of-line scope reference adds an extra round-trip before `approval.request.v1`.
- **Single owner reason or silent clearing of justified out-of-scope files.** Rejected: a single reason hides concurrent risks (for example taint plus a protected path), and silent justification clearing would let agents self-approve scope expansion under `two_way_auto`.
- **Reading the code host directly from `feature-ship`.** Rejected: violates the port boundary; `feature-broker` already resolves targets, audiences, and live branch/CI facts when planning the operation.

## Consequences

- Every shippable change — including documentation and ADR edits — requires an explicit `T3` owner decision over an immutable digest-bound `ApprovalScope` until calibrated decision models and the `passed` transition are added.
- Re-assessing after a voided or withdrawn approval produces a distinct `assessmentId` and `approvalId` because `previousApprovalId` participates in `inputDigest`.
- `packages/domain/decisions/**` joins `packages/domain/policy/**` (and `packages/features/ship/**` when added) in C10 protected paths requiring owner review.

## Enforcement and tests

- `packages/contracts` schema validators, cross-field rules (`gate-scope`, `gate-approval-bound`, `gate-question-answer`, `gate-verdict-findings`, `accepted-revision-labels`, `merge-step-bound`), and `approvalScopeDigest` vectors enforce wire invariants.
- `packages/domain/decisions` unit and property tests prove every rule `B1`–`B7` and `O1`–`O8`, priority order, fail-closed handling of unreadable paths and self-approved amendments, that no input produces `passed`, and that justifications never improve a verdict past `owner_required` with `O8`.
- `pnpm run boundaries` enforces domain purity (C4), import isolation (C3), and C10 `CODEOWNERS` coverage; `pnpm run sim:check` validates `gate_assessment` and `decision_backend` against their generated tables.
