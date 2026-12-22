// The human-only step as typed code. The table (which event moves which state where) is generated
// from machines/human_step.machine.json; this file holds each state's data, what each transition
// builds and emits, reminder schedule checks and verification re-check decisions.

import {
  type Digest,
  type ExternalObservation,
  type Id,
  type ObservationDiagnosis,
  validateDigest,
  validateId,
  validateObservationDiagnosis,
} from "@acharapakha/factory-contracts";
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
  | { readonly kind: "send_diagnosis"; readonly stepId: string }
  | { readonly kind: "send_outcome"; readonly stepId: string }
  | { readonly kind: "verify"; readonly stepId: string };

/**
 * `late_report`: a report for a step already closed, to be recorded as evidence and applied to nothing.
 * `report_while_checking`: a report arriving while verification is queued or running, recorded as evidence without restarting the check.
 */
export type HumanStepRejection = "late_report" | "report_while_checking" | "invalid_transition";

export type UnavailableCause = Extract<ExternalObservation, { readonly variant: "unavailable" }>["cause"];

export type VerificationObservation =
  | { readonly variant: "met"; readonly evidenceRef: Id }
  | {
      readonly variant: "unmet";
      readonly evidenceRef: Id;
      readonly diagnosis: readonly ObservationDiagnosis[];
      readonly digest: Digest;
    }
  | { readonly variant: "not_found"; readonly evidenceRef: Id }
  | { readonly variant: "unavailable"; readonly cause: UnavailableCause };

export interface NextCheckInput {
  readonly observation: VerificationObservation;
  readonly recheckAfterMs: readonly number[];
  readonly reconcileIntervalMs: number;
  readonly checkIndex: number;
  readonly delayedNoticeSent: boolean;
}

export type NextCheckDecision =
  | { readonly action: "verify_ok"; readonly evidenceRef: Id }
  | {
      readonly action: "recheck";
      readonly delayMs: number;
      readonly checkIndex: number;
      readonly delayedNoticeSent: boolean;
      readonly sendDelayedNotice: boolean;
    }
  | {
      readonly action: "verify_not_ok";
      readonly evidenceRef: Id;
      readonly diagnosis: readonly ObservationDiagnosis[];
      readonly failedDigest?: Digest;
    };

const UNAVAILABLE_CAUSES: ReadonlySet<string> = new Set([
  "timeout",
  "upstream_error",
  "malformed_response",
  "access_denied",
  "unsafe_response",
  "unknown",
]);

const isText = (value: unknown): value is string => typeof value === "string" && value.length > 0;
const isNonNegInt = (value: unknown): value is number =>
  typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
const isPosInt = (value: unknown): value is number =>
  typeof value === "number" && Number.isSafeInteger(value) && value >= 1;
const isInstant = (value: unknown): value is Instant => isNonNegInt(value);

function copyStep(step: HumanStep): HumanStep {
  if (!isText(step.stepId)) throw new RangeError("human step requires a non-empty stepId");
  if (!Array.isArray(step.remindAfterMs) || step.remindAfterMs.length === 0 || !step.remindAfterMs.every(isPosInt)) {
    throw new RangeError("human step remindAfterMs must be a non-empty list of positive safe integers");
  }
  const [first, ...rest] = step.remindAfterMs;
  if (first === undefined) throw new RangeError("human step remindAfterMs must be non-empty");
  return { stepId: step.stepId, remindAfterMs: [first, ...rest] };
}

function assertValidEvent(event: HumanStepEvent): void {
  switch (event.type) {
    case "handed_over":
    case "reminder_due":
    case "verify_not_ok":
      if (!isInstant(event.at)) throw new RangeError(`${event.type} instant must be a non-negative safe integer`);
      return;
    case "verify_ok":
      if (!isText(event.evidenceRef)) throw new RangeError("verify_ok requires a non-empty evidenceRef");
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
  "verifying.verify_ok.done": ({ step, report }, { evidenceRef }) => ({
    state: report === undefined ? { tag: "done", step, evidenceRef } : { tag: "done", step, evidenceRef, report },
    effects: sendOutcome(step),
  }),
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
  assertValidEvent(event);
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
  const { observation, recheckAfterMs, reconcileIntervalMs, checkIndex, delayedNoticeSent } = input;
  if (!Array.isArray(recheckAfterMs) || recheckAfterMs.length === 0 || !recheckAfterMs.every(isPosInt)) {
    throw new RangeError("recheckAfterMs must be a non-empty list of positive safe integers");
  }
  if (!isPosInt(reconcileIntervalMs)) {
    throw new RangeError("reconcileIntervalMs must be a positive safe integer");
  }
  if (!isNonNegInt(checkIndex) || typeof delayedNoticeSent !== "boolean") {
    throw new RangeError("checkIndex must be a non-negative safe integer and delayedNoticeSent a boolean");
  }
  if (typeof observation !== "object" || observation === null) {
    throw new RangeError("observation is required");
  }

  const scheduledDelay = checkIndex < recheckAfterMs.length ? recheckAfterMs[checkIndex] : undefined;

  switch (observation.variant) {
    case "met":
      if (!validateId(observation.evidenceRef)) throw new RangeError("met observation requires a valid evidenceRef");
      return { action: "verify_ok", evidenceRef: observation.evidenceRef };

    case "unmet": {
      if (!validateId(observation.evidenceRef)) throw new RangeError("unmet observation requires a valid evidenceRef");
      if (
        !Array.isArray(observation.diagnosis) ||
        observation.diagnosis.length === 0 ||
        observation.diagnosis.length > 32 ||
        !observation.diagnosis.every((item) => validateObservationDiagnosis(item))
      ) {
        throw new RangeError("unmet observation requires 1 to 32 valid diagnosis items");
      }
      if (!validateDigest(observation.digest)) throw new RangeError("unmet observation requires a valid digest");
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
        evidenceRef: observation.evidenceRef,
        diagnosis: observation.diagnosis.map((item) =>
          item.target === undefined ? { code: item.code } : { code: item.code, target: item.target },
        ),
        failedDigest: observation.digest,
      };
    }

    case "not_found":
      if (!validateId(observation.evidenceRef)) {
        throw new RangeError("not_found observation requires a valid evidenceRef");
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
        evidenceRef: observation.evidenceRef,
        diagnosis: [],
      };

    case "unavailable":
      if (!UNAVAILABLE_CAUSES.has(observation.cause)) {
        throw new RangeError("unavailable observation carries an unknown cause");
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
        action: "recheck",
        delayMs: reconcileIntervalMs,
        checkIndex: checkIndex + 1,
        delayedNoticeSent: true,
        sendDelayedNotice: !delayedNoticeSent,
      };
  }
}
