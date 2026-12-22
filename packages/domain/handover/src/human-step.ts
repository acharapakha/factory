// The human-only step as typed code. The table (which event moves which state where) is generated
// from machines/human_step.machine.json; this file holds each state's data, what each transition
// builds and emits, reminder schedule checks and verification re-check decisions.

import {
  type Digest,
  type ExternalObservation,
  type Id,
  type ObservationDiagnosis,
  type StepObservationRef,
  validateExternalObservation,
  validateId,
  validateStepObservationRef,
} from "@acharapakha/factory-contracts";
import { err, type Instant, ok, type Transition } from "@acharapakha/factory-contracts/kernel";
import { isValidDiagnosis } from "./instructions.ts";
import {
  type EventOf,
  type FromOf,
  type HumanStepTransitionId,
  humanStepStep,
  type ToOf,
} from "./machines/human_step.generated.ts";

/** What a step is, fixed when it is opened. */
export interface HumanStep {
  readonly stepId: Id;
  /**
   * Reminder schedule in milliseconds: a non-empty list of positive safe integers.
   * The last value repeats once reached; the schedule restarts from index 0 after a failed verification.
   */
  readonly remindAfterMs: readonly [number, ...number[]];
}

/** The person's statement about the step. It never decides the outcome: verification does. */
export interface StepReport {
  readonly outcome: "done" | "failed" | "unsure";
  readonly note?: string;
}

export type HumanStepState =
  | { readonly tag: "preparing"; readonly step: HumanStep }
  /** `remindFrom`: the hand-over, the last reminder or the last failed verification; `reminderIndex`: position in `step.remindAfterMs`. */
  | {
      readonly tag: "with_human";
      readonly step: HumanStep;
      readonly remindFrom: Instant;
      readonly reminderIndex: number;
    }
  | { readonly tag: "reported"; readonly step: HumanStep; readonly report: StepReport }
  | { readonly tag: "verifying"; readonly step: HumanStep; readonly report?: StepReport }
  | {
      readonly tag: "done";
      readonly step: HumanStep;
      readonly observationRef: StepObservationRef;
      readonly report?: StepReport;
    }
  | { readonly tag: "cancelled"; readonly step: HumanStep };

export type HumanStepEvent =
  | { readonly type: "handed_over"; readonly at: Instant }
  | { readonly type: "reminder_due"; readonly at: Instant }
  | { readonly type: "report_received"; readonly report: StepReport }
  | { readonly type: "external_observed" }
  | { readonly type: "verify_started" }
  | { readonly type: "recheck_due" }
  | { readonly type: "verify_ok"; readonly observationRef: StepObservationRef }
  | { readonly type: "verify_not_ok"; readonly at: Instant }
  | { readonly type: "cancel" };

/** What the caller does after a transition; the domain does none of it. */
export type HandoverEffect =
  | { readonly kind: "send_instructions"; readonly stepId: Id }
  | { readonly kind: "send_reminder"; readonly stepId: Id }
  | { readonly kind: "send_diagnosis"; readonly stepId: Id }
  | { readonly kind: "send_outcome"; readonly stepId: Id }
  | { readonly kind: "verify"; readonly stepId: Id };

/**
 * `late_report`: a report for a step already closed, to be recorded as evidence and applied to nothing.
 * `report_while_checking`: a report arriving while verification is queued or running, recorded as evidence without restarting the check.
 */
export type HumanStepRejection = "late_report" | "report_while_checking" | "invalid_transition";

export type UnavailableCause = Extract<ExternalObservation, { readonly variant: "unavailable" }>["cause"];

export interface NextCheckInput {
  readonly stepId: Id;
  readonly observation: ExternalObservation;
  readonly recheckAfterMs: readonly number[];
  readonly reconcileIntervalMs: number;
  readonly checkIndex: number;
  readonly delayedNoticeSent: boolean;
}

