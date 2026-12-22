import {
  type AssessmentOutcome,
  type CheckInGateSignal,
  type CheckInTrigger,
  type CheckInTurnClosedSignal,
  type Id,
  type Instant,
  type LogicalTurn,
  validateAssessmentOutcome,
  validateCheckInGateSignal,
  validateCheckInTrigger,
  validateCheckInTurnClosedSignal,
  validateInstant,
  validateLogicalTurn,
} from "@acharapakha/factory-contracts";
import {
  type Builders,
  type EachType,
  type InvalidTransition,
  machine,
  type Transition,
} from "@acharapakha/factory-contracts/kernel";
import { type CheckInScope, checkInGateEffect, isCheckInScope, type WorkEffect } from "./effects.ts";
import {
  type CheckInTriggerGuard,
  type CheckInTriggerTransitionId,
  checkInTriggerStep,
} from "./machines/check_in_trigger.generated.ts";

interface Gate {
  readonly gate: CheckInScope;
  readonly trigger: CheckInTrigger;
}

export type CheckInTriggerState =
  | (Gate & { readonly tag: "due" })
  | (Gate & { readonly tag: "collecting"; readonly logicalTurn: LogicalTurn; readonly collectUntil: Instant })
  | (Gate & { readonly tag: "ready" })
  | (Gate & { readonly tag: "assessed"; readonly outcome: AssessmentOutcome })
  | (Gate & { readonly tag: "cancelled" });

export type CheckInTriggerEvent =
  | {
      readonly type: "offered";
      readonly offer: Extract<CheckInGateSignal, { variant: "offer" }>;
      /** The host has designated an eligible, already authorized work turn. */
      readonly logicalTurn: LogicalTurn;
      readonly observedAt: Instant;
    }
  | { readonly type: "turn_closed"; readonly signal: CheckInTurnClosedSignal }
  | EachType<"no_turn" | "cancel", { readonly triggerId: Id }>
  | { readonly type: "cutoff"; readonly triggerId: Id; readonly observedAt: Instant }
  | { readonly type: "decision_recorded"; readonly triggerId: Id; readonly outcome: AssessmentOutcome };

const guards: Record<CheckInTriggerGuard, (s: CheckInTriggerState, e: CheckInTriggerEvent) => boolean> = {
  current_trigger: (s, e) => "triggerId" in e && e.triggerId === s.gate.triggerId,
  eligible_offer: ({ gate, trigger }, e) =>
    e.type === "offered" &&
    trigger !== "no_answer" &&
    trigger !== "wait_cycle" &&
    trigger !== "depth_exceeded" &&
    trigger !== "forbidden_config_write" &&
    validateCheckInGateSignal(e.offer) &&
    e.offer.variant === "offer" &&
    validateLogicalTurn(e.logicalTurn) &&
    validateInstant(e.observedAt) &&
    e.offer.projectId === gate.projectId &&
    e.offer.assignmentId === gate.assignmentId &&
    e.offer.triggerId === gate.triggerId &&
    e.logicalTurn.projectId === gate.projectId &&
    e.logicalTurn.assignmentId === gate.assignmentId &&
    e.observedAt < e.offer.collectUntil,
  designated_turn: (s, e) =>
    s.tag === "collecting" &&
    e.type === "turn_closed" &&
    validateCheckInTurnClosedSignal(e.signal) &&
    e.signal.triggerId === s.gate.triggerId &&
    e.signal.logicalTurn.projectId === s.logicalTurn.projectId &&
    e.signal.logicalTurn.assignmentId === s.logicalTurn.assignmentId &&
    e.signal.logicalTurn.logicalTurnSeq === s.logicalTurn.logicalTurnSeq,
  cutoff_reached: (s, e) =>
    s.tag === "collecting" &&
    e.type === "cutoff" &&
    e.triggerId === s.gate.triggerId &&
    validateInstant(e.observedAt) &&
    validateInstant(s.collectUntil) &&
    e.observedAt >= s.collectUntil,
  recorded_outcome: (s, e) =>
    e.type === "decision_recorded" && e.triggerId === s.gate.triggerId && validateAssessmentOutcome(e.outcome),
};

function ready({ gate, trigger }: Gate, effects: readonly WorkEffect[] = []) {
  return {
    state: { tag: "ready", gate, trigger } as const,
    effects: [...effects, { kind: "request_check_in_assessment", scope: gate }] satisfies WorkEffect[],
  };
}

function cancelled({ gate, trigger }: Gate, effects: readonly WorkEffect[] = []) {
  return { state: { tag: "cancelled", gate, trigger } as const, effects };
}

const build: Builders<CheckInTriggerState, CheckInTriggerEvent, WorkEffect, CheckInTriggerTransitionId> = {
  "due.offered.collecting": ({ gate, trigger }, { offer, logicalTurn }) => ({
    state: { tag: "collecting", gate, trigger, logicalTurn, collectUntil: offer.collectUntil },
    effects: [
      { kind: "check_in_gate", gate: offer },
      { kind: "arm_check_in_cutoff", scope: gate, collectUntil: offer.collectUntil },
    ],
  }),
  "due.no_turn.ready": (s) => ready(s),
  "collecting.turn_closed.ready": (s) => ready(s),
  "collecting.cutoff.ready": (s) => ready(s, checkInGateEffect(s.gate, { variant: "withdraw" })),
  "ready.decision_recorded.assessed": (s, { outcome }) => ({ state: { ...s, tag: "assessed", outcome }, effects: [] }),
  "due.cancel.cancelled": (s) => cancelled(s),
  "collecting.cancel.cancelled": (s) => cancelled(s, checkInGateEffect(s.gate, { variant: "withdraw" })),
  "ready.cancel.cancelled": (s) => cancelled(s, [{ kind: "cancel_check_in_assessment", scope: s.gate }]),
};

const transition = machine(checkInTriggerStep, guards, build);
export const checkInTriggerTransition: Transition<
  CheckInTriggerState,
  CheckInTriggerEvent,
  WorkEffect,
  InvalidTransition
> = (state, event) =>
  isCheckInScope(state.gate) && validateCheckInTrigger(state.trigger)
    ? transition(state, event)
    : { ok: false, error: { rejected: "invalid_transition", state, event } };
