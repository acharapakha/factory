import { expect } from "bun:test";
import type { Instant } from "@acharapakha/factory-contracts/kernel";
import {
  applyStepEvent,
  type EffectsEffect,
  type OperationPlan,
  planOperation,
  type StepEvent,
  type StepState,
  stepTransition,
} from "@acharapakha/factory-domain/effects";

/** Kernel instants are branded; in production they come from the workflow clock or a contract reader. */
export const instant = (ms: number): Instant => ms as Instant;

export const T0 = instant(1_000_000);
export const MINUTE = 60_000;
export const HOUR = 3_600_000;

export const DIGEST = `sha256:${"a".repeat(64)}` as const;
export const OTHER_DIGEST = `sha256:${"b".repeat(64)}` as const;

/** A plan built through the entry, steps listed as [key, dependsOn]. */
export function plan(operationKey: string, steps: readonly (readonly [string, readonly string[]])[]): OperationPlan {
  const result = planOperation(
    {
      operationKey,
      effectClass: "git_push",
      inputDigest: DIGEST,
      onPartial: "complete_forward",
      steps: steps.map(([stepKey, dependsOn]) => ({ stepKey, dependsOn })),
    },
    null,
  );
  if (!result.ok) expect.unreachable(JSON.stringify(result));
  return result.value;
}

/** Applies each [stepKey, event] in order; every one must be accepted. Returns the plan and all effects. */
export function drive(
  start: OperationPlan,
  events: readonly (readonly [string, StepEvent])[],
): { plan: OperationPlan; effects: EffectsEffect[] } {
  let current = start;
  const effects: EffectsEffect[] = [];
  for (const [stepKey, event] of events) {
    const next = applyStepEvent(current, stepKey, event);
    if (!next.ok) expect.unreachable(`${stepKey} ${event.type}: ${JSON.stringify(next)}`);
    current = next.value.plan;
    effects.push(...next.value.effects);
  }
  return { plan: current, effects };
}

/** Runs one step machine through `events`; every one must be accepted. */
export function step(start: StepState, events: readonly StepEvent[]): { state: StepState; effects: EffectsEffect[] } {
  let state = start;
  const effects: EffectsEffect[] = [];
  for (const event of events) {
    const next = stepTransition(state, event);
    if (!next.ok) expect.unreachable(`${state.tag} ${event.type}`);
    state = next.value.state;
    effects.push(...next.value.effects);
  }
  return { state, effects };
}

export const receipt = (p: OperationPlan, stepKey: string): string | undefined =>
  p.steps.find((s) => s.stepKey === stepKey)?.receipt.tag;

/** The events of one clean dispatch: final check, dispatch, call succeeded, probe matches. */
export const shipped = (stepKey: string, at: Instant): (readonly [string, StepEvent])[] => [
  [stepKey, { type: "final_check_allowed" }],
  [stepKey, { type: "dispatch_started", at }],
  [stepKey, { type: "call_succeeded" }],
  [stepKey, { type: "probe_present_matching" }],
];
