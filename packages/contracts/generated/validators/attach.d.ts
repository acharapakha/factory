import type { ErrorObject } from "ajv";
import type { AttachChangedEvent } from "../types/attach/AttachChangedEvent.ts";
import type { AttachClosePayload } from "../types/attach/AttachClosePayload.ts";
import type { AttachGrantToken } from "../types/attach/AttachGrantToken.ts";
import type { AttachInstructionPayload } from "../types/attach/AttachInstructionPayload.ts";
import type { AttachInteractivePayload } from "../types/attach/AttachInteractivePayload.ts";
import type { AttachRunPhase } from "../types/attach/AttachRunPhase.ts";
import type { AttachTarget } from "../types/attach/AttachTarget.ts";
import type { AttachViewResponse } from "../types/attach/AttachViewResponse.ts";

/** A standalone Ajv validator: a type guard that leaves its errors on the function. */
interface Validator<T> {
  (data: unknown): data is T;
  errors?: ErrorObject[] | null;
}

export declare const validateAttachChangedEvent: Validator<AttachChangedEvent>;
export declare const validateAttachClosePayload: Validator<AttachClosePayload>;
export declare const validateAttachGrantToken: Validator<AttachGrantToken>;
export declare const validateAttachInstructionPayload: Validator<AttachInstructionPayload>;
export declare const validateAttachInteractivePayload: Validator<AttachInteractivePayload>;
export declare const validateAttachRunPhase: Validator<AttachRunPhase>;
export declare const validateAttachTarget: Validator<AttachTarget>;
export declare const validateAttachViewResponse: Validator<AttachViewResponse>;
