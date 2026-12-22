import type { ErrorObject } from "ajv";
import type { AdmissionRequest } from "../types/scheduling/AdmissionRequest.ts";
import type { ReleaseDisposition } from "../types/scheduling/ReleaseDisposition.ts";
import type { SlotDisposition } from "../types/scheduling/SlotDisposition.ts";
import type { SlotRelease } from "../types/scheduling/SlotRelease.ts";

/** A standalone Ajv validator: a type guard that leaves its errors on the function. */
interface Validator<T> {
  (data: unknown): data is T;
  errors?: ErrorObject[] | null;
}

export declare const validateAdmissionRequest: Validator<AdmissionRequest>;
export declare const validateReleaseDisposition: Validator<ReleaseDisposition>;
export declare const validateSlotDisposition: Validator<SlotDisposition>;
export declare const validateSlotRelease: Validator<SlotRelease>;
