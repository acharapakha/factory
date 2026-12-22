import type { ErrorObject } from "ajv";
import type { Channel } from "../types/common/Channel.ts";
import type { Digest } from "../types/common/Digest.ts";
import type { Instant } from "../types/common/Instant.ts";
import type { ProjectId } from "../types/common/ProjectId.ts";
import type { TurnSeq } from "../types/common/TurnSeq.ts";

/** A standalone Ajv validator: a type guard that leaves its errors on the function. */
interface Validator<T> {
  (data: unknown): data is T;
  errors?: ErrorObject[] | null;
}

export declare const validateChannel: Validator<Channel>;
export declare const validateDigest: Validator<Digest>;
export declare const validateInstant: Validator<Instant>;
export declare const validateProjectId: Validator<ProjectId>;
export declare const validateTurnSeq: Validator<TurnSeq>;
