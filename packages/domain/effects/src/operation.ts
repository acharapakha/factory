// One operation's plan and its steps: the effect_operation machine as typed code, and the rules that
// compose it with the step machines.

import type { Digest, Id } from "@acharapakha/factory-contracts";
import { type Builders, err, machine, ok, type Result } from "@acharapakha/factory-contracts/kernel";
import type { EffectsEffect, OperationKey, PartialState, StepKey } from "./effects.ts";
import { type EffectOperationTransitionId, effectOperationStep } from "./machines/effect_operation.generated.ts";
import { type StepEvent, type StepState, stepTransition } from "./step.ts";

export interface PlannedStep {
  readonly stepKey: StepKey;
  /** Steps that must be verified before this one is dispatched. */
  readonly dependsOn: readonly StepKey[];
  readonly receipt: StepState;
}

interface Core {
  readonly operationKey: OperationKey;
  readonly effectClass: string;
  /** A different digest under the same key is an idempotency conflict. */
  readonly inputDigest: Digest;
  readonly onPartial: "complete_forward" | "compensate";
  /** In dependency order. */
  readonly steps: readonly PlannedStep[];
}
interface Stopped extends Core {
  readonly partial: PartialState;
}

/** An operation and its steps. Every state but planned, in_progress, complete and refused lists its partial state. */
export type OperationPlan =
  | ({ readonly tag: "planned" } & Core)
  | ({ readonly tag: "in_progress" } & Core)
  | ({ readonly tag: "complete" } & Core)
  | ({ readonly tag: "refused" } & Core)
  | ({ readonly tag: "needs_owner"; readonly waitingFor: OwnerWait } & Stopped)
  | ({ readonly tag: "superseded_by_route" } & Stopped)
  | ({ readonly tag: "abandoned"; readonly decisionRef: Id } & Stopped)
  | ({ readonly tag: "compensating"; readonly compensationKey: OperationKey } & Stopped)
  | ({ readonly tag: "compensated"; readonly compensationKey: OperationKey } & Stopped);

export type OwnerDecision = "adopt" | "retry" | "abandon";

/**
 * Why the operation waits for the owner. Only a wait for steps' own owner decisions ends when those steps
 * are decided; a denial or a cancellation needs an `owner_resolved` for the operation itself.
 */
export type OwnerWait = "step_owner" | "denied" | "cancelled";
const WAIT_RANK: Readonly<Record<OwnerWait, number>> = { step_owner: 0, denied: 1, cancelled: 2 };
const stronger = (a: OwnerWait, b: OwnerWait): OwnerWait => (WAIT_RANK[a] >= WAIT_RANK[b] ? a : b);

export type OperationEvent =
  | { readonly type: "dispatch_started" }
  | { readonly type: "all_steps_verified" }
  | { readonly type: "step_denied" }
  | { readonly type: "step_condition_unmet" }
  | { readonly type: "step_needs_owner" }
  | { readonly type: "reconciliation_resumed" }
  | { readonly type: "item_cancelled" }
  | { readonly type: "owner_resolved"; readonly decision: OwnerDecision; readonly decisionRef: Id }
  /** The compensation runs as its own operation under its own key. */
  | { readonly type: "compensate_started"; readonly compensationKey: OperationKey }
  | { readonly type: "compensation_verified" };

/**
 * Whether a step is provably not applied: no attempt may have taken effect (or an authoritative absence said so),
 * and it was never dispatched, was denied, or had every attempt rejected before any mutation.
 */
function notApplied(receipt: StepState): boolean {
  // An attempt that may have taken effect keeps the step unresolved until an authoritative probe says otherwise.
  if (receipt.applied === "unknown") return false;
  switch (receipt.tag) {
    case "proposed":
    case "authorized":
    case "denied":
      return true;
    case "needs_owner":
    case "abandoned":
      return receipt.cause === "retry_budget_spent" || receipt.cause === "absent_past_budget";
    default:
      return false;
  }
}

/** Where each step stands: verified is applied; provably not applied is not applied; anything else is unresolved. */
export function partialState(steps: readonly PlannedStep[]): PartialState {
  const applied: StepKey[] = [];
  const unapplied: StepKey[] = [];
  const unresolved: StepKey[] = [];
  for (const { stepKey, receipt } of steps) {
    if (receipt.tag === "verified") applied.push(stepKey);
    else if (notApplied(receipt)) unapplied.push(stepKey);
    else unresolved.push(stepKey);
  }
  return { applied, notApplied: unapplied, unresolved };
}

