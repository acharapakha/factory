import type { ItemId } from "../common/ItemId.ts";

/**
 * Page through open steps for the current principal.
 */
export interface HumanStepListInput {
  itemId?: ItemId;
  state?: "open";
  limit?: number;
  cursor?: string;
}
