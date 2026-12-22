import type { Instant } from "../common/Instant.ts";
import type { RunId } from "../common/RunId.ts";

/**
 * Result of remediation.quarantine.v1: restricted to the states reachable by quarantine steps (quarantined, contained, or cleared_false_positive), never clean or any post-containment state.
 */
export interface QuarantineDisposition {
  remediationId: string;
  state: "quarantined" | "contained" | "cleared_false_positive";
  completedAt: Instant;
  affectedRunIds: RunId[];
  remaining: string[];
}
