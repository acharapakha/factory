import type { ErrorObject } from "ajv";
import type { ItemRunHistory } from "../types/usage/ItemRunHistory.ts";
import type { ItemRunSpend } from "../types/usage/ItemRunSpend.ts";
import type { MeasurementQuality } from "../types/usage/MeasurementQuality.ts";
import type { ObservationDisposition } from "../types/usage/ObservationDisposition.ts";
import type { ProjectSpend } from "../types/usage/ProjectSpend.ts";
import type { QuotaObservation } from "../types/usage/QuotaObservation.ts";
import type { QuotaQuery } from "../types/usage/QuotaQuery.ts";
import type { QuotaState } from "../types/usage/QuotaState.ts";
import type { QuotaTurn } from "../types/usage/QuotaTurn.ts";
import type { QuotaWindow } from "../types/usage/QuotaWindow.ts";
import type { RunConversation } from "../types/usage/RunConversation.ts";
import type { SpendMonth } from "../types/usage/SpendMonth.ts";
import type { SpendRollup } from "../types/usage/SpendRollup.ts";
import type { SpendStart } from "../types/usage/SpendStart.ts";
import type { SpendSubtotal } from "../types/usage/SpendSubtotal.ts";
import type { SpendTotal } from "../types/usage/SpendTotal.ts";
import type { UsageEntry } from "../types/usage/UsageEntry.ts";
import type { UsageQuantity } from "../types/usage/UsageQuantity.ts";

/** A standalone Ajv validator: a type guard that leaves its errors on the function. */
interface Validator<T> {
  (data: unknown): data is T;
  errors?: ErrorObject[] | null;
}

export declare const validateItemRunHistory: Validator<ItemRunHistory>;
export declare const validateItemRunSpend: Validator<ItemRunSpend>;
export declare const validateMeasurementQuality: Validator<MeasurementQuality>;
export declare const validateObservationDisposition: Validator<ObservationDisposition>;
export declare const validateProjectSpend: Validator<ProjectSpend>;
export declare const validateQuotaObservation: Validator<QuotaObservation>;
export declare const validateQuotaQuery: Validator<QuotaQuery>;
export declare const validateQuotaState: Validator<QuotaState>;
export declare const validateQuotaTurn: Validator<QuotaTurn>;
export declare const validateQuotaWindow: Validator<QuotaWindow>;
export declare const validateRunConversation: Validator<RunConversation>;
export declare const validateSpendMonth: Validator<SpendMonth>;
export declare const validateSpendRollup: Validator<SpendRollup>;
export declare const validateSpendStart: Validator<SpendStart>;
export declare const validateSpendSubtotal: Validator<SpendSubtotal>;
export declare const validateSpendTotal: Validator<SpendTotal>;
export declare const validateUsageEntry: Validator<UsageEntry>;
export declare const validateUsageQuantity: Validator<UsageQuantity>;
