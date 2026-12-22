import {
  type AssessmentOutcome,
  type CheckInAdviceAcceptedSignal,
  type CheckInAnsweredSignal,
  type Id,
  validateCheckInAdviceAcceptedSignal,
  validateCheckInAnsweredSignal,
} from "@acharapakha/factory-contracts";
import {
  type Builders,
  type EachType,
  type InvalidTransition,
  machine,
  type Transition,
} from "@acharapakha/factory-contracts/kernel";
import { type CheckInScope, checkInGateEffect, isCheckInScope, type WorkEffect } from "./effects.ts";
import type { ItemState } from "./item.ts";
import {
  type CheckInActionGuard,
  type CheckInActionTransitionId,
  checkInActionStep,
} from "./machines/check_in_action.generated.ts";

type AdviceOutcome = Extract<AssessmentOutcome, "nudge" | "switch_approach">;
type ItemStatus = Extract<ItemState, { tag: "running" | "paused" }>["tag"];
type OwnerOutcome = "owner_continue" | "owner_pause";

export type CheckInActionState = { readonly gate: CheckInScope } & (
  | { readonly tag: "pending" }
  | { readonly tag: "awaiting_advice"; readonly adviceOffered: AdviceOutcome }
  | { readonly tag: "awaiting_owner" }
  | {
      readonly tag: "applied";
      readonly outcome: Exclude<AssessmentOutcome, "escalate"> | OwnerOutcome;
      readonly decisionRef?: Id;
    }
  | { readonly tag: "superseded" }
);

export type CheckInActionEvent =
  | EachType<"continue" | "escalate" | "cancel", { readonly triggerId: Id }>
  | {
      /** The host revalidates the stored advice and continuation before dispatching it. */
      readonly type: "offer_advice";
      readonly triggerId: Id;
      readonly outcome: AdviceOutcome;
      readonly itemStatus: ItemStatus;
    }
  | EachType<AdviceOutcome, { readonly signal: CheckInAdviceAcceptedSignal }>
  | { readonly type: "stop"; readonly triggerId: Id; readonly itemStatus: ItemStatus }
  // An answer becomes one of these events only after the host verifies its cited owner decision.
  | { readonly type: "owner_continue"; readonly answer: CheckInAnsweredSignal }
  | { readonly type: "owner_pause"; readonly answer: CheckInAnsweredSignal; readonly itemStatus: ItemStatus };

function currentAnswer(gate: CheckInScope, answer: CheckInAnsweredSignal): boolean {
  return (
    validateCheckInAnsweredSignal(answer) &&
    answer.projectId === gate.projectId &&
    answer.itemId === gate.itemId &&
    answer.triggerId === gate.triggerId
  );
}

const canPause = (status: ItemStatus): boolean => status === "running" || status === "paused";

const guards: Record<CheckInActionGuard, (s: CheckInActionState, e: CheckInActionEvent) => boolean> = {
  current_trigger: (s, e) => "triggerId" in e && e.triggerId === s.gate.triggerId,
  can_offer_advice: (s, e) =>
    s.gate.assignmentId !== undefined &&
    e.type === "offer_advice" &&
    e.triggerId === s.gate.triggerId &&
    e.itemStatus === "running" &&
    (e.outcome === "nudge" || e.outcome === "switch_approach"),
  advice_accepted: (s, e) =>
    s.tag === "awaiting_advice" &&
    (e.type === "nudge" || e.type === "switch_approach") &&
    s.adviceOffered === e.type &&
    validateCheckInAdviceAcceptedSignal(e.signal) &&
    e.signal.accepted &&
    e.signal.projectId === s.gate.projectId &&
    e.signal.assignmentId === s.gate.assignmentId &&
    e.signal.triggerId === s.gate.triggerId,
  current_item_status: (s, e) => e.type === "stop" && e.triggerId === s.gate.triggerId && canPause(e.itemStatus),
  current_answer: (s, e) => e.type === "owner_continue" && currentAnswer(s.gate, e.answer),
  current_pause_answer: (s, e) => e.type === "owner_pause" && currentAnswer(s.gate, e.answer) && canPause(e.itemStatus),
};

