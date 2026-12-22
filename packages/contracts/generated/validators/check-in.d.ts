import type { ErrorObject } from "ajv";
import type { AssessmentInput } from "../types/check-in/AssessmentInput.ts";

/** A standalone Ajv validator: a type guard that leaves its errors on the function. */
interface Validator<T> {
  (data: unknown): data is T;
  errors?: ErrorObject[] | null;
}

export declare const validateAssessmentInput: Validator<AssessmentInput>;
