import type { Id } from "../common/Id.ts";
import type { ItemId } from "../common/ItemId.ts";
import type { RunId } from "../common/RunId.ts";

/**
 * An authenticated project read. The client supplies its own origin.
 */
export interface DeskLink {
  operationId:
    | "GetInbox"
    | "GetInboxEntry"
    | "GetEntryEvidence"
    | "GetConversation"
    | "GetApproval"
    | "GetApprovalChallenge"
    | "ListHumanSteps"
    | "GetHumanStep";
  targetId: Id;
  itemId?: ItemId;
  runId?: RunId;
}
