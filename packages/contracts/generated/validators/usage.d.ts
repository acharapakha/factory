import type { ErrorObject } from "ajv";
import type { MeasurementQuality } from "../types/usage/MeasurementQuality.ts";
import type { ObservationDisposition } from "../types/usage/ObservationDisposition.ts";
import type { QuotaObservation } from "../types/usage/QuotaObservation.ts";
import type { QuotaQuery } from "../types/usage/QuotaQuery.ts";
import type { QuotaState } from "../types/usage/QuotaState.ts";
import type { QuotaTurn } from "../types/usage/QuotaTurn.ts";
import type { QuotaWindow } from "../types/usage/QuotaWindow.ts";
import type { SpendRollup } from "../types/usage/SpendRollup.ts";
import type { SpendTotal } from "../types/usage/SpendTotal.ts";
import type { UsageEntry } from "../types/usage/UsageEntry.ts";
import type { UsageQuantity } from "../types/usage/UsageQuantity.ts";

/** A standalone Ajv validator: a type guard that leaves its errors on the function. */
interface Validator<T> {
  (data: unknown): data is T;
  errors?: ErrorObject[] | null;
}

export declare const validateMeasurementQuality: Validator<MeasurementQuality>;
export declare const validateObservationDisposition: Validator<ObservationDisposition>;
export declare const validateQuotaObservation: Validator<QuotaObservation>;
export declare const validateQuotaQuery: Validator<QuotaQuery>;
export declare const validateQuotaState: Validator<QuotaState>;
export declare const validateQuotaTurn: Validator<QuotaTurn>;
export declare const validateQuotaWindow: Validator<QuotaWindow>;
export declare const validateSpendRollup: Validator<SpendRollup>;
export declare const validateSpendTotal: Validator<SpendTotal>;
export declare const validateUsageEntry: Validator<UsageEntry>;
export declare const validateUsageQuantity: Validator<UsageQuantity>;
