import type { ErrorObject } from "ajv";
import type { GateAssessmentInput } from "../types/ship/GateAssessmentInput.ts";
import type { GateVerdict } from "../types/ship/GateVerdict.ts";

/** A standalone Ajv validator: a type guard that leaves its errors on the function. */
interface Validator<T> {
  (data: unknown): data is T;
  errors?: ErrorObject[] | null;
}

export declare const validateGateAssessmentInput: Validator<GateAssessmentInput>;
export declare const validateGateVerdict: Validator<GateVerdict>;
