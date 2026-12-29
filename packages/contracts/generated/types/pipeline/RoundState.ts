import type { Id } from "../common/Id.ts";
import type { ItemState } from "../pipeline/ItemState.ts";

/**
 * Stored item position, owner decision and last finished change before a new round.
 */
export interface RoundState {
  status: ItemState;
  revision: number;
  denied: boolean;
  /**
   * Whether the stored route has reached implementation.
   */
  implemented?: boolean;
  headRevision?: Id;
}
