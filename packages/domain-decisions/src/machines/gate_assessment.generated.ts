// generated from machines/gate_assessment.machine.json by `sim gen`; do not edit

export const GATE_ASSESSMENT_STATES = [
  "loading",
  "ruling",
  "failed",
  "owner_required",
] as const;
export const GATE_ASSESSMENT_FINAL = [
  "failed",
  "owner_required",
] as const;
export const GATE_ASSESSMENT_EVENTS = [
  "inputs_loaded",
  "rules_applied",
] as const;
export const GATE_ASSESSMENT_GUARDS = [
  "inputs_bound",
  "blocking_finding",
] as const;

export type GateAssessmentTag = (typeof GATE_ASSESSMENT_STATES)[number];
export type GateAssessmentEventType = (typeof GATE_ASSESSMENT_EVENTS)[number];
export type GateAssessmentGuard = (typeof GATE_ASSESSMENT_GUARDS)[number];
export type GateAssessmentTransitionId =
  | "loading.inputs_loaded.ruling"
  | "loading.inputs_loaded.failed"
  | "ruling.rules_applied.failed"
  | "ruling.rules_applied.owner_required";

export const GATE_ASSESSMENT_INITIAL = "loading" satisfies GateAssessmentTag;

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
export function gateAssessmentStep(
  tag: GateAssessmentTag,
  type: GateAssessmentEventType,
  guard: (g: GateAssessmentGuard) => boolean,
): { id: GateAssessmentTransitionId; to: GateAssessmentTag } | null {
  switch (tag) {
    case "loading":
      if (type === "inputs_loaded") {
        if (guard("inputs_bound")) return { id: "loading.inputs_loaded.ruling", to: "ruling" };
        return { id: "loading.inputs_loaded.failed", to: "failed" };
      }
      return null;
    case "ruling":
      if (type === "rules_applied") {
        if (guard("blocking_finding")) return { id: "ruling.rules_applied.failed", to: "failed" };
        return { id: "ruling.rules_applied.owner_required", to: "owner_required" };
      }
      return null;
    default:
      return null;
  }
}
