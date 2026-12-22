import type { Instant } from "../common/Instant.ts";
import type { RunId } from "../common/RunId.ts";

/**
 * Result of remediation.tombstone.v1: restricted to rotated_verified (while ledger entries remain to tombstone) or tombstoned (once the last entry is tombstoned), never clean or closed.
 */
export interface TombstoneDisposition {
  remediationId: string;
  state: "rotated_verified" | "tombstoned";
  completedAt: Instant;
  affectedRunIds: RunId[];
  remaining: string[];
  rotation?: "verified";
}
