import type { ErrorObject } from "ajv";
import type { Publication } from "../types/publication/Publication.ts";
import type { ReviewedPlan } from "../types/publication/ReviewedPlan.ts";

/** A standalone Ajv validator: a type guard that leaves its errors on the function. */
interface Validator<T> {
  (data: unknown): data is T;
  errors?: ErrorObject[] | null;
}

export declare const validatePublication: Validator<Publication>;
export declare const validateReviewedPlan: Validator<ReviewedPlan>;
