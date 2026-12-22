import type { ItemId } from "../common/ItemId.ts";

/**
 * Read spend for an item alone or for its chain of linked work.
 */
export interface UsageGetInput {
  itemId: ItemId;
  scope: "own" | "chain";
}
