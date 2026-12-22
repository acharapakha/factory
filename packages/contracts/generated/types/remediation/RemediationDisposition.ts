import type { Id } from "../common/Id.ts";
import type { Instant } from "../common/Instant.ts";
import type { RunId } from "../common/RunId.ts";

/**
 * Result of a remediation activity: the remediation record ID, current secret remediation state, completion timestamp, affected run IDs, ledger entries still to tombstone, and optional rotation check outcome.
 */
export interface RemediationDisposition {
  remediationId: Id;
  state:
    | "clean"
    | "quarantined"
    | "contained"
    | "rotated_verified"
    | "tombstoned"
    | "derived_rebuilt"
    | "closed"
    | "cleared_false_positive";
  completedAt: Instant;
  affectedRunIds: RunId[];
  remaining: Id[];
  rotation?: "verified" | "still_active";
}
