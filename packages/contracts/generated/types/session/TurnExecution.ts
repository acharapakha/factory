import type { Digest } from "../common/Digest.ts";
import type { Fence } from "../common/Fence.ts";
import type { Id } from "../common/Id.ts";
import type { LogicalTurn } from "../common/LogicalTurn.ts";
import type { RequestIdentity } from "../common/RequestIdentity.ts";

/**
 * Run the reserved logical turn once under this fence. An identical retry is the same invocation. Changed input for that turn and fence conflicts. Never relaunch on uncertain dispatch. After native adoption, the new fence starts a new invocation on the same batch, with possiblySeen set when prior disclosure is possible. Reject superseded fences. Verify the canonical digest of TurnContent before use.
 */
export interface TurnExecution {
  logicalTurn: LogicalTurn;
  fence: Fence;
  batchId: Id;
  objectiveRef: Id;
  /**
   * The bound deliveries in presentation order.
   */
  deliveryIds: Id[];
  turnContentDigest: Digest;
  possiblySeen: boolean;
  abandonedStagedRequests?: RequestIdentity[];
}