const core = ({ operationKey, effectClass, inputDigest, onPartial, steps }: Core): Core => ({
  operationKey,
  effectClass,
  inputDigest,
  onPartial,
  steps,
});
const stopped = (s: Core): Stopped => ({ ...core(s), partial: partialState(s.steps) });
const none: readonly EffectsEffect[] = [];
const toOwner = (
  s: Core,
  waitingFor: OwnerWait,
): {
  readonly state: { readonly tag: "needs_owner"; readonly waitingFor: OwnerWait } & Stopped;
  readonly effects: readonly EffectsEffect[];
} => {
  const next = stopped(s);
  return {
    state: { tag: "needs_owner", waitingFor, ...next },
    effects: [{ type: "notify_owner", operationKey: s.operationKey, partial: next.partial }],
  };
};

const guards = {
  nothing_applied: (s: OperationPlan) => {
    const { applied, unresolved } = partialState(s.steps);
    return applied.length === 0 && unresolved.length === 0;
  },
  // A cancelled operation never resumes: retry and adopt are refused; only abandon or compensation end the wait.
  owner_resumes: (s: OperationPlan, e: OperationEvent) =>
    e.type === "owner_resolved" &&
    e.decision !== "abandon" &&
    !(s.tag === "needs_owner" && s.waitingFor === "cancelled"),
  owner_abandons: (_s: OperationPlan, e: OperationEvent) => e.type === "owner_resolved" && e.decision === "abandon",
  waiting_for_step: (s: OperationPlan) =>
    s.tag === "needs_owner" &&
    ((s.waitingFor === "step_owner" && !s.steps.some(({ receipt }) => receipt.tag === "needs_owner")) ||
      (s.waitingFor === "denied" && s.steps.every(({ receipt }) => receipt.tag === "verified"))),
} as const;

const build: Builders<OperationPlan, OperationEvent, EffectsEffect, EffectOperationTransitionId> = {
  "planned.dispatch_started.in_progress": (s) => ({ state: { tag: "in_progress", ...core(s) }, effects: none }),
  "planned.step_denied.refused": (s) => ({ state: { tag: "refused", ...core(s) }, effects: none }),
  "planned.item_cancelled.refused": (s) => ({ state: { tag: "refused", ...core(s) }, effects: none }),
  // The pack's route decides; no owner step.
  "planned.step_condition_unmet.superseded_by_route": (s) => ({
    state: { tag: "superseded_by_route", ...stopped(s) },
    effects: none,
  }),
  "in_progress.all_steps_verified.complete": (s) => ({ state: { tag: "complete", ...core(s) }, effects: none }),
  "in_progress.step_denied.refused": (s) => ({ state: { tag: "refused", ...core(s) }, effects: none }),
  "in_progress.step_denied.needs_owner": (s) => toOwner(s, "denied"),
  "in_progress.step_needs_owner.needs_owner": (s) => toOwner(s, "step_owner"),
  "in_progress.item_cancelled.refused": (s) => ({
    state: { tag: "refused", ...core(s) },
    effects: [{ type: "stop_dispatching", operationKey: s.operationKey }],
  }),
  "in_progress.item_cancelled.needs_owner": (s) => {
    const owner = toOwner(s, "cancelled");
    return {
      state: owner.state,
      effects: [{ type: "stop_dispatching", operationKey: s.operationKey }, ...owner.effects],
    };
  },
  "in_progress.step_condition_unmet.superseded_by_route": (s) => ({
    state: { tag: "superseded_by_route", ...stopped(s) },
    effects: none,
  }),
  "needs_owner.owner_resolved.in_progress": (s) => ({ state: { tag: "in_progress", ...core(s) }, effects: none }),
  "needs_owner.reconciliation_resumed.in_progress": (s) => ({
    state: { tag: "in_progress", ...core(s) },
    effects: none,
  }),
  "needs_owner.owner_resolved.abandoned": (s, e) => ({
    state: { tag: "abandoned", decisionRef: e.decisionRef, ...stopped(s) },
    effects: none,
  }),
  "needs_owner.compensate_started.compensating": (s, e) => ({
    state: { tag: "compensating", compensationKey: e.compensationKey, ...stopped(s) },
    effects: none,
  }),
  // Cancelled while the owner decides: the wait becomes one that only abandon or compensation can end.
  "needs_owner.item_cancelled.needs_owner": (s) => {
    const owner = toOwner(s, "cancelled");
    return {
      state: owner.state,
      effects: [{ type: "stop_dispatching", operationKey: s.operationKey }, ...owner.effects],
    };
  },
  // The compensation runs on as its own operation; this one dispatches nothing more.
  "compensating.item_cancelled.compensating": (s) => ({
    state: s,
    effects: [{ type: "stop_dispatching", operationKey: s.operationKey }],
  }),
  "compensating.compensation_verified.compensated": (s) => ({ state: { ...s, tag: "compensated" }, effects: none }),
};

