import {
  type ActorRef,
  type AssignmentId,
  type AttemptId,
  type Id,
  type ItemId,
  type LeaseForceReleasedEvent,
  type LeaseQuarantinedEvent,
  type LeaseReleasePendingEvent,
  type RunId,
  validateId,
} from "@acharapakha/factory-contracts";
import { err, ok, type Transition } from "@acharapakha/factory-kernel";
import { type Builder, type InvalidTransition, machine, type Next } from "./machine.ts";
import {
  type EventOf,
  type FromOf,
  type ToOf,
  type VerificationLeaseGuard,
  type VerificationLeaseTransitionId,
  verificationLeaseStep,
} from "./machines/verification_lease.generated.ts";

interface Slot {
  readonly leaseId: Id;
  readonly resourceId: Id;
  readonly slotIndex: number;
  readonly leaseGeneration: number;
}

interface Work {
  readonly itemId: ItemId;
  readonly assignmentId: AssignmentId;
}

interface RunHolder extends Work {
  readonly kind: "run";
  readonly runId: RunId;
  readonly attemptId: AttemptId;
  readonly fenceGeneration: number;
}

interface WorkflowHolder extends Work {
  readonly kind: "workflow";
  readonly verificationRef: Id;
}

type ReleaseReason = LeaseReleasePendingEvent["releaseReason"];
type UntimedRelease = Exclude<ReleaseReason, "hold_deadline" | "lease_expired">;
type FailureReason = LeaseQuarantinedEvent["failureReason"];
type ForceReason = LeaseForceReleasedEvent["reason"];

type PendingHold = {
  readonly releaseReason: "hold_deadline";
  readonly expiryObservedAt: number;
  readonly holder: WorkflowHolder;
  readonly ttlMs: number;
  readonly previousHoldDeadline: number;
};

interface Claim {
  readonly resetAttemptId: string;
  readonly resetClaimOwner: Id;
  readonly claimExpiresAt: number;
}

export type LeaseState = Slot &
  (
    | { readonly tag: "held_by_run"; readonly holder: RunHolder; readonly ttlMs: number; readonly expiresAt: number }
    | {
        readonly tag: "held_for_verification";
        readonly holder: WorkflowHolder;
        readonly ttlMs: number;
        readonly expiresAt: number;
        readonly holdDeadline: number;
      }
    | ({ readonly tag: "release_pending"; readonly itemId: ItemId } & (
        | PendingHold
        | { readonly releaseReason: "lease_expired"; readonly expiryObservedAt: number }
        | { readonly releaseReason: UntimedRelease; readonly verificationRef?: Id }
      ))
    | ({ readonly tag: "resetting"; readonly startedAt: number } & Claim)
    | {
        readonly tag: "quarantined";
        readonly resetAttemptId: string;
        readonly failureReason: FailureReason;
        readonly quarantinedAt: number;
      }
    | { readonly tag: "available"; readonly resetVerifiedAt: number }
  );

/** The caller resolves the actor, owner authorization and citation before applying an owner event. */
interface OwnerProof {
  readonly actor: ActorRef;
  readonly ownerAuthorized: boolean;
  readonly citationRef: Id;
}

type WaitEvent = { readonly type: "run_enters_wait" } & (
  | { readonly stageDeclaresHold: false }
  | {
      readonly stageDeclaresHold: true;
      readonly verificationRef: Id;
      readonly now: number;
      readonly maxWaitHoldMs: number;
    }
);

interface ResetResult {
  readonly leaseGeneration: number;
  readonly resetAttemptId: string;
  readonly now: number;
}

