import type { ErrorObject } from "ajv";
import type { LeaseReleaseDisposition } from "../types/resources/LeaseReleaseDisposition.ts";
import type { LeaseReleaseRequest } from "../types/resources/LeaseReleaseRequest.ts";

/** A standalone Ajv validator: a type guard that leaves its errors on the function. */
interface Validator<T> {
  (data: unknown): data is T;
  errors?: ErrorObject[] | null;
}

export declare const validateLeaseReleaseDisposition: Validator<LeaseReleaseDisposition>;
export declare const validateLeaseReleaseRequest: Validator<LeaseReleaseRequest>;
