import type { Id } from "../common/Id.ts";
import type { ItemId } from "../common/ItemId.ts";
import type { ProjectId } from "../common/ProjectId.ts";
import type { SpendTotal } from "../usage/SpendTotal.ts";
import type { UsageQuantity } from "../usage/UsageQuantity.ts";

/**
 * The spend of an item (own) or of its spawn lineage from that root (chain), at one consistent snapshot (asOfCursor). Members are deduplicated and include the root; an own rollup has the root alone, and every per-item entry and component names a member (rule spend-members). Currencies, units and qualities stay separate (rule keys-distinct). An unavailable cost is listed as an unavailable component, never counted as zero, and a rollup with an unavailable cost, a hidden member or a corrupt cycle is incomplete and says why, so a partial view never passes as a complete total (rule spend-completeness).
 */
export interface SpendRollup {
  projectId: ProjectId;
  rootItemId: ItemId;
  asOfCursor: Id;
  scope: "own" | "chain";
  /**
   * @minItems 1
   */
  includedItemIds: ItemId[];
  byItem: {
    itemId: ItemId;
    totalsByCurrency: SpendTotal[];
    quantitiesByUnit: UsageQuantity[];
  }[];
  totalsByCurrency: SpendTotal[];
  quantitiesByUnit: UsageQuantity[];
  /**
   * The usage entries whose quantity or cost is estimated.
   */
  estimatedComponents: {
    itemId: ItemId;
    usageId: Id;
  }[];
  /**
   * The usage entries whose cost is unknown; none of them is counted in a total.
   */
  unavailableComponents: {
    itemId: ItemId;
    usageId: Id;
  }[];
  completeness: "complete" | "incomplete";
  /**
   * Why the rollup is incomplete; empty exactly when it is complete.
   */
  gaps: ("unavailable_cost" | "hidden_members" | "corrupt_cycle")[];
  evidenceRefs: Id[];
}
