import type { ErrorObject } from "ajv";
import type { EffectOperation } from "../types/effects/EffectOperation.ts";
import type { EffectStep } from "../types/effects/EffectStep.ts";
import type { OperationState } from "../types/effects/OperationState.ts";
import type { PartialDisposition } from "../types/effects/PartialDisposition.ts";
import type { ProbeFailure } from "../types/effects/ProbeFailure.ts";
import type { ProbeResult } from "../types/effects/ProbeResult.ts";
import type { ReceiptState } from "../types/effects/ReceiptState.ts";
import type { StepDisposition } from "../types/effects/StepDisposition.ts";

/** A standalone Ajv validator: a type guard that leaves its errors on the function. */
interface Validator<T> {
  (data: unknown): data is T;
  errors?: ErrorObject[] | null;
}

export declare const validateEffectOperation: Validator<EffectOperation>;
export declare const validateEffectStep: Validator<EffectStep>;
export declare const validateOperationState: Validator<OperationState>;
export declare const validatePartialDisposition: Validator<PartialDisposition>;
export declare const validateProbeFailure: Validator<ProbeFailure>;
export declare const validateProbeResult: Validator<ProbeResult>;
export declare const validateReceiptState: Validator<ReceiptState>;
export declare const validateStepDisposition: Validator<StepDisposition>;