export type LeaseEvent =
  | {
      readonly type: "lease_renewed";
      readonly leaseGeneration: number;
      readonly now: number;
      readonly newExpiresAt: number;
    }
  | { readonly type: "holder_released"; readonly leaseGeneration: number }
  | { readonly type: "lease_expired"; readonly now: number }
  | WaitEvent
  | { readonly type: "holder_fenced" }
  | { readonly type: "run_ended" }
  | { readonly type: "renew_due"; readonly now: number }
  | { readonly type: "hold_deadline"; readonly now: number }
  | { readonly type: "verification_done" }
  | ({
      readonly type: "extension_authorized";
      readonly now: number;
      readonly maxWaitHoldMs: number;
      readonly newHoldDeadline: number;
      readonly leaseGeneration: number;
    } & OwnerProof)
  | ({ readonly type: "reset_started"; readonly now: number; readonly leaseGeneration: number } & Claim)
  | ({
      readonly type: "reset_verified";
      readonly accessRevoked: boolean;
      readonly enforcedMinGeneration: number;
    } & ResetResult)
  | ({ readonly type: "reset_failed"; readonly reason: FailureReason } & ResetResult)
  | ({
      readonly type: "force_release";
      readonly now: number;
      readonly leaseGeneration: number;
      readonly reason: ForceReason;
    } & Claim &
      OwnerProof);

type LeaseFact =
  | "lease_renewed"
  | "lease_release_pending"
  | "lease_expired"
  | "lease_holder_fenced"
  | "verification_hold_started"
  | "verification_hold_expired"
  | "verification_hold_extended"
  | "lease_reset_verified"
  | "lease_quarantined";

export type LeaseEffect =
  | { readonly kind: "record_fact"; readonly fact: LeaseFact }
  | { readonly kind: "record_fact"; readonly fact: "lease_force_released"; readonly reason: ForceReason }
  | { readonly kind: "update_expiry"; readonly expiresAt: number }
  | { readonly kind: "bump_resource_fence" }
  | { readonly kind: "revoke_holder_access" }
  | { readonly kind: "issue_workflow_access" }
  | { readonly kind: "schedule_reset" }
  | ({ readonly kind: "run_fenced_reset"; readonly resetAttemptId: string } & Slot)
  | { readonly kind: "promote_next_waiter"; readonly resourceId: Id };

type Held = Extract<LeaseState, { tag: "held_by_run" | "held_for_verification" }>;
type Pending = Extract<LeaseState, { tag: "release_pending" }>;
type Resetting = Extract<LeaseState, { tag: "resetting" }>;

const at = ({ leaseId, resourceId, slotIndex, leaseGeneration }: Slot): Slot => ({
  leaseId,
  resourceId,
  slotIndex,
  leaseGeneration,
});

function time(value: number): boolean {
  return Number.isSafeInteger(value) && value >= 0;
}

function positive(value: number): boolean {
  return Number.isSafeInteger(value) && value > 0;
}

function uuid(value: string): boolean {
  return typeof value === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(value);
}

function bounded(now: number, deadline: number, max: number): boolean {
  return time(now) && time(deadline) && positive(max) && deadline > now && deadline - now <= max;
}

function renewalExpiry(s: Extract<Held, { tag: "held_for_verification" }>, now: number): number {
  return Math.min(now + s.ttlMs, s.holdDeadline);
}

function isOwner(e: OwnerProof): boolean {
  return (
    e.actor?.kind === "human" &&
    e.ownerAuthorized === true &&
    validateId(e.actor.actorId) &&
    validateId(e.actor.instanceId) &&
    validateId(e.citationRef)
  );
}

function validClaim(e: Claim & { readonly now: number }): boolean {
  return (
    uuid(e.resetAttemptId) &&
    validateId(e.resetClaimOwner) &&
    time(e.now) &&
    time(e.claimExpiresAt) &&
    e.claimExpiresAt > e.now
  );
}

function sameReset(s: Resetting, e: ResetResult): boolean {
  return (
    uuid(s.resetAttemptId) &&
    s.resetAttemptId === e.resetAttemptId &&
    s.leaseGeneration === e.leaseGeneration &&
    time(e.now) &&
    e.now >= s.startedAt
  );
}

const failureReasons: Readonly<Record<FailureReason, true>> = {
  revocation_failed: true,
  reset_failed: true,
  reset_claim_expired_ambiguous: true,
  hook_authorization_denied: true,
};

