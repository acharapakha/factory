// generated from machines/verification_lease.machine.json by `sim gen`; do not edit

export const VERIFICATION_LEASE_STATES = [
  "held_by_run",
  "held_for_verification",
  "release_pending",
  "resetting",
  "available",
  "quarantined",
] as const;
export const VERIFICATION_LEASE_FINAL = [
  "available",
] as const;
export const VERIFICATION_LEASE_EVENTS = [
  "run_enters_wait",
  "renew_due",
  "hold_deadline",
  "verification_done",
  "extension_authorized",
  "reset_started",
  "reset_verified",
  "reset_failed",
  "holder_fenced",
  "run_ended",
  "force_release",
  "lease_renewed",
  "holder_released",
  "lease_expired",
] as const;
export const VERIFICATION_LEASE_GUARDS = [
  "stage_declares_hold",
  "before_hold_deadline",
  "owner_extension_for_expired_hold",
  "reset_attempt_and_revocation_verified",
  "actor_is_human_owner",
  "lease_gen_matches_and_not_expired",
  "lease_gen_matches",
  "now_at_or_after_expiry",
] as const;

export type VerificationLeaseTag = (typeof VERIFICATION_LEASE_STATES)[number];
export type VerificationLeaseEventType = (typeof VERIFICATION_LEASE_EVENTS)[number];
export type VerificationLeaseGuard = (typeof VERIFICATION_LEASE_GUARDS)[number];
export type VerificationLeaseTransitionId =
  | "held_by_run.run_enters_wait.held_for_verification"
  | "held_by_run.run_enters_wait.release_pending"
  | "held_for_verification.renew_due.held_for_verification"
  | "held_for_verification.hold_deadline.release_pending"
  | "held_for_verification.verification_done.release_pending"
  | "release_pending.extension_authorized.held_for_verification"
  | "release_pending.reset_started.resetting"
  | "resetting.reset_verified.available"
  | "resetting.reset_failed.quarantined"
  | "held_by_run.holder_fenced.release_pending"
  | "held_by_run.run_ended.release_pending"
  | "quarantined.force_release.resetting"
  | "held_by_run.lease_renewed.held_by_run"
  | "held_by_run.holder_released.release_pending"
  | "held_by_run.lease_expired.release_pending";

export const VERIFICATION_LEASE_INITIAL = "held_by_run" satisfies VerificationLeaseTag;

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
export function verificationLeaseStep(
  tag: VerificationLeaseTag,
  type: VerificationLeaseEventType,
  guard: (g: VerificationLeaseGuard) => boolean,
): { id: VerificationLeaseTransitionId; to: VerificationLeaseTag } | null {
  switch (tag) {
    case "held_by_run":
      if (type === "run_enters_wait") {
        if (guard("stage_declares_hold")) return { id: "held_by_run.run_enters_wait.held_for_verification", to: "held_for_verification" };
        return { id: "held_by_run.run_enters_wait.release_pending", to: "release_pending" };
      }
      if (type === "holder_fenced") {
        return { id: "held_by_run.holder_fenced.release_pending", to: "release_pending" };
      }
      if (type === "run_ended") {
        return { id: "held_by_run.run_ended.release_pending", to: "release_pending" };
      }
      if (type === "lease_renewed") {
        if (guard("lease_gen_matches_and_not_expired")) return { id: "held_by_run.lease_renewed.held_by_run", to: "held_by_run" };
        return null;
      }
      if (type === "holder_released") {
        if (guard("lease_gen_matches")) return { id: "held_by_run.holder_released.release_pending", to: "release_pending" };
        return null;
      }
      if (type === "lease_expired") {
        if (guard("now_at_or_after_expiry")) return { id: "held_by_run.lease_expired.release_pending", to: "release_pending" };
        return null;
      }
      return null;
    case "held_for_verification":
      if (type === "renew_due") {
        if (guard("before_hold_deadline")) return { id: "held_for_verification.renew_due.held_for_verification", to: "held_for_verification" };
        return null;
      }
      if (type === "hold_deadline") {
        return { id: "held_for_verification.hold_deadline.release_pending", to: "release_pending" };
      }
      if (type === "verification_done") {
        return { id: "held_for_verification.verification_done.release_pending", to: "release_pending" };
      }
      return null;
    case "release_pending":
      if (type === "extension_authorized") {
        if (guard("owner_extension_for_expired_hold")) return { id: "release_pending.extension_authorized.held_for_verification", to: "held_for_verification" };
        return null;
      }
      if (type === "reset_started") {
        return { id: "release_pending.reset_started.resetting", to: "resetting" };
      }
      return null;
    case "resetting":
      if (type === "reset_verified") {
        if (guard("reset_attempt_and_revocation_verified")) return { id: "resetting.reset_verified.available", to: "available" };
        return null;
      }
      if (type === "reset_failed") {
        return { id: "resetting.reset_failed.quarantined", to: "quarantined" };
      }
      return null;
    case "quarantined":
      if (type === "force_release") {
        if (guard("actor_is_human_owner")) return { id: "quarantined.force_release.resetting", to: "resetting" };
        return null;
      }
      return null;
    default:
      return null;
  }
}
