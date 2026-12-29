---
kind: domain
name: effects
purpose: "The rules for actions on external systems: operations, steps, receipts, probes and reconciliation."
owner: core
imports: [kernel, contracts]
external: []
machines: [effect_operation, effect_step]
---

# domain-effects (domain)

Plans an operation on an external system as keyed steps, and runs each step's receipt machine: proposed, authorized, dispatching, observed, verified; denied; uncertain then reconciling, where an authoritative absence returns the step to dispatch eligibility and anything unclear goes to the owner. It exists so an external action is never silently half done or done twice.

## Boundary

- **Owns:** operations, steps, receipts, probe outcomes, logical operation keys, the dispatch and reconcile budgets, and the machine files `effect_operation` and `effect_step` with their generated tables.
- **Does not own:** authority (`policy` decides; this domain receives final-check outcomes as events and asks for authority through effects), dispatch (`broker` executes the effects), what an external system is (ports), the wire shapes (`contracts`), the clock (every instant arrives in an event or argument).
- **May import:** `kernel`, `contracts` (types only). The operation and step machines use the kernel transition helper.

## Interface

Everything is exported from `.`. Every function is pure.

```ts
// Plan
planOperation(intent: EffectIntent, prior: OperationPlan | null): Result<OperationPlan, PlanError>;
//   the same key and digest as `prior` returns `prior`; the same key with another digest is
//   `idempotency_conflict`; duplicate step keys, unknown dependencies and cycles are refused.
//   Steps come back in dependency order.
nextStep(plan: OperationPlan): StepRef | "done" | "blocked";
//   the first proposed step whose dependencies are all verified, while the operation is planned or in progress.

// Machines (Transition from kernel; an unaccepted event is `invalid_transition`, never a no-op)
stepTransition: Transition<StepState, StepEvent, EffectsEffect, "invalid_transition">;
operationTransition: Transition<OperationPlan, OperationEvent, EffectsEffect, "invalid_transition">;
applyStepEvent(plan: OperationPlan, stepKey: StepKey, event: StepEvent): Result<{ plan; effects }, ApplyError>;
//   runs the step machine, then the operation event the step's change implies
//   (first dispatch, denial, condition unmet, needs owner, owner decision, all verified). All or nothing.
//   While the operation waits for the owner (`waitingFor`: step_owner | denied | cancelled), step decisions
//   end only a step_owner wait. After the operation ends, steps in flight still record their outcome.
//   No step is dispatched unless the operation is planned or in progress.
partialState(steps: readonly PlannedStep[]): PartialState; // applied, not applied, unresolved
finalCheckEvent(check: FinalCheckFields): FinalCheckEvent;
//   exactly one of allowed, reassessment_required, condition_unmet (only conditionsSatisfied false), denied.

// Probes and budgets
classifyProbe(result: ProbeResult | ProbeFailure, declaration: Pick<EffectDeclaration, "absenceAuthoritativeAfter">, timing): ProbeOutcome;
//   for the one who knows the connector's declaration; judgedProbe is for everyone who is told the judgment.
judgedProbe(result: ProbeResult | ProbeFailure): ProbeOutcome;
absenceSettlesAt(declaration, lastDispatchAt: Instant): Instant | null; // null for `never`
mayRedispatch(plan, stepKey, result, declaration, observedAt: Instant): boolean;
//   true only for an authoritative absence on a reconciling step, while the operation is planned or in
//   progress, with attempts and the reconcile window left. False after a cancel, whatever the probe says.
DEFAULT_BUDGET; reconcileBackoffMs(missedProbes: number): number;
```

- `within_retry_budget`: fewer than 3 dispatch attempts. An attempt counts at `dispatch_started`; an attempt that ended without effect, or whose call provably never left (`call_never_left`), spends nothing.
- `within_reconcile_budget`: less than 2 h since the last dispatch.
- `within_both_budgets`: an authoritative absence returns the step to proposed only while both budgets hold; otherwise the step goes to the owner as provably not applied (`absent_past_budget`).
- A cancel is final: `item_cancelled` is accepted in every non-final operation state, and a cancelled operation waiting for the owner leaves only by abandon or compensation (`owner_resumes` is false for it).
- Possibly applied stays possibly applied: a step whose call succeeded or was ambiguous carries `applied: "unknown"` through retries, owner decisions and cancels, and is listed as unresolved; only an authoritative absence sets it back to `not_applied`. So a cancel after an ambiguous dispatch waits for the owner and never ends `refused`.
- An owner retry fails closed: it emits `request_authorization` with what the last invocation holds (`released`, `reserved` or `consumed`) and releases nothing. Unmatched probes back off from 30 s, doubling, to at most 10 min.
- Authority: a definite failure, an attempt that ended without effect, or an authoritative absence of a reserved invocation emits `release_authority`; an authoritative absence after `observed` and every owner retry emit `request_authorization`.
- A conflicting or inconclusive probe preserves the dispatch time for a later check.
  At a round boundary, an unsettled invocation returns to reconciliation and an authoritative absence releases its reservation.
  An owner can also record a proof of absence and release a reservation with `owner_abandon` and `absenceProved`.
  A matching probe can verify a merge that the approved operation previously put in the host's queue.
- `found_after_release` takes a released or denied step to the owner once its effect is there after all. The caller sends it only together with the owner's answer. `owner_abandon` with `handled: "by_hand"` keeps the effect unknown and unresolved, and marks that nobody waits for it.
- An absence is authoritative only when the probe says so, the class declares a settle time other than `never`, and that time has passed since the last dispatch. Anything else is `probe_absent_nonauth_or_unavailable` and never leads to another dispatch.

## State

Machines `effect_operation` (`planned → in_progress → complete`; `refused`, `superseded_by_route`, `needs_owner → in_progress | abandoned | compensating → compensated`) and `effect_step` (`proposed → authorized → dispatching → observed → verified`; `denied`; `uncertain → reconciling → proposed | verified | needs_owner`; `needs_owner → verified | proposed | abandoned`; `proposed | denied → needs_owner` for an effect found after its release). The files are in `machines/`; `src/machines/*.generated.ts` is generated from them by `sim gen`.

## Language

- **Operation**: one intended change in an external system, possibly several steps. _Avoid_: action, job.
- **Step**: one keyed call that changes an external system once.
- **Receipt**: the factory's record of what it knows a step did; the step machine's state.
- **Probe**: a read that checks whether a step happened.
- **Uncertain**: the factory does not know whether a step took effect.
- **Authoritative absence**: a probe result that proves the earlier request can no longer take effect; the only ground for another dispatch.
- **Partial state**: which steps were applied, which were not, and which are unresolved, listed whenever an operation stops short.
