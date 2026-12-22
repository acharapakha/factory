// generated from machines/steer_compliance.machine.json by `sim gen`; do not edit

export const STEER_COMPLIANCE_STATES = [
  "open",
  "satisfied",
  "disputed",
  "superseded",
] as const;
export const STEER_COMPLIANCE_FINAL = [
  "satisfied",
  "disputed",
  "superseded",
] as const;
export const STEER_COMPLIANCE_EVENTS = [
  "verified_compliant",
  "violation_found",
  "newer_contradicting_steer",
] as const;
export const STEER_COMPLIANCE_GUARDS = [] as const;

export type SteerComplianceTag = (typeof STEER_COMPLIANCE_STATES)[number];
export type SteerComplianceEventType = (typeof STEER_COMPLIANCE_EVENTS)[number];
export type SteerComplianceGuard = (typeof STEER_COMPLIANCE_GUARDS)[number];
export type SteerComplianceTransitionId =
  | "open.verified_compliant.satisfied"
  | "open.violation_found.disputed"
  | "open.newer_contradicting_steer.superseded";

export const STEER_COMPLIANCE_INITIAL = "open" satisfies SteerComplianceTag;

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
export function steerComplianceStep(
  tag: SteerComplianceTag,
  type: SteerComplianceEventType,
  _guard: (g: SteerComplianceGuard) => boolean,
): { id: SteerComplianceTransitionId; to: SteerComplianceTag } | null {
  switch (tag) {
    case "open":
      if (type === "verified_compliant") {
        return { id: "open.verified_compliant.satisfied", to: "satisfied" };
      }
      if (type === "violation_found") {
        return { id: "open.violation_found.disputed", to: "disputed" };
      }
      if (type === "newer_contradicting_steer") {
        return { id: "open.newer_contradicting_steer.superseded", to: "superseded" };
      }
      return null;
    default:
      return null;
  }
}
