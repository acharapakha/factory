import type { MeasurementQuality } from "../usage/MeasurementQuality.ts";

/**
 * A quantity in one unit at one measurement quality. A list of them is keyed by (unit, measurementQuality) (rule keys-distinct).
 */
export interface UsageQuantity {
  unit: string;
  quantity: number;
  measurementQuality: MeasurementQuality;
}
