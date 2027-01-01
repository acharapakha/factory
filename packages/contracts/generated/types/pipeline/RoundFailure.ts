import type { Id } from "../common/Id.ts";
import type { Instant } from "../common/Instant.ts";

/**
 * Consecutive attempts that ended at the same step for the same reason.
 */
export interface RoundFailure {
  reason: Id;
  count: number;
  firstAt: Instant;
  latestAt: Instant;
}
