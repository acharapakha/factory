import type { ItemId } from "../common/ItemId.ts";

export type RepairStart =
  | {
      variant: "started";
      repairItemId: ItemId;
    }
  | {
      variant: "refused";
      reason: "ineligible" | "admission_closed" | "draining" | "update_waiting" | "evidence_changed" | "unproved";
    };
