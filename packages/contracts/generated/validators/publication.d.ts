import type { ErrorObject } from "ajv";
import type { Publication } from "../types/publication/Publication.ts";
import type { PublicationDisposition } from "../types/publication/PublicationDisposition.ts";
import type { PublicationRef } from "../types/publication/PublicationRef.ts";
import type { PublicationStepPlan } from "../types/publication/PublicationStepPlan.ts";
import type { ReviewedPlan } from "../types/publication/ReviewedPlan.ts";
import type { ReviewedPlanRef } from "../types/publication/ReviewedPlanRef.ts";

/** A standalone Ajv validator: a type guard that leaves its errors on the function. */
interface Validator<T> {
  (data: unknown): data is T;
  errors?: ErrorObject[] | null;
}

export declare const validatePublication: Validator<Publication>;
export declare const validatePublicationDisposition: Validator<PublicationDisposition>;
export declare const validatePublicationRef: Validator<PublicationRef>;
export declare const validatePublicationStepPlan: Validator<PublicationStepPlan>;
export declare const validateReviewedPlan: Validator<ReviewedPlan>;
export declare const validateReviewedPlanRef: Validator<ReviewedPlanRef>;
