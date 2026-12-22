import type { ErrorObject } from "ajv";
import type { RecordSummaryRequest } from "../types/context/RecordSummaryRequest.ts";
import type { RecordSummaryResult } from "../types/context/RecordSummaryResult.ts";

/** A standalone Ajv validator: a type guard that leaves its errors on the function. */
interface Validator<T> {
  (data: unknown): data is T;
  errors?: ErrorObject[] | null;
}

export declare const validateRecordSummaryRequest: Validator<RecordSummaryRequest>;
export declare const validateRecordSummaryResult: Validator<RecordSummaryResult>;