export type NextCheckDecision =
  | { readonly action: "verify_ok"; readonly observationRef: StepObservationRef }
  | {
      readonly action: "recheck";
      readonly delayMs: number;
      readonly checkIndex: number;
      readonly delayedNoticeSent: boolean;
      readonly sendDelayedNotice: boolean;
    }
  | {
      readonly action: "verify_not_ok";
      readonly observationRef: StepObservationRef;
      readonly diagnosis: readonly ObservationDiagnosis[];
      readonly failedDigest?: Digest;
    };

const isNonNegInt = (value: unknown): value is number =>
  typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
const isPosInt = (value: unknown): value is number =>
  typeof value === "number" && Number.isSafeInteger(value) && value >= 1;
const isInstant = (value: unknown): value is Instant => isNonNegInt(value);

function isPosIntSchedule(values: unknown): values is readonly [number, ...number[]] {
  if (!Array.isArray(values) || values.length === 0) return false;
  for (let i = 0; i < values.length; i += 1) {
    if (!(i in values) || !isPosInt(values[i])) return false;
  }
  return true;
}

function copyStep(step: HumanStep): HumanStep {
  if (!validateId(step.stepId)) throw new RangeError("human step requires a valid stepId");
  if (!isPosIntSchedule(step.remindAfterMs)) {
    throw new RangeError("human step remindAfterMs must be a dense non-empty list of positive safe integers");
  }
  const [first, ...rest] = step.remindAfterMs;
  return { stepId: step.stepId, remindAfterMs: [first, ...rest] };
}

function assertValidEvent(state: HumanStepState, event: HumanStepEvent): void {
  switch (event.type) {
    case "handed_over":
    case "reminder_due":
    case "verify_not_ok":
      if (!isInstant(event.at)) throw new RangeError(`${event.type} instant must be a non-negative safe integer`);
      return;
    case "verify_ok":
      if (
        !validateStepObservationRef(event.observationRef) ||
        event.observationRef.result !== "met" ||
        event.observationRef.stepId !== state.step.stepId
      ) {
        throw new RangeError("verify_ok requires a valid met StepObservationRef for this step");
      }
      return;
    case "report_received": {
      const report = event.report;
      const validOutcome =
        typeof report === "object" &&
        report !== null &&
        (report.outcome === "done" || report.outcome === "failed" || report.outcome === "unsure");
      const validNote = validOutcome && (report.note === undefined || typeof report.note === "string");
      if (!validNote) throw new RangeError("report_received requires outcome done, failed or unsure");
      return;
    }
    case "external_observed":
    case "verify_started":
    case "recheck_due":
    case "cancel":
      return;
  }
}

type TransitionId = HumanStepTransitionId;
type StateAt<T> = Extract<HumanStepState, { readonly tag: T }>;
type EventFor<T> = Extract<HumanStepEvent, { readonly type: T }>;
type Built<K extends TransitionId> = { readonly state: StateAt<ToOf<K>>; readonly effects: readonly HandoverEffect[] };
type Builders = {
  readonly [K in TransitionId]: (state: StateAt<FromOf<K>>, event: EventFor<EventOf<K>>) => Built<K>;
};

const verify = (step: HumanStep): readonly HandoverEffect[] => [{ kind: "verify", stepId: step.stepId }];
const sendOutcome = (step: HumanStep): readonly HandoverEffect[] => [{ kind: "send_outcome", stepId: step.stepId }];

