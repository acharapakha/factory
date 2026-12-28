import type { ItemId } from "../common/ItemId.ts";

export type RepairStart =
  | {
      variant: "started";
      repairItemId: ItemId;
    }
  | {
      variant: "refused";
      reason: "ineligible" | "draining" | "evidence_changed" | "unproved";
    };
