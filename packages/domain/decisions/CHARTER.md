---
kind: domain
name: decisions
purpose: Pure ship-gate assessment rules and lifecycle, plus the decision backend machine.
owner: core
imports: [kernel, contracts]
external: []
entries: ["."]
machines: [gate_assessment, decision_backend]
---

# domain-decisions (domain)

Evaluates already-classified facts about a ship operation against deterministic blocking and owner-review rules, answers the three ship questions from what those facts prove, and drives the pure `gate_assessment` lifecycle. Until calibrated decision models are enabled, the machine has only `failed` and `owner_required` final states, so no change can ship automatically.

## Boundary

- **Owns:** the deterministic ship-gate rule set (`assessGate`), the three ship-question derivations (`reversibility`, `risk`, `toggle`), the `gate_assessment` machine and reducer, and the `decision_backend` machine file with its generated table.
- **Does not own:** loading facts or writing ledger entries (`feature-ship`), path or scope glob matching (`domain-policy`), holding approvals (`feature-human-desk`), dispatching external effects (`feature-broker`), or calling decision models (`ports/decision-backend` and its connectors).
- **May import:** `kernel`, `contracts`. Pure: no I/O, no Temporal, no SQL, no clock, randomness or locale.

## Interface

Entry `.` only:

- `classifyCheckFailure(head, base)` takes `CheckResult` observations of one job resolved by the host. A single or repeated failure requires the exact job to have passed on the pinned base, or never to have run there (an empty `base`). Only distinct attempts of the same workflow run count. The broker owns the wait for a rerun.
- `classifyMainFailure(merged, before)` returns `caused_here`, `broken_before`, `maybe_chance` or `unknown` for the same job across a merge.
- `assessGate(facts: GateFacts): GateFinding`: binds every source once against its exact declared shape into an independent frozen snapshot (`inputs_unbound` naming the source on any malformed, sparse, or inconsistent source; `"missing"` exists only when the source explicitly declares `"missing"`, except an observed branch with optional `headIncludesBase` absent which stays valid and ends in `O7`; unreadable paths are always derived as protected and out of scope; `deferred` CI counts only under `before_push` and `before_merge`), runs every blocking rule (`B1`–`B7`, with `B7` evaluated before `B3` in priority order) and every owner-review rule (`O1`–`O9`, including a missing review or an objection when the route requires review), records all findings that fire (first 50 subjects plus full `subjectCount`), derives the three ship questions (`reversibility`, `risk`, `toggle`) from factual findings or marks them `undetermined` (`not_judged`), and returns either `{ verdict: "failed", reasonCode, ... }` (using the first blocking rule in priority order) or `{ verdict: "owner_required", reasons, ... }` (with a non-empty deduplicated list of owner reasons). Fails closed on malformed inputs, policy-unreadable paths, self-approved or unapproved contract amendments, and invalid out-of-scope justifications.
- When the facts show that a required queue tests the head against an advanced target, B7 still checks the exact task branch expectation and permits the missing ancestry before push or merge.
- `mergeRoute(rules, choice?)` says how a change gets merged, `direct`, `queue` or `external`, and whether that fits the target branch's rules. Without a choice the rules decide. Without readable rules it claims no fit.
- `startGateAssessment(): GateAssessmentState` and `gateAssessmentTransition: Transition<GateAssessmentState, GateAssessmentEvent, GateAssessmentEffect, InvalidTransition>`: pure reducer over `gate_assessment` (`loading → ruling → failed | owner_required`, or `loading → failed` on unbound inputs). `inputs_bound` binds loaded facts once into a frozen `BoundGateFacts` snapshot held in `ruling`; `rules_applied` carries no finding and derives `blocking_finding` by evaluating that snapshot directly without re-binding; unaccepted events return `{ rejected: "invalid_transition", state, event }`.
- Exported value types: `GateFacts`, `BoundGateFacts`, `GateFinding`, `GateBranchFacts`, `BranchExpectation`, `GateCiFacts`, `GateValidationFacts`, `GateScopeFacts`, `GateSteerFacts`, `GateSteer`, `GateSteerState`, `GateContractAmendment`, `AmendmentApproverRole`, `GatePathJustification`, `MissingEvidence`, `BlockingRuleId`, `OwnerRuleId`, `GateRuleId`, `GateQuestionResult`, `GateRuleFinding`, `GateInputBinding`, `GateAssessmentState`, `GateAssessmentEvent`, `GateAssessmentEffect`, `InvalidTransition`.
- The `decision_backend` machine has its file and generated table here; its typed transition arrives with the decision loop.

## State

Machines `gate_assessment` (`loading → ruling → failed | owner_required`, `loading → failed`) and `decision_backend` in `machines/`, with transition tables generated into `src/machines/` by `sim gen`. `gate_assessment` lives inside a single activity invocation and is never persisted mid-way.

## Language

- **Gate assessment**: one deterministic evaluation of a planned ship operation, recorded as a ledger fact. _Avoid_: check, review.
- **Blocking finding**: a rule hit that prevents requesting owner approval and fails the gate immediately with a `GateReasonCode`.
- **Owner reason**: a rule hit that requires an explicit owner decision (`GateOwnerReason`) and never allows automatic shipping.
- **Justification**: an agent's recorded, non-empty reason for one exact out-of-scope repository path on the assessed head revision; it turns `out_of_scope` into `out_of_scope_justified` and never clears owner review.
- **Contract amendment**: a change to an item's contract-test list approved by the owner or an independent validator (never its own author).