const build: Builders = {
  "preparing.handed_over.with_human": ({ step }, { at }) => ({
    state: { tag: "with_human", step, remindFrom: at, reminderIndex: 0 },
    effects: [{ kind: "send_instructions", stepId: step.stepId }],
  }),
  "preparing.external_observed.verifying": ({ step }) => ({
    state: { tag: "verifying", step },
    effects: verify(step),
  }),
  "with_human.reminder_due.with_human": ({ step, reminderIndex }, { at }) => ({
    state: {
      tag: "with_human",
      step,
      remindFrom: at,
      reminderIndex: Math.min(reminderIndex + 1, step.remindAfterMs.length - 1),
    },
    effects: [{ kind: "send_reminder", stepId: step.stepId }],
  }),
  "with_human.report_received.reported": ({ step }, { report }) => ({
    state: {
      tag: "reported",
      step,
      report: report.note === undefined ? { outcome: report.outcome } : { outcome: report.outcome, note: report.note },
    },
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
  "verifying.verify_ok.done": ({ step, report }, { observationRef }) => {
    const ref: StepObservationRef = {
      kind: "observation",
      stepId: observationRef.stepId,
      evidenceRef: observationRef.evidenceRef,
      result: "met",
      observedAt: observationRef.observedAt,
    };
    return {
      state:
        report === undefined
          ? { tag: "done", step, observationRef: ref }
          : { tag: "done", step, observationRef: ref, report },
      effects: sendOutcome(step),
    };
  },
  "verifying.verify_not_ok.with_human": ({ step }, { at }) => ({
    state: { tag: "with_human", step, remindFrom: at, reminderIndex: 0 },
    effects: [{ kind: "send_diagnosis", stepId: step.stepId }],
  }),
  "preparing.cancel.cancelled": ({ step }) => ({ state: { tag: "cancelled", step }, effects: sendOutcome(step) }),
  "with_human.cancel.cancelled": ({ step }) => ({ state: { tag: "cancelled", step }, effects: sendOutcome(step) }),
  "reported.cancel.cancelled": ({ step }) => ({ state: { tag: "cancelled", step }, effects: sendOutcome(step) }),
  "verifying.cancel.cancelled": ({ step }) => ({ state: { tag: "cancelled", step }, effects: sendOutcome(step) }),
};

const leaves = <K extends TransitionId>(id: K, state: HumanStepState): state is StateAt<FromOf<K>> =>
  id.startsWith(`${state.tag}.`);
const firesOn = <K extends TransitionId>(id: K, event: HumanStepEvent): event is EventFor<EventOf<K>> =>
  id.split(".")[1] === event.type;

function fire<K extends TransitionId>(id: K, state: HumanStepState, event: HumanStepEvent): Built<K> {
  if (!leaves(id, state) || !firesOn(id, event)) throw new Error(`transition ${id} does not fit ${state.tag}`);
  return build[id](state, event);
}

/** A new step, not yet handed over. */
export function openStep(step: HumanStep): HumanStepState {
  return { tag: "preparing", step: copyStep(step) };
}

/** The step machine. The machine has no guards, so the table alone picks the transition. */
export const stepTransition: Transition<HumanStepState, HumanStepEvent, HandoverEffect, HumanStepRejection> = (
  state,
  event,
) => {
  copyStep(state.step);
  assertValidEvent(state, event);
  const hit = humanStepStep(state.tag, event.type, () => false);
  if (hit === null) {
    const rejected: HumanStepRejection =
      event.type === "report_received" && (state.tag === "done" || state.tag === "cancelled")
        ? "late_report"
        : event.type === "report_received" && (state.tag === "reported" || state.tag === "verifying")
          ? "report_while_checking"
          : "invalid_transition";
    return err({ rejected, state, event });
  }
  return ok(fire(hit.id, state, event));
};

/** True when the step is with the person and the current schedule interval has passed since `remindFrom`. */
export function reminderDue(state: HumanStepState, now: Instant): boolean {
  if (!isInstant(now)) throw new RangeError("now must be a non-negative safe integer");
  copyStep(state.step);
  if (state.tag !== "with_human") return false;
  if (!isInstant(state.remindFrom) || !isNonNegInt(state.reminderIndex)) {
    throw new RangeError("with_human state requires non-negative safe integer remindFrom and reminderIndex");
  }
  const index = Math.min(state.reminderIndex, state.step.remindAfterMs.length - 1);
  const intervalMs = state.step.remindAfterMs[index];
  if (intervalMs === undefined) throw new RangeError("remindAfterMs schedule is empty");
  return now - state.remindFrom >= intervalMs;
}

/**
 * Pure verification re-check decision in `verifying`. Waits through every scheduled `recheckAfterMs`
 * delay before concluding `verify_not_ok`; `unavailable` never becomes a failure and switches to
 * `reconcileIntervalMs`, asking for one `verification_delayed` notice once the schedule is exhausted.
 */
export function nextCheck(input: NextCheckInput): NextCheckDecision {
  const { stepId, observation, recheckAfterMs, reconcileIntervalMs, checkIndex, delayedNoticeSent } = input;
  if (!validateId(stepId)) throw new RangeError("nextCheck requires a valid stepId");
  if (!isPosIntSchedule(recheckAfterMs)) {
    throw new RangeError("recheckAfterMs must be a dense non-empty list of positive safe integers");
  }
  if (!isPosInt(reconcileIntervalMs)) {
    throw new RangeError("reconcileIntervalMs must be a positive safe integer");
  }
  if (!isNonNegInt(checkIndex) || typeof delayedNoticeSent !== "boolean") {
    throw new RangeError("checkIndex must be a non-negative safe integer and delayedNoticeSent a boolean");
  }
  if (!validateExternalObservation(observation)) {
    throw new RangeError("nextCheck requires a valid ExternalObservation");
  }
  if (observation.stepId !== stepId) {
    throw new RangeError("observation belongs to a different step");
  }

  const scheduledDelay = checkIndex < recheckAfterMs.length ? recheckAfterMs[checkIndex] : undefined;

  switch (observation.variant) {
    case "met":
      return {
        action: "verify_ok",
        observationRef: {
          kind: "observation",
          stepId: observation.stepId,
          evidenceRef: observation.evidenceRef,
          result: "met",
          observedAt: observation.observedAt,
        },
      };

    case "unmet": {
      if (!observation.diagnosis.every(isValidDiagnosis)) {
        throw new RangeError("unmet observation contains an invalid diagnosis target");
      }
      if (scheduledDelay !== undefined) {
        return {
          action: "recheck",
          delayMs: scheduledDelay,
          checkIndex: checkIndex + 1,
          delayedNoticeSent,
          sendDelayedNotice: false,
        };
      }
      return {
        action: "verify_not_ok",
        observationRef: {
          kind: "observation",
          stepId: observation.stepId,
          evidenceRef: observation.evidenceRef,
          result: "unmet",
          observedAt: observation.observedAt,
        },
        diagnosis: observation.diagnosis.map((item) =>
          item.target === undefined ? { code: item.code } : { code: item.code, target: item.target },
        ),
        failedDigest: observation.digest,
      };
    }

    case "not_found":
      if (scheduledDelay !== undefined) {
        return {
          action: "recheck",
          delayMs: scheduledDelay,
          checkIndex: checkIndex + 1,
          delayedNoticeSent,
          sendDelayedNotice: false,
        };
      }
      return {
        action: "verify_not_ok",
        observationRef: {
          kind: "observation",
          stepId: observation.stepId,
          evidenceRef: observation.evidenceRef,
          result: "not_found",
          observedAt: observation.observedAt,
        },
        diagnosis: [],
      };

    case "unavailable":
      if (scheduledDelay !== undefined) {
        return {
          action: "recheck",
          delayMs: scheduledDelay,
          checkIndex: checkIndex + 1,
          delayedNoticeSent,
          sendDelayedNotice: false,
        };
      }
      return {
        action: "recheck",
        delayMs: reconcileIntervalMs,
        checkIndex: checkIndex + 1,
        delayedNoticeSent: true,
        sendDelayedNotice: !delayedNoticeSent,
      };

    default:
      throw new RangeError("unknown observation variant");
  }
}
