import type { ErrorObject } from "ajv";
import type { BootstrapProblem } from "../types/bootstrap/BootstrapProblem.ts";
import type { VersionsResponse } from "../types/bootstrap/VersionsResponse.ts";

/** A standalone Ajv validator: a type guard that leaves its errors on the function. */
interface Validator<T> {
  (data: unknown): data is T;
  errors?: ErrorObject[] | null;
}

export declare const validateBootstrapProblem: Validator<BootstrapProblem>;
export declare const validateVersionsResponse: Validator<VersionsResponse>;