/** The effect_operation machine. An event the state does not accept is `invalid_transition`. */
export const operationTransition = machine(effectOperationStep, guards, build);

// Planning

export interface EffectIntent {
  readonly operationKey: OperationKey;
  readonly effectClass: string;
  readonly inputDigest: Digest;
  readonly onPartial: "complete_forward" | "compensate";
  /** A single effect is a plan of one. */
  readonly steps: readonly { readonly stepKey: StepKey; readonly dependsOn: readonly StepKey[] }[];
}

export interface PlanError {
  readonly problem: "idempotency_conflict" | "no_steps" | "duplicate_step" | "unknown_dependency" | "dependency_cycle";
  /** The steps the problem is about; empty for an operation-wide problem. */
  readonly stepKeys: readonly StepKey[];
}

/**
 * The plan for `intent`, with every step proposed, in dependency order (ties keep the intent's order).
 * The same key and digest as `prior` returns `prior` unchanged, so a replanned operation keeps its receipts.
 */
export function planOperation(intent: EffectIntent, prior: OperationPlan | null): Result<OperationPlan, PlanError> {
  if (prior !== null && prior.operationKey === intent.operationKey) {
    return prior.inputDigest === intent.inputDigest
      ? ok(prior)
      : err({ problem: "idempotency_conflict", stepKeys: [] });
  }
  if (intent.steps.length === 0) return err({ problem: "no_steps", stepKeys: [] });
  const keys = intent.steps.map((step) => step.stepKey);
  const duplicates = keys.filter((key, index) => keys.indexOf(key) !== index);
  if (duplicates.length > 0) return err({ problem: "duplicate_step", stepKeys: [...new Set(duplicates)] });
  const unknown = intent.steps.filter((step) => step.dependsOn.some((dep) => !keys.includes(dep)));
  if (unknown.length > 0) return err({ problem: "unknown_dependency", stepKeys: unknown.map((step) => step.stepKey) });

  const ordered: PlannedStep[] = [];
  const placed = new Set<StepKey>();
  let rest = [...intent.steps];
  while (rest.length > 0) {
    const ready = rest.filter((step) => step.dependsOn.every((dep) => placed.has(dep)));
    if (ready.length === 0) return err({ problem: "dependency_cycle", stepKeys: rest.map((step) => step.stepKey) });
    for (const step of ready) {
      ordered.push({
        stepKey: step.stepKey,
        dependsOn: [...step.dependsOn],
        receipt: { tag: "proposed", stepKey: step.stepKey, attempts: 0, applied: "not_applied" },
      });
      placed.add(step.stepKey);
    }
    rest = rest.filter((step) => !placed.has(step.stepKey));
  }
  const { operationKey, effectClass, inputDigest, onPartial } = intent;
  return ok({ tag: "planned", operationKey, effectClass, inputDigest, onPartial, steps: ordered });
}

export interface StepRef {
  readonly stepKey: StepKey;
}

const unverified = (plan: OperationPlan, step: PlannedStep): StepKey[] =>
  step.dependsOn.filter((dep) => plan.steps.find((s) => s.stepKey === dep)?.receipt.tag !== "verified");

/**
 * The step to take to its final check next: the first proposed step whose dependencies are all verified,
 * while the operation is planned or in progress. `done` once the operation is complete; otherwise `blocked`.
 */
export function nextStep(plan: OperationPlan): StepRef | "done" | "blocked" {
  if (plan.tag === "complete") return "done";
  if (plan.tag !== "planned" && plan.tag !== "in_progress") return "blocked";
  const step = plan.steps.find((s) => s.receipt.tag === "proposed" && unverified(plan, s).length === 0);
  return step === undefined ? "blocked" : { stepKey: step.stepKey };
}

// Composition

export type ApplyError =
  | {
      readonly rejected: "invalid_transition";
      readonly machine: "effect_step" | "effect_operation";
      readonly state: string;
      readonly event: string;
    }
  | { readonly rejected: "unknown_step"; readonly stepKey: StepKey }
  | { readonly rejected: "dependencies_not_verified"; readonly stepKey: StepKey; readonly pending: readonly StepKey[] };

type Applied = { readonly plan: OperationPlan; readonly effects: readonly EffectsEffect[] };

const OWNER_DECISION = { owner_adopt: "adopt", owner_retry: "retry", owner_abandon: "abandon" } as const;

/** The operation event a step's change implies while the operation is planned or in progress, if any. */
function implied(plan: OperationPlan, event: StepEvent, next: StepState): OperationEvent | null {
  if (event.type === "dispatch_started") return plan.tag === "planned" ? { type: "dispatch_started" } : null;
  if (next.tag === "denied") return { type: next.cause === "condition_unmet" ? "step_condition_unmet" : "step_denied" };
  if (next.tag === "needs_owner") return { type: "step_needs_owner" };
  return null;
}

