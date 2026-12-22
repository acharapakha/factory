// The human-only step as typed code. The table (which event moves which state where) is generated
// from machines/human_step.machine.json; this file holds each state's data and what each
// transition builds and emits.

import { err, type Instant, ok, type Transition } from "@acharapakha/factory-kernel";
import {
  type EventOf,
  type FromOf,
  type HumanStepTransitionId,
  humanStepStep,
  type ToOf,
} from "./machines/human_step.generated.ts";

/** What a step is, fixed when it is opened. */
export interface HumanStep {
  readonly stepId: string;
  /** How long the step may sit with the person, since hand-over, the last reminder or the last failed verification, before a reminder is due. */
  readonly reminderEveryMs: number;
}

/** The person's statement about the step. It never decides the outcome: verification does. */
export interface StepReport {
  readonly outcome: "done" | "failed";
  readonly note?: string;
}

export type HumanStepState =
  | { readonly tag: "preparing"; readonly step: HumanStep }
  /** `remindFrom`: the hand-over, the last reminder or the last failed verification. */
  | { readonly tag: "with_human"; readonly step: HumanStep; readonly remindFrom: Instant }
  | { readonly tag: "reported"; readonly step: HumanStep; readonly report: StepReport }
  | { readonly tag: "verifying"; readonly step: HumanStep; readonly report?: StepReport }
  | { readonly tag: "done"; readonly step: HumanStep; readonly evidenceRef: string; readonly report?: StepReport }
  | { readonly tag: "cancelled"; readonly step: HumanStep };

export type HumanStepEvent =
  | { readonly type: "handed_over"; readonly at: Instant }
  | { readonly type: "reminder_due"; readonly at: Instant }
  | { readonly type: "report_received"; readonly report: StepReport }
  | { readonly type: "external_observed" }
  | { readonly type: "verify_started" }
  | { readonly type: "recheck_due" }
  | { readonly type: "verify_ok"; readonly evidenceRef: string }
  | { readonly type: "verify_not_ok"; readonly at: Instant }
  | { readonly type: "cancel" };

/** What the caller does after a transition; the domain does none of it. */
export type HandoverEffect =
  | { readonly kind: "send_instructions"; readonly stepId: string }
  | { readonly kind: "send_reminder"; readonly stepId: string }
  | { readonly kind: "verify"; readonly stepId: string };

/** `late_report`: a report for a step already closed, to be recorded as evidence and applied to nothing. */
export type HumanStepRejection = "late_report" | "invalid_transition";

type Id = HumanStepTransitionId;
type StateAt<T> = Extract<HumanStepState, { readonly tag: T }>;
type EventFor<T> = Extract<HumanStepEvent, { readonly type: T }>;
type Built<K extends Id> = { readonly state: StateAt<ToOf<K>>; readonly effects: readonly HandoverEffect[] };
type Builders = { readonly [K in Id]: (state: StateAt<FromOf<K>>, event: EventFor<EventOf<K>>) => Built<K> };

const verify = (step: HumanStep): readonly HandoverEffect[] => [{ kind: "verify", stepId: step.stepId }];

const build: Builders = {
  "preparing.handed_over.with_human": ({ step }, { at }) => ({
    state: { tag: "with_human", step, remindFrom: at },
    effects: [{ kind: "send_instructions", stepId: step.stepId }],
  }),
  "with_human.reminder_due.with_human": ({ step }, { at }) => ({
    state: { tag: "with_human", step, remindFrom: at },
    effects: [{ kind: "send_reminder", stepId: step.stepId }],
  }),
  "with_human.report_received.reported": ({ step }, { report }) => ({
    state: { tag: "reported", step, report },
    effects: [],
  }),
  "with_human.external_observed.verifying": ({ step }) => ({
    state: { tag: "verifying", step },
    effects: verify(step),
  }),
  "reported.verify_started.verifying": ({ step, report }) => ({
    state: { tag: "verifying", step, report },
    effects: verify(step),
  }),
  "verifying.recheck_due.verifying": (state) => ({ state, effects: verify(state.step) }),
  "verifying.verify_ok.done": ({ step, report }, { evidenceRef }) => ({
    state: report === undefined ? { tag: "done", step, evidenceRef } : { tag: "done", step, evidenceRef, report },
    effects: [],
  }),
  "verifying.verify_not_ok.with_human": ({ step }, { at }) => ({
    state: { tag: "with_human", step, remindFrom: at },
    effects: [],
  }),
  "preparing.cancel.cancelled": ({ step }) => ({ state: { tag: "cancelled", step }, effects: [] }),
  "with_human.cancel.cancelled": ({ step }) => ({ state: { tag: "cancelled", step }, effects: [] }),
  "reported.cancel.cancelled": ({ step }) => ({ state: { tag: "cancelled", step }, effects: [] }),
  "verifying.cancel.cancelled": ({ step }) => ({ state: { tag: "cancelled", step }, effects: [] }),
};

const leaves = <K extends Id>(id: K, state: HumanStepState): state is StateAt<FromOf<K>> =>
  id.startsWith(`${state.tag}.`);
const firesOn = <K extends Id>(id: K, event: HumanStepEvent): event is EventFor<EventOf<K>> =>
  id.split(".")[1] === event.type;

function fire<K extends Id>(id: K, state: HumanStepState, event: HumanStepEvent): Built<K> {
  if (!leaves(id, state) || !firesOn(id, event)) throw new Error(`transition ${id} does not fit ${state.tag}`);
  return build[id](state, event);
}

/** A new step, not yet handed over. */
export function openStep(step: HumanStep): HumanStepState {
  return { tag: "preparing", step };
}

/** The step machine. The machine has no guards, so the table alone picks the transition. */
export const stepTransition: Transition<HumanStepState, HumanStepEvent, HandoverEffect, HumanStepRejection> = (
  state,
  event,
) => {
  const hit = humanStepStep(state.tag, event.type, () => false);
  if (hit === null) {
    const closed = state.tag === "done" || state.tag === "cancelled";
    const rejected = closed && event.type === "report_received" ? "late_report" : "invalid_transition";
    return err({ rejected, state, event });
  }
  return ok(fire(hit.id, state, event));
};

/** True when the step is with the person and the reminder interval has passed since `remindFrom`. */
export function reminderDue(state: HumanStepState, now: Instant): boolean {
  return state.tag === "with_human" && now - state.remindFrom >= state.step.reminderEveryMs;
}
