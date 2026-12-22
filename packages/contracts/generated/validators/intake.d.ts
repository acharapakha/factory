import type { ErrorObject } from "ajv";
import type { AdmissionResult } from "../types/intake/AdmissionResult.ts";
import type { IngressResult } from "../types/intake/IngressResult.ts";
import type { IntakeRecord } from "../types/intake/IntakeRecord.ts";
import type { SourceEvent } from "../types/intake/SourceEvent.ts";
import type { SourceObject } from "../types/intake/SourceObject.ts";

/** A standalone Ajv validator: a type guard that leaves its errors on the function. */
interface Validator<T> {
  (data: unknown): data is T;
  errors?: ErrorObject[] | null;
}

export declare const validateAdmissionResult: Validator<AdmissionResult>;
export declare const validateIngressResult: Validator<IngressResult>;
export declare const validateIntakeRecord: Validator<IntakeRecord>;
export declare const validateSourceEvent: Validator<SourceEvent>;
export declare const validateSourceObject: Validator<SourceObject>;
