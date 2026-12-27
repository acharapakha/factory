import type { SpendSubtotal } from "../usage/SpendSubtotal.ts";

/**
 * UTC month of admission, falling back to report receipt, then null when neither time is known.
 */
export interface SpendMonth {
  month: string | null;
  total: SpendSubtotal;
}
