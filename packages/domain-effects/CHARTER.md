---
kind: domain
name: effects
purpose: "The rules for actions on external systems: operations, steps, receipts, probes and reconciliation."
owner: core
imports: [kernel]
external: []
entries: ["."]
machines: [effect_operation, effect_step]
---

# domain-effects (domain)

Plans an operation on an external system as keyed steps, and runs each step's receipt machine: proposed, authorized, dispatching, observed, verified; denied; uncertain then reconciling, where an authoritative absence returns the step to dispatch eligibility and anything unclear goes to the owner. It exists so an external action is never silently half done or done twice.

## Boundary

- **Owns:** operations, steps, receipts, probe outcomes, logical operation keys, stable external node identity across plan revisions, the `effect_operation` and `effect_step` machine files with their generated tables.
- **Does not own:** authority (`domain-policy` decides), dispatch (`broker` executes), what an external system is (`ports`).
- **May import:** `kernel`. Pure: no I/O, no Temporal, no SQL, no clock, randomness or locale (check C4).

## Interface

- `planOperation(intent: EffectIntent, prior: OperationPlan | null): OperationPlan`: produces keyed steps with stable step identity across plan revisions, preserving verified or in-flight receipts from a prior plan.
- `operationTransition: Transition<OperationState, OperationEvent, EffectsEffect, InvalidTransition>`: pure reducer over `effect_operation`.
- `stepTransition: Transition<StepState, StepEvent, EffectsEffect, InvalidTransition>`: pure reducer over `effect_step`.
- `classifyProbe(result: ProbeResult, authoritativeAfterMs: number, elapsedMs: number): StepEvent`: maps an external probe observation to the exact step event; only authoritative absence returns a reconciling step to `proposed`, while conflicting or non-authoritative results stay in reconciliation or escalate to `needs_owner`.
- `nextStep(plan: OperationPlan): NextStepDecision`: returns `{ kind: "dispatch", step }`, `{ kind: "reconcile", step }`, `{ kind: "done" }`, or `{ kind: "blocked", step, reason }` from the current step states.
- An event a state does not accept, or whose guards fail, returns `{ rejected: "invalid_transition", state, event }`, never a silent no-op.

## State

Machines `effect_operation` and `effect_step` (`machines/`), with their transition tables generated into `src/machines/` by `sim gen`. Nothing is stored here; the interpreting workflow holds the states.

## Language

- **Operation**: one intended change in an external system, possibly several steps. _Avoid_: action, job.
- **Step**: one keyed call that changes an external system once.
- **Receipt**: the factory's record of what it knows a step did.
- **Probe**: a read that checks whether a step happened.
- **Uncertain**: the factory does not know whether a step took effect.