function question({ projectId, itemId, triggerId }: CheckInScope, operation: "open" | "withdraw"): WorkEffect {
  return { kind: "check_in_question", question: { projectId, itemId, triggerId, operation } };
}

function pause(gate: CheckInScope, status: ItemStatus, event: "checkin_stop" | "human_pause"): readonly WorkEffect[] {
  return status === "running" ? [{ kind: "item_event", itemId: gate.itemId, event }] : [];
}

const build: Builders<CheckInActionState, CheckInActionEvent, WorkEffect, CheckInActionTransitionId> = {
  "pending.offer_advice.awaiting_advice": ({ gate }, { outcome }) => ({
    state: { tag: "awaiting_advice", gate, adviceOffered: outcome },
    effects: checkInGateEffect(gate, {
      variant: "release",
      advice: { switchApproach: outcome === "switch_approach" },
    }),
  }),
  "pending.continue.applied": ({ gate }) => ({
    state: { tag: "applied", gate, outcome: "continue" },
    effects: checkInGateEffect(gate, { variant: "release" }),
  }),
  "awaiting_advice.nudge.applied": ({ gate }) => ({ state: { tag: "applied", gate, outcome: "nudge" }, effects: [] }),
  "awaiting_advice.switch_approach.applied": ({ gate }) => ({
    state: { tag: "applied", gate, outcome: "switch_approach" },
    effects: [],
  }),
  "pending.escalate.awaiting_owner": ({ gate }) => ({
    state: { tag: "awaiting_owner", gate },
    effects: [question(gate, "open")],
  }),
  "awaiting_advice.escalate.awaiting_owner": ({ gate }) => ({
    state: { tag: "awaiting_owner", gate },
    effects: [...checkInGateEffect(gate, { variant: "withdraw" }), question(gate, "open")],
  }),
  "pending.stop.applied": ({ gate }, { itemStatus }) => ({
    state: { tag: "applied", gate, outcome: "stop" },
    effects: [...pause(gate, itemStatus, "checkin_stop"), ...checkInGateEffect(gate, { variant: "release" })],
  }),
  "awaiting_owner.owner_continue.applied": ({ gate }, { answer }) => ({
    state: { tag: "applied", gate, outcome: "owner_continue", decisionRef: answer.decisionRef },
    effects: checkInGateEffect(gate, { variant: "release" }),
  }),
  "awaiting_owner.owner_pause.applied": ({ gate }, { answer, itemStatus }) => ({
    state: { tag: "applied", gate, outcome: "owner_pause", decisionRef: answer.decisionRef },
    effects: [...pause(gate, itemStatus, "human_pause"), ...checkInGateEffect(gate, { variant: "release" })],
  }),
  "pending.cancel.superseded": ({ gate }) => ({
    state: { tag: "superseded", gate },
    effects: checkInGateEffect(gate, { variant: "withdraw" }),
  }),
  "awaiting_advice.cancel.superseded": ({ gate }) => ({
    state: { tag: "superseded", gate },
    effects: checkInGateEffect(gate, { variant: "withdraw" }),
  }),
  "awaiting_owner.cancel.superseded": ({ gate }) => ({
    state: { tag: "superseded", gate },
    effects: [question(gate, "withdraw"), ...checkInGateEffect(gate, { variant: "withdraw" })],
  }),
};

const transition = machine(checkInActionStep, guards, build);
export const checkInActionTransition: Transition<
  CheckInActionState,
  CheckInActionEvent,
  WorkEffect,
  InvalidTransition
> = (state, event) =>
  isCheckInScope(state.gate)
    ? transition(state, event)
    : { ok: false, error: { rejected: "invalid_transition", state, event } };
