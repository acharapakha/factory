import type { Money } from "../common/Money.ts";
import type { MeasurementQuality } from "../usage/MeasurementQuality.ts";

/**
 * A total in one currency at one measurement quality. Totals of different currencies or qualities are never added together, so a list of them is keyed by (currency, measurementQuality) (rule keys-distinct).
 */
export interface SpendTotal {
  total: Money;
  measurementQuality: MeasurementQuality;
}
