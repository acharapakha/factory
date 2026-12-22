// generated from machines/step_up_challenge.machine.json by `sim gen`; do not edit

export const STEP_UP_CHALLENGE_STATES = [
  "issued",
  "verified",
  "locked",
  "expired",
  "cancelled",
] as const;
export const STEP_UP_CHALLENGE_FINAL = [
  "verified",
  "locked",
  "expired",
  "cancelled",
] as const;
export const STEP_UP_CHALLENGE_EVENTS = [
  "code_submitted",
  "ttl_elapsed",
  "approval_closed",
] as const;
export const STEP_UP_CHALLENGE_GUARDS = [
  "code_valid_unused_digest_matches",
  "attempts_left",
] as const;

export type StepUpChallengeTag = (typeof STEP_UP_CHALLENGE_STATES)[number];
export type StepUpChallengeEventType = (typeof STEP_UP_CHALLENGE_EVENTS)[number];
export type StepUpChallengeGuard = (typeof STEP_UP_CHALLENGE_GUARDS)[number];
export type StepUpChallengeTransitionId =
  | "issued.code_submitted.verified"
  | "issued.code_submitted.issued"
  | "issued.code_submitted.locked"
  | "issued.ttl_elapsed.expired"
  | "issued.approval_closed.cancelled";

export const STEP_UP_CHALLENGE_INITIAL = "issued" satisfies StepUpChallengeTag;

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
export function stepUpChallengeStep(
  tag: StepUpChallengeTag,
  type: StepUpChallengeEventType,
  guard: (g: StepUpChallengeGuard) => boolean,
): { id: StepUpChallengeTransitionId; to: StepUpChallengeTag } | null {
  switch (tag) {
    case "issued":
      if (type === "code_submitted") {
        if (guard("code_valid_unused_digest_matches")) return { id: "issued.code_submitted.verified", to: "verified" };
        if (guard("attempts_left")) return { id: "issued.code_submitted.issued", to: "issued" };
        return { id: "issued.code_submitted.locked", to: "locked" };
      }
      if (type === "ttl_elapsed") {
        return { id: "issued.ttl_elapsed.expired", to: "expired" };
      }
      if (type === "approval_closed") {
        return { id: "issued.approval_closed.cancelled", to: "cancelled" };
      }
      return null;
    default:
      return null;
  }
}
