import type { Id } from "../common/Id.ts";
import type { ItemId } from "../common/ItemId.ts";

/**
 * The desk recorded a decision for an escalated check-in. The item verifies the decision before acting.
 */
export interface CheckInAnsweredSignal {
  itemId: ItemId;
  triggerId: Id;
  decisionRef: Id;
}