/**
 * While the operation waits for the owner, a step's change updates the listed partial state. A new denial
 * or owner wait is reported to the owner (a denial makes the wait one the steps alone cannot end); an owner
 * decision on a step resolves the operation only when it waits for its steps' owner decisions, and, unless
 * it abandons, only once no step still waits.
 */
function whileWaiting(
  plan: { readonly tag: "needs_owner"; readonly waitingFor: OwnerWait } & Stopped,
  event: StepEvent,
  next: StepState,
  steps: readonly PlannedStep[],
): {
  readonly plan: OperationPlan;
  readonly effects: readonly EffectsEffect[];
  readonly resolve: OperationEvent | null;
} {
  const waitingFor = next.tag === "denied" ? stronger(plan.waitingFor, "denied") : plan.waitingFor;
  const updated = { ...plan, steps, waitingFor, partial: partialState(steps) };
  if (next.tag === "denied" || next.tag === "needs_owner") {
    const notify: EffectsEffect = { type: "notify_owner", operationKey: plan.operationKey, partial: updated.partial };
    return { plan: updated, effects: [notify], resolve: null };
  }
  if (
    (event.type === "round_reconcile" ||
      event.type === "round_absence_proved" ||
      event.type === "queued_merge_verified") &&
    guards.waiting_for_step(updated)
  )
    return { plan: updated, effects: none, resolve: { type: "reconciliation_resumed" } };
  if (event.type !== "owner_adopt" && event.type !== "owner_retry" && event.type !== "owner_abandon")
    return { plan: updated, effects: none, resolve: null };
  const decision = OWNER_DECISION[event.type];
  const stillWaiting = steps.some((s) => s.receipt.tag === "needs_owner");
  const resolves = waitingFor === "step_owner" && (decision === "abandon" || !stillWaiting);
  return {
    plan: updated,
    effects: none,
    resolve: resolves ? { type: "owner_resolved", decision, decisionRef: event.decisionRef } : null,
  };
}

/**
 * Applies `event` to one step, then what the change means for the operation:
 * - planned or in progress: the first dispatch starts it, a denial refuses, reroutes or stops it, a step that
 *   needs the owner stops it, and the last verified step completes it;
 * - waiting for the owner: see `whileWaiting`; no step is dispatched;
 * - final or compensating: steps still in flight keep recording what they learn (the partial state stays
 *   exact), but no step is dispatched.
 * All or nothing: any rejection leaves the plan unchanged.
 */
export function applyStepEvent(plan: OperationPlan, stepKey: StepKey, event: StepEvent): Result<Applied, ApplyError> {
  const step = plan.steps.find((s) => s.stepKey === stepKey);
  if (step === undefined) return err({ rejected: "unknown_step", stepKey });
  const refuse = (
    machine: "effect_step" | "effect_operation",
    state: string,
    type: string,
  ): Result<Applied, ApplyError> => err({ rejected: "invalid_transition", machine, state, event: type });
  const active = plan.tag === "planned" || plan.tag === "in_progress";
  if (event.type === "dispatch_started") {
    if (!active) return refuse("effect_operation", plan.tag, event.type);
    const pending = unverified(plan, step);
    if (pending.length > 0) return err({ rejected: "dependencies_not_verified", stepKey, pending });
  }

  const moved = stepTransition(step.receipt, event);
  if (!moved.ok) return refuse("effect_step", step.receipt.tag, event.type);
  const steps = plan.steps.map((s) => (s.stepKey === stepKey ? { ...s, receipt: moved.value.state } : s));
  const effects: EffectsEffect[] = [...moved.value.effects];

  let next: OperationPlan;
  let opEvent: OperationEvent | null = null;
  if (active) {
    next = { ...plan, steps };
    opEvent = implied(plan, event, moved.value.state);
  } else if (plan.tag === "needs_owner") {
    const waiting = whileWaiting(plan, event, moved.value.state, steps);
    next = waiting.plan;
    effects.push(...waiting.effects);
    opEvent = waiting.resolve;
  } else {
    next = "partial" in plan ? { ...plan, steps, partial: partialState(steps) } : { ...plan, steps };
  }
  if (opEvent !== null) {
    const op = operationTransition(next, opEvent);
    if (!op.ok) return refuse("effect_operation", next.tag, opEvent.type);
    next = op.value.state;
    effects.push(...op.value.effects);
  }
  if (next.tag === "in_progress" && next.steps.every((s) => s.receipt.tag === "verified")) {
    const done = operationTransition(next, { type: "all_steps_verified" });
    if (!done.ok) return refuse("effect_operation", next.tag, "all_steps_verified");
    next = done.value.state;
  }
  return ok({ plan: next, effects });
}
