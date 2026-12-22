import type { AssignmentId } from "../common/AssignmentId.ts";
import type { Id } from "../common/Id.ts";
import type { Instant } from "../common/Instant.ts";
import type { ItemId } from "../common/ItemId.ts";
import type { RunId } from "../common/RunId.ts";

/**
 * Current state of one lease, including its fencing generation, holder identity, expiry, optional verification hold deadline and non-secret access handle reference.
 */
export interface LeaseStatus {
  leaseId: Id;
  /**
   * @minItems 1
   */
  resourceIds: Id[];
  leaseGeneration: number;
  state: "held_by_run" | "held_for_verification" | "release_pending" | "resetting" | "available" | "quarantined";
  holderKind?: "run" | "workflow";
  holderRunId?: RunId;
  itemId?: ItemId;
  assignmentId?: AssignmentId;
  verificationRef?: Id;
  expiresAt?: Instant;
  holdDeadline?: Instant;
  accessHandleRef?: Id;
  queueDepth: number;
  failureReason?: "revocation_failed" | "reset_failed" | "reset_claim_expired_ambiguous" | "hook_authorization_denied";
  updatedAt: Instant;
}
