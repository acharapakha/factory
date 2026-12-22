import type { OperationState } from "./operation.ts";
import type { StepState } from "./step.ts";

export interface EffectStepSpec {
  readonly stepKey: string;
  readonly kind: string;
  readonly target: string;
  readonly maxRetries?: number;
  readonly maxReconciles?: number;
}

export interface EffectIntent {
  readonly operationKey: string;
  readonly steps: readonly EffectStepSpec[];
}

export interface PlannedStep {
  readonly stepKey: string;
  readonly kind: string;
  readonly target: string;
  readonly state: StepState;
}

export interface OperationPlan {
  readonly operationKey: string;
  readonly operation: OperationState;
  readonly steps: readonly PlannedStep[];
}

export type NextStepDecision =
  | { readonly kind: "dispatch"; readonly step: PlannedStep }
  | { readonly kind: "reconcile"; readonly step: PlannedStep }
  | { readonly kind: "done" }
  | { readonly kind: "blocked"; readonly step: PlannedStep; readonly reason: string };

const DEFAULT_MAX_RETRIES = 2;
const DEFAULT_MAX_RECONCILES = 2;

/**
 * Plans an operation as keyed steps. When a prior plan is supplied, any step with the same
 * stable stepKey preserves its existing receipt state so a plan revision never duplicates
 * an already-applied or in-flight external step.
 */
export function planOperation(intent: EffectIntent, prior: OperationPlan | null): OperationPlan {
  const existing = new Map<string, PlannedStep>();
  if (prior !== null) {
    for (const step of prior.steps) existing.set(step.stepKey, step);
  }
  const steps: PlannedStep[] = intent.steps.map((spec) => {
    const prev = existing.get(spec.stepKey);
    if (prev !== undefined) {
      return {
        stepKey: spec.stepKey,
        kind: spec.kind,
        target: spec.target,
        state: prev.state,
      };
    }
    return {
      stepKey: spec.stepKey,
      kind: spec.kind,
      target: spec.target,
      state: {
        tag: "proposed",
        stepKey: spec.stepKey,
        retries: 0,
        maxRetries: spec.maxRetries ?? DEFAULT_MAX_RETRIES,
        reconciles: 0,
        maxReconciles: spec.maxReconciles ?? DEFAULT_MAX_RECONCILES,
      },
    };
  });
  return {
    operationKey: intent.operationKey,
    operation: prior === null ? { tag: "planned", operationKey: intent.operationKey } : prior.operation,
    steps,
  };
}

/**
 * Picks the next step the workflow should act on:
 * - any step in needs_owner, denied or abandoned blocks the operation;
 * - any step in dispatching, observed, uncertain or reconciling must be probed/reconciled first;
 * - otherwise the first proposed or authorized step is ready to dispatch;
 * - if every step is verified, the operation is done.
 */
export function nextStep(plan: OperationPlan): NextStepDecision {
  for (const step of plan.steps) {
    if (step.state.tag === "needs_owner" || step.state.tag === "denied" || step.state.tag === "abandoned") {
      return { kind: "blocked", step, reason: step.state.reason };
    }
  }
  for (const step of plan.steps) {
    if (
      step.state.tag === "dispatching" ||
      step.state.tag === "observed" ||
      step.state.tag === "uncertain" ||
      step.state.tag === "reconciling"
    ) {
      return { kind: "reconcile", step };
    }
  }
  for (const step of plan.steps) {
    if (step.state.tag === "proposed" || step.state.tag === "authorized") {
      return { kind: "dispatch", step };
    }
  }
  return { kind: "done" };
}
