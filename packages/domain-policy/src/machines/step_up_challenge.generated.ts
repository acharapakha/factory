// generated from machines/step_up_challenge.machine.json by `sim gen`; do not edit

export const STEP_UP_CHALLENGE_STATES = [
  "issued",
  "verified",
  "expired",
  "cancelled",
] as const;
export const STEP_UP_CHALLENGE_FINAL = [
  "verified",
  "expired",
  "cancelled",
] as const;
export const STEP_UP_CHALLENGE_EVENTS = [
  "proof_received",
  "verification_failed",
  "ttl_elapsed",
  "approval_closed",
] as const;
export const STEP_UP_CHALLENGE_GUARDS = [
  "proof_matches",
  "owner_locked_or_challenge_closed",
  "challenge_expired",
] as const;

export type StepUpChallengeTag = (typeof STEP_UP_CHALLENGE_STATES)[number];
export type StepUpChallengeEventType = (typeof STEP_UP_CHALLENGE_EVENTS)[number];
export type StepUpChallengeGuard = (typeof STEP_UP_CHALLENGE_GUARDS)[number];
export type StepUpChallengeTransitionId =
  | "issued.proof_received.verified"
  | "issued.verification_failed.cancelled"
  | "issued.verification_failed.expired"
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
      if (type === "proof_received") {
        if (guard("proof_matches")) return { id: "issued.proof_received.verified", to: "verified" };
        return null;
      }
      if (type === "verification_failed") {
        if (guard("owner_locked_or_challenge_closed")) return { id: "issued.verification_failed.cancelled", to: "cancelled" };
        if (guard("challenge_expired")) return { id: "issued.verification_failed.expired", to: "expired" };
        return null;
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
