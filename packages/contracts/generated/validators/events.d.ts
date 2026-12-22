import type { ErrorObject } from "ajv";
import type { Aggregate } from "../types/events/Aggregate.ts";
import type { StreamCursor } from "../types/events/StreamCursor.ts";
import type { StreamSnapshot } from "../types/events/StreamSnapshot.ts";
import type { WakeMessage } from "../types/events/WakeMessage.ts";

/** A standalone Ajv validator: a type guard that leaves its errors on the function. */
interface Validator<T> {
  (data: unknown): data is T;
  errors?: ErrorObject[] | null;
}

export declare const validateAggregate: Validator<Aggregate>;
export declare const validateStreamCursor: Validator<StreamCursor>;
export declare const validateStreamSnapshot: Validator<StreamSnapshot>;
export declare const validateWakeMessage: Validator<WakeMessage>;
