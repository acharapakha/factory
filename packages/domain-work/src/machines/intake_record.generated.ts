// generated from machines/intake_record.machine.json by `sim gen`; do not edit

export const INTAKE_RECORD_STATES = [
  "observed",
  "dismissed",
  "held",
  "refused_depth",
  "admitting",
  "admitted",
] as const;
export const INTAKE_RECORD_FINAL = [
  "admitted",
  "dismissed",
  "refused_depth",
] as const;
export const INTAKE_RECORD_EVENTS = [
  "intake_evaluated",
  "source_withdrawn",
  "admission_selected",
  "admission_blocked",
] as const;
export const INTAKE_RECORD_GUARDS = [
  "source_not_in_trigger",
  "barrier_or_blockers_open",
  "depth_exceeded",
  "guards_pass",
] as const;

export type IntakeRecordTag = (typeof INTAKE_RECORD_STATES)[number];
export type IntakeRecordEventType = (typeof INTAKE_RECORD_EVENTS)[number];
export type IntakeRecordGuard = (typeof INTAKE_RECORD_GUARDS)[number];
export type IntakeRecordTransitionId =
  | "observed.intake_evaluated.dismissed"
  | "observed.intake_evaluated.held"
  | "observed.intake_evaluated.refused_depth"
  | "observed.intake_evaluated.admitting"
  | "held.intake_evaluated.dismissed"
  | "held.intake_evaluated.refused_depth"
  | "held.intake_evaluated.admitting"
  | "held.source_withdrawn.dismissed"
  | "admitting.admission_selected.admitted"
  | "held.intake_evaluated.held"
  | "admitting.admission_blocked.held";

export const INTAKE_RECORD_INITIAL = "observed" satisfies IntakeRecordTag;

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
export function intakeRecordStep(
  tag: IntakeRecordTag,
  type: IntakeRecordEventType,
  guard: (g: IntakeRecordGuard) => boolean,
): { id: IntakeRecordTransitionId; to: IntakeRecordTag } | null {
  switch (tag) {
    case "observed":
      if (type === "intake_evaluated") {
        if (guard("source_not_in_trigger")) return { id: "observed.intake_evaluated.dismissed", to: "dismissed" };
        if (guard("barrier_or_blockers_open")) return { id: "observed.intake_evaluated.held", to: "held" };
        if (guard("depth_exceeded")) return { id: "observed.intake_evaluated.refused_depth", to: "refused_depth" };
        return { id: "observed.intake_evaluated.admitting", to: "admitting" };
      }
      return null;
    case "held":
      if (type === "intake_evaluated") {
        if (guard("source_not_in_trigger")) return { id: "held.intake_evaluated.dismissed", to: "dismissed" };
        if (guard("depth_exceeded")) return { id: "held.intake_evaluated.refused_depth", to: "refused_depth" };
        if (guard("guards_pass")) return { id: "held.intake_evaluated.admitting", to: "admitting" };
        return { id: "held.intake_evaluated.held", to: "held" };
      }
      if (type === "source_withdrawn") {
        return { id: "held.source_withdrawn.dismissed", to: "dismissed" };
      }
      return null;
    case "admitting":
      if (type === "admission_selected") {
        return { id: "admitting.admission_selected.admitted", to: "admitted" };
      }
      if (type === "admission_blocked") {
        return { id: "admitting.admission_blocked.held", to: "held" };
      }
      return null;
    default:
      return null;
  }
}
