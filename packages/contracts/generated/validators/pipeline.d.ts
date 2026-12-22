import type { ErrorObject } from "ajv";
import type { BoundIntakeSignal } from "../types/pipeline/BoundIntakeSignal.ts";
import type { MigrationRequiredSignal } from "../types/pipeline/MigrationRequiredSignal.ts";
import type { OwnerCommand } from "../types/pipeline/OwnerCommand.ts";
import type { OwnerCommandDisposition } from "../types/pipeline/OwnerCommandDisposition.ts";
import type { PipelineApprovalResolved } from "../types/pipeline/PipelineApprovalResolved.ts";
import type { TransitionRecordReceipt } from "../types/pipeline/TransitionRecordReceipt.ts";
import type { TransitionRecordRequest } from "../types/pipeline/TransitionRecordRequest.ts";

/** A standalone Ajv validator: a type guard that leaves its errors on the function. */
interface Validator<T> {
  (data: unknown): data is T;
  errors?: ErrorObject[] | null;
}

export declare const validateBoundIntakeSignal: Validator<BoundIntakeSignal>;
export declare const validateMigrationRequiredSignal: Validator<MigrationRequiredSignal>;
export declare const validateOwnerCommand: Validator<OwnerCommand>;
export declare const validateOwnerCommandDisposition: Validator<OwnerCommandDisposition>;
export declare const validatePipelineApprovalResolved: Validator<PipelineApprovalResolved>;
export declare const validateTransitionRecordReceipt: Validator<TransitionRecordReceipt>;
export declare const validateTransitionRecordRequest: Validator<TransitionRecordRequest>;
