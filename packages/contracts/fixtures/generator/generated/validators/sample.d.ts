import type { ErrorObject } from "ajv";
import type { Envelope } from "../types/sample/Envelope.ts";
import type { Probe } from "../types/sample/Probe.ts";

/** A standalone Ajv validator: a type guard that leaves its errors on the function. */
interface Validator<T> {
  (data: unknown): data is T;
  errors?: ErrorObject[] | null;
}

export declare const validateEnvelope: Validator<Envelope>;
export declare const validateProbe: Validator<Probe>;