const forceReasons: Readonly<Record<ForceReason, true>> = {
  owner_verified_clean: true,
  manual_reset_completed: true,
  incident_recovery: true,
};

const guards: Record<VerificationLeaseGuard, (s: LeaseState, e: LeaseEvent) => boolean> = {
  stage_declares_hold: (_s, e) => e.type === "run_enters_wait" && e.stageDeclaresHold === true,
  lease_gen_matches_and_not_expired: (s, e) =>
    s.tag === "held_by_run" &&
    e.type === "lease_renewed" &&
    e.leaseGeneration === s.leaseGeneration &&
    time(e.now) &&
    e.now < s.expiresAt &&
    time(e.newExpiresAt) &&
    e.newExpiresAt >= s.expiresAt,
  lease_gen_matches: (s, e) => e.type === "holder_released" && e.leaseGeneration === s.leaseGeneration,
  now_at_or_after_expiry: (s, e) =>
    s.tag === "held_by_run" && e.type === "lease_expired" && time(e.now) && e.now >= s.expiresAt,
  before_hold_deadline: (s, e) =>
    s.tag === "held_for_verification" &&
    e.type === "renew_due" &&
    time(e.now) &&
    e.now < s.holdDeadline &&
    renewalExpiry(s, e.now) >= s.expiresAt,
  owner_extension_for_expired_hold: (s, e) =>
    s.tag === "release_pending" &&
    s.releaseReason === "hold_deadline" &&
    positive(s.ttlMs) &&
    time(s.previousHoldDeadline) &&
    e.type === "extension_authorized" &&
    isOwner(e) &&
    e.now >= s.previousHoldDeadline &&
    bounded(e.now, e.newHoldDeadline, e.maxWaitHoldMs) &&
    positive(e.leaseGeneration) &&
    e.leaseGeneration > s.leaseGeneration,
  reset_attempt_and_revocation_verified: (s, e) =>
    s.tag === "resetting" &&
    e.type === "reset_verified" &&
    sameReset(s, e) &&
    e.now < s.claimExpiresAt &&
    e.accessRevoked === true &&
    positive(e.enforcedMinGeneration) &&
    e.enforcedMinGeneration > s.leaseGeneration,
  actor_is_human_owner: (s, e) =>
    s.tag === "quarantined" &&
    e.type === "force_release" &&
    isOwner(e) &&
    validClaim(e) &&
    e.now >= s.quarantinedAt &&
    e.resetAttemptId !== s.resetAttemptId &&
    positive(e.leaseGeneration) &&
    e.leaseGeneration > s.leaseGeneration &&
    Object.hasOwn(forceReasons, e.reason),
};

function fact(name: LeaseFact): LeaseEffect {
  return { kind: "record_fact", fact: name };
}

function pending(s: Held) {
  return { ...at(s), tag: "release_pending" as const, itemId: s.holder.itemId };
}

function releaseEffects(name: LeaseFact, fence: boolean): readonly LeaseEffect[] {
  const effects: LeaseEffect[] = [{ kind: "revoke_holder_access" }, fact(name), { kind: "schedule_reset" }];
  if (fence) effects.unshift({ kind: "bump_resource_fence" });
  return effects;
}

function release(
  s: Held,
  releaseReason: UntimedRelease,
  name: LeaseFact = "lease_release_pending",
  fence = false,
): Next<Pending, LeaseEffect> {
  return {
    state: {
      ...pending(s),
      releaseReason,
      ...(s.tag === "held_for_verification" ? { verificationRef: s.holder.verificationRef } : {}),
    },
    effects: releaseEffects(name, fence),
  };
}

