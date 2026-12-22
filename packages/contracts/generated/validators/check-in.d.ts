import type { ErrorObject } from "ajv";
import type { AssessmentInput } from "../types/check-in/AssessmentInput.ts";
import type { CheckInOccurrence } from "../types/check-in/CheckInOccurrence.ts";
import type { CheckInPreparation } from "../types/check-in/CheckInPreparation.ts";
import type { CheckInTrigger } from "../types/check-in/CheckInTrigger.ts";
import type { ValidatorRequestedSignal } from "../types/check-in/ValidatorRequestedSignal.ts";
import type { ValidatorTaskResult } from "../types/check-in/ValidatorTaskResult.ts";

/** A standalone Ajv validator: a type guard that leaves its errors on the function. */
interface Validator<T> {
  (data: unknown): data is T;
  errors?: ErrorObject[] | null;
}

export declare const validateAssessmentInput: Validator<AssessmentInput>;
export declare const validateCheckInOccurrence: Validator<CheckInOccurrence>;
export declare const validateCheckInPreparation: Validator<CheckInPreparation>;
export declare const validateCheckInTrigger: Validator<CheckInTrigger>;
export declare const validateValidatorRequestedSignal: Validator<ValidatorRequestedSignal>;
export declare const validateValidatorTaskResult: Validator<ValidatorTaskResult>;
