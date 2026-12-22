import type { Id } from "../common/Id.ts";
import type { ItemId } from "../common/ItemId.ts";

/**
 * The result of admitting an intake record. held is a reversible precondition (publication barrier, open blocker); refused_depth is a lineage refusal with its extension path. Neither creates an item. A repeated event returns already_admitted with the item it admitted, never a second item.
 */
export type AdmissionResult =
  | {
      variant: "admitted";
      itemId: ItemId;
      itemManifestRef: Id;
    }
  | {
      variant: "awaiting_input";
      questionRef: Id;
    }
  | {
      variant: "held";
      reasonRef: Id;
    }
  | {
      variant: "refused_depth";
      reasonRef: Id;
    }
  | {
      variant: "rejected";
      reasonRef: Id;
    }
  | {
      variant: "already_admitted";
      itemId: ItemId;
    };
