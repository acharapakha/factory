import type { Id } from "../common/Id.ts";
import type { Instant } from "../common/Instant.ts";

/**
 * Result of a remediation activity: the remediation record ID, state and completion timestamp.
 */
export interface RemediationDisposition {
  remediationId: Id;
  state: "applied" | "verified" | "pending";
  completedAt: Instant;
}
