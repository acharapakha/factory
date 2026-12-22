import type { Id } from "../common/Id.ts";
import type { ItemId } from "../common/ItemId.ts";

/**
 * A linked item's terminal outcome, with one typed disposition per waiting item: resume with updated criteria and inputs, or superseded by other items. Each waiter appears once (rule ids-distinct), is not the source item and is not superseded by itself (rule linked-outcome in src/rules-work.ts). A waiter left out ends unresolved.
 */
export interface LinkedOutcome {
  sourceItemId: ItemId;
  outcomeRef: Id;
  waitingItems: {
    itemId: ItemId;
    disposition:
      | {
          variant: "resume";
          criteriaRef: Id;
          inputRefs: Id[];
        }
      | {
          variant: "superseded_by";
          /**
           * @minItems 1
           */
          itemIds: ItemId[];
        };
  }[];
}
