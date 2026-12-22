import type { ErrorObject } from "ajv";
import type { EvidenceAcceptance } from "../types/evidence/EvidenceAcceptance.ts";
import type { EvidenceBody } from "../types/evidence/EvidenceBody.ts";
import type { Observation } from "../types/evidence/Observation.ts";
import type { WorkContext } from "../types/evidence/WorkContext.ts";

/** A standalone Ajv validator: a type guard that leaves its errors on the function. */
interface Validator<T> {
  (data: unknown): data is T;
  errors?: ErrorObject[] | null;
}

export declare const validateEvidenceAcceptance: Validator<EvidenceAcceptance>;
export declare const validateEvidenceBody: Validator<EvidenceBody>;
export declare const validateObservation: Validator<Observation>;
export declare const validateWorkContext: Validator<WorkContext>;
