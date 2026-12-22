import type { Fence } from "../common/Fence.ts";
import type { Id } from "../common/Id.ts";
import type { LogicalTurn } from "../common/LogicalTurn.ts";
import type { RequestIdentity } from "../common/RequestIdentity.ts";

/**
 * The checkpoint command of one logical turn, under the current fence. It lists the consumed deliveries and the adopted staged requests explicitly (stagedRequestIds is required, empty when the turn staged nothing); every listed request belongs to this logical turn (rule staged-in-turn in src/rules.ts). Unlisted staged rows of the turn are abandoned by the same transaction.
 */
export interface TurnCommit {
  logicalTurn: LogicalTurn;
  fence: Fence;
  checkpointId: Id;
  batchId?: Id;
  consumedDeliveryIds: Id[];
  stagedRequestIds: RequestIdentity[];
  journalRef: Id;
  evidenceIds: Id[];
  outcomeRef: Id;
}