function resetting(s: Slot, e: Claim & { readonly now: number }): Next<Resetting, LeaseEffect> {
  return {
    state: {
      ...at(s),
      tag: "resetting",
      resetAttemptId: e.resetAttemptId,
      resetClaimOwner: e.resetClaimOwner,
      startedAt: e.now,
      claimExpiresAt: e.claimExpiresAt,
    },
    effects: [{ kind: "run_fenced_reset", ...at(s), resetAttemptId: e.resetAttemptId }],
  };
}

type Build<K extends VerificationLeaseTransitionId> = Builder<
  LeaseState,
  LeaseEvent,
  LeaseEffect,
  FromOf<K>,
  EventOf<K>,
  ToOf<K>
>;
const build: { [K in VerificationLeaseTransitionId]: Build<K> } = {
  "held_by_run.lease_renewed.held_by_run": (s, e) => ({
    state: { ...s, expiresAt: e.newExpiresAt },
    effects: [{ kind: "update_expiry", expiresAt: e.newExpiresAt }, fact("lease_renewed")],
  }),
  "held_by_run.holder_released.release_pending": (s) => release(s, "holder_released"),
  "held_by_run.lease_expired.release_pending": (s, e) => ({
    state: { ...pending(s), releaseReason: "lease_expired", expiryObservedAt: e.now },
    effects: releaseEffects("lease_expired", true),
  }),
  "held_by_run.run_enters_wait.held_for_verification": (s, e) => {
    // The guard selects a declared hold, and the entry point validates its payload.
    if (!e.stageDeclaresHold) throw new Error("Missing declared verification hold");
    const holdDeadline = e.now + e.maxWaitHoldMs;
    const { itemId, assignmentId } = s.holder;
    return {
      state: {
        ...at(s),
        tag: "held_for_verification",
        ttlMs: s.ttlMs,
        holdDeadline,
        expiresAt: Math.min(s.expiresAt, holdDeadline),
        holder: { kind: "workflow", itemId, assignmentId, verificationRef: e.verificationRef },
      },
      effects: [fact("verification_hold_started")],
    };
  },
  "held_by_run.run_enters_wait.release_pending": (s) => release(s, "run_enters_wait"),
  "held_by_run.holder_fenced.release_pending": (s) => release(s, "holder_fenced", "lease_holder_fenced", true),
  "held_by_run.run_ended.release_pending": (s) => release(s, "run_ended"),
  "held_for_verification.renew_due.held_for_verification": (s, e) => {
    const expiresAt = renewalExpiry(s, e.now);
    return { state: { ...s, expiresAt }, effects: [{ kind: "update_expiry", expiresAt }, fact("lease_renewed")] };
  },
  "held_for_verification.hold_deadline.release_pending": (s, e) => ({
    state: {
      ...pending(s),
      releaseReason: "hold_deadline",
      expiryObservedAt: e.now,
      holder: s.holder,
      ttlMs: s.ttlMs,
      previousHoldDeadline: s.holdDeadline,
    },
    effects: releaseEffects("verification_hold_expired", true),
  }),
  "held_for_verification.verification_done.release_pending": (s) => release(s, "verification_done"),
  "release_pending.extension_authorized.held_for_verification": (s, e) => {
    if (s.releaseReason !== "hold_deadline") throw new Error("Missing expired verification hold");
    return {
      state: {
        ...at(s),
        tag: "held_for_verification",
        holder: s.holder,
        ttlMs: s.ttlMs,
        leaseGeneration: e.leaseGeneration,
        holdDeadline: e.newHoldDeadline,
        expiresAt: Math.min(e.now + s.ttlMs, e.newHoldDeadline),
      },
      effects: [{ kind: "bump_resource_fence" }, { kind: "issue_workflow_access" }, fact("verification_hold_extended")],
    };
  },
  "release_pending.reset_started.resetting": resetting,
  "resetting.reset_verified.available": (s, e) => ({
    state: { ...at(s), tag: "available", resetVerifiedAt: e.now },
    effects: [fact("lease_reset_verified"), { kind: "promote_next_waiter", resourceId: s.resourceId }],
  }),
  "resetting.reset_failed.quarantined": (s, e) => ({
    state: {
      ...at(s),
      tag: "quarantined",
      resetAttemptId: s.resetAttemptId,
      failureReason: e.reason,
      quarantinedAt: e.now,
    },
    effects: [fact("lease_quarantined")],
  }),
  "quarantined.force_release.resetting": (s, e) => {
    const next = resetting({ ...at(s), leaseGeneration: e.leaseGeneration }, e);
    return {
      state: next.state,
      effects: [
        { kind: "bump_resource_fence" },
        { kind: "record_fact", fact: "lease_force_released", reason: e.reason },
        ...next.effects,
      ],
    };
  },
};

