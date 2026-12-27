import type { ItemId } from "../common/ItemId.ts";
import type { SpendMonth } from "../usage/SpendMonth.ts";
import type { SpendSubtotal } from "../usage/SpendSubtotal.ts";

/**
 * One start with its own limit. An item without a ticket has no try number.
 */
export interface SpendStart {
  itemId: ItemId;
  tryNumber: number | null;
  total: SpendSubtotal;
  months: SpendMonth[];
  /**
   * Last admission settings or the latest project settings before admission. Null if unavailable or invalid.
   */
  limit: {
    unit: "USD" | "tokens" | (string & {});
    amount: string;
    hard: boolean;
  } | null;
  state: "below" | "warning" | "reached" | "unknown" | (string & {});
  /**
   * Distinct warning fractions reached by reported usage before rounding.
   */
  crossed: number[];
}
