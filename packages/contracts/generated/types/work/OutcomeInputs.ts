import type { Id } from "../common/Id.ts";
import type { ItemId } from "../common/ItemId.ts";
import type { ArchitectureOutcome } from "../work/ArchitectureOutcome.ts";

/**
 * The input of knowledge.recordAdr.v1: the architecture outcome to record, for one revision of an item.
 */
export interface OutcomeInputs {
  itemId: ItemId;
  revision: Id;
  outcome: ArchitectureOutcome;
}