const reduce: Transition<LeaseState, LeaseEvent, LeaseEffect, InvalidTransition> = machine(
  verificationLeaseStep,
  guards,
  build,
);

function reject(s: LeaseState, e: LeaseEvent) {
  return err({ rejected: "invalid_transition" as const, state: s, event: e });
}

export const leaseTransition: Transition<LeaseState, LeaseEvent, LeaseEffect, InvalidTransition> = (s, e) => {
  if (!validateId(s.leaseId) || !validateId(s.resourceId) || !time(s.slotIndex) || !positive(s.leaseGeneration))
    return reject(s, e);
  if (s.tag === "held_by_run" || s.tag === "held_for_verification") {
    if (!positive(s.ttlMs) || !time(s.expiresAt)) return reject(s, e);
  }
  if (s.tag === "held_for_verification" && (!time(s.holdDeadline) || s.expiresAt > s.holdDeadline)) return reject(s, e);

  switch (e.type) {
    case "run_enters_wait":
      if (e.stageDeclaresHold === true) {
        if (
          s.tag !== "held_by_run" ||
          !validateId(e.verificationRef) ||
          !time(e.now) ||
          e.now >= s.expiresAt ||
          !positive(e.maxWaitHoldMs) ||
          !time(e.now + e.maxWaitHoldMs)
        )
          return reject(s, e);
      } else if (e.stageDeclaresHold !== false) return reject(s, e);
      break;
    case "hold_deadline":
      if (s.tag !== "held_for_verification" || !time(e.now) || e.now < s.holdDeadline) return reject(s, e);
      break;
    case "reset_started":
      if (
        s.tag !== "release_pending" ||
        e.leaseGeneration !== s.leaseGeneration ||
        !validClaim(e) ||
        ((s.releaseReason === "lease_expired" || s.releaseReason === "hold_deadline") &&
          (!time(s.expiryObservedAt) || e.now < s.expiryObservedAt)) ||
        (s.releaseReason === "hold_deadline" && (!time(s.previousHoldDeadline) || e.now < s.previousHoldDeadline))
      )
        return reject(s, e);
      break;
    case "reset_failed":
      if (s.tag !== "resetting" || !sameReset(s, e) || !Object.hasOwn(failureReasons, e.reason)) return reject(s, e);
      break;
  }
  return reduce(s, e);
};

/** Apply the due expiry, if any, using the caller's clock. */
export function expiryTransition(state: LeaseState, now: number) {
  if (!time(now)) return err("invalid_request" as const);
  switch (state.tag) {
    case "held_by_run":
      if (!time(state.expiresAt)) return err("invalid_request" as const);
      if (now >= state.expiresAt) return leaseTransition(state, { type: "lease_expired", now });
      break;
    case "held_for_verification":
      if (!time(state.holdDeadline)) return err("invalid_request" as const);
      if (now >= state.holdDeadline) return leaseTransition(state, { type: "hold_deadline", now });
      break;
    case "resetting":
      if (!time(state.claimExpiresAt)) return err("invalid_request" as const);
      if (now >= state.claimExpiresAt) {
        return leaseTransition(state, {
          type: "reset_failed",
          reason: "reset_claim_expired_ambiguous",
          now,
          leaseGeneration: state.leaseGeneration,
          resetAttemptId: state.resetAttemptId,
        });
      }
      break;
  }
  return ok(null);
}
