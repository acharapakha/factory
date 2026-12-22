// generated from machines/human_step.machine.json by `sim gen`; do not edit

export const HUMAN_STEP_STATES = [
  "preparing",
  "with_human",
  "reported",
  "verifying",
  "done",
  "cancelled",
] as const;
export const HUMAN_STEP_FINAL = [
  "done",
  "cancelled",
] as const;
export const HUMAN_STEP_EVENTS = [
  "handed_over",
  "reminder_due",
  "report_received",
  "external_observed",
  "verify_started",
  "recheck_due",
  "verify_ok",
  "verify_not_ok",
  "cancel",
] as const;
export const HUMAN_STEP_GUARDS = [] as const;

export type HumanStepTag = (typeof HUMAN_STEP_STATES)[number];
export type HumanStepEventType = (typeof HUMAN_STEP_EVENTS)[number];
export type HumanStepGuard = (typeof HUMAN_STEP_GUARDS)[number];
export type HumanStepTransitionId =
  | "preparing.handed_over.with_human"
  | "preparing.external_observed.verifying"
  | "with_human.reminder_due.with_human"
  | "with_human.report_received.reported"
  | "with_human.external_observed.verifying"
  | "reported.verify_started.verifying"
  | "verifying.recheck_due.verifying"
  | "verifying.verify_ok.done"
  | "verifying.verify_not_ok.with_human"
  | "preparing.cancel.cancelled"
  | "with_human.cancel.cancelled"
  | "reported.cancel.cancelled"
  | "verifying.cancel.cancelled";

export const HUMAN_STEP_INITIAL = "preparing" satisfies HumanStepTag;

/** The state a transition id leaves. */
export type FromOf<Id> = Id extends `${infer F}.${string}.${string}` ? F : never;
/** The event a transition id fires on. */
export type EventOf<Id> = Id extends `${string}.${infer E}.${string}` ? E : never;
/** The state a transition id enters. */
export type ToOf<Id> = Id extends `${string}.${string}.${infer T}.when_${string}`
  ? T
  : Id extends `${string}.${string}.${infer T}`
    ? T
    : never;

/**
 * The transition that fires for `type` in state `tag`, or null when the state does not accept it.
 * Transitions are tried in file order; the first whose guard is true fires; an unguarded one always fires.
 */
export function humanStepStep(
  tag: HumanStepTag,
  type: HumanStepEventType,
  _guard: (g: HumanStepGuard) => boolean,
): { id: HumanStepTransitionId; to: HumanStepTag } | null {
  switch (tag) {
    case "preparing":
      if (type === "handed_over") {
        return { id: "preparing.handed_over.with_human", to: "with_human" };
      }
      if (type === "external_observed") {
        return { id: "preparing.external_observed.verifying", to: "verifying" };
      }
      if (type === "cancel") {
        return { id: "preparing.cancel.cancelled", to: "cancelled" };
      }
      return null;
    case "with_human":
      if (type === "reminder_due") {
        return { id: "with_human.reminder_due.with_human", to: "with_human" };
      }
      if (type === "report_received") {
        return { id: "with_human.report_received.reported", to: "reported" };
      }
      if (type === "external_observed") {
        return { id: "with_human.external_observed.verifying", to: "verifying" };
      }
      if (type === "cancel") {
        return { id: "with_human.cancel.cancelled", to: "cancelled" };
      }
      return null;
    case "reported":
      if (type === "verify_started") {
        return { id: "reported.verify_started.verifying", to: "verifying" };
      }
      if (type === "cancel") {
        return { id: "reported.cancel.cancelled", to: "cancelled" };
      }
      return null;
    case "verifying":
      if (type === "recheck_due") {
        return { id: "verifying.recheck_due.verifying", to: "verifying" };
      }
      if (type === "verify_ok") {
        return { id: "verifying.verify_ok.done", to: "done" };
      }
      if (type === "verify_not_ok") {
        return { id: "verifying.verify_not_ok.with_human", to: "with_human" };
      }
      if (type === "cancel") {
        return { id: "verifying.cancel.cancelled", to: "cancelled" };
      }
      return null;
    default:
      return null;
  }
}
