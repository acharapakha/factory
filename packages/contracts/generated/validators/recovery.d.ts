import type { ErrorObject } from "ajv";
import type { DivergenceReport } from "../types/recovery/DivergenceReport.ts";
import type { IngestionDisposition } from "../types/recovery/IngestionDisposition.ts";
import type { IngestRequest } from "../types/recovery/IngestRequest.ts";
import type { ReconciliationScope } from "../types/recovery/ReconciliationScope.ts";

/** A standalone Ajv validator: a type guard that leaves its errors on the function. */
interface Validator<T> {
  (data: unknown): data is T;
  errors?: ErrorObject[] | null;
}

export declare const validateDivergenceReport: Validator<DivergenceReport>;
export declare const validateIngestRequest: Validator<IngestRequest>;
export declare const validateIngestionDisposition: Validator<IngestionDisposition>;
export declare const validateReconciliationScope: Validator<ReconciliationScope>;
