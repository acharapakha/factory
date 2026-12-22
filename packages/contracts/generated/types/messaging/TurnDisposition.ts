import type { Fence } from "../common/Fence.ts";
import type { Id } from "../common/Id.ts";
import type { Instant } from "../common/Instant.ts";
import type { Labels } from "../common/Labels.ts";
import type { LogicalTurn } from "../common/LogicalTurn.ts";

/**
 * The stored result of a committed turn, returned unchanged to a duplicate commit. labels is the snapshot of the authoritative context labels and sources that stamped the turn's outbound messages; it is never cleared.
 */
export interface TurnDisposition {
  logicalTurn: LogicalTurn;
  checkpointId: Id;
  committedFence: Fence;
  consumedDeliveryIds: Id[];
  postedMessageIds: Id[];
  evidenceIds: Id[];
  labels: Labels;
  outcomeRef: Id;
  committedAt: Instant;
}
