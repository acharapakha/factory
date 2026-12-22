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
- **May import:** `kernel`, `contracts` (types only).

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
mayRedispatch(result, declaration, timing): boolean; // true only for an authoritative absence
DEFAULT_BUDGET; reconcileBackoffMs(missedProbes: number): number;
```

- `within_retry_budget`: fewer than 3 dispatch attempts. An attempt counts at `dispatch_started`; an attempt that ended without effect spends nothing.
- `within_reconcile_budget`: less than 2 h since the last dispatch. Unmatched probes back off from 30 s, doubling, to at most 10 min.
- Authority: a definite failure or an attempt that ended without effect emits `release_authority`; an authoritative absence after `observed` emits `request_authorization` (the invocation was consumed).
- An absence is authoritative only when the probe says so, the class declares a settle time other than `never`, and that time has passed since the last dispatch. Anything else is `probe_absent_nonauth_or_unavailable` and never leads to another dispatch.

## State

Machines `effect_operation` (`planned → in_progress → complete`; `refused`, `superseded_by_route`, `needs_owner → in_progress | abandoned | compensating → compensated`) and `effect_step` (`proposed → authorized → dispatching → observed → verified`; `denied`; `uncertain → reconciling → proposed | verified | needs_owner`; `needs_owner → verified | proposed | abandoned`). The files are in `machines/`; `src/machines/*.generated.ts` is generated from them by `sim gen`.

## Language

- **Operation**: one intended change in an external system, possibly several steps. _Avoid_: action, job.
- **Step**: one keyed call that changes an external system once.
- **Receipt**: the factory's record of what it knows a step did; the step machine's state.
- **Probe**: a read that checks whether a step happened.
- **Uncertain**: the factory does not know whether a step took effect.
- **Authoritative absence**: a probe result that proves the earlier request can no longer take effect; the only ground for another dispatch.
- **Partial state**: which steps were applied, which were not, and which are unresolved, listed whenever an operation stops short.
