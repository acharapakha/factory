import type { ErrorObject } from "ajv";
import type { BoundIntakeSignal } from "../types/pipeline/BoundIntakeSignal.ts";
import type { CheckInAdviceAcceptedSignal } from "../types/pipeline/CheckInAdviceAcceptedSignal.ts";
import type { CheckInAnsweredSignal } from "../types/pipeline/CheckInAnsweredSignal.ts";
import type { CheckInTurnClosedSignal } from "../types/pipeline/CheckInTurnClosedSignal.ts";
import type { MigrationRequiredSignal } from "../types/pipeline/MigrationRequiredSignal.ts";
import type { OwnerCommand } from "../types/pipeline/OwnerCommand.ts";
import type { OwnerCommandDisposition } from "../types/pipeline/OwnerCommandDisposition.ts";
import type { PipelineApprovalResolved } from "../types/pipeline/PipelineApprovalResolved.ts";
import type { SpawnRequestedSignal } from "../types/pipeline/SpawnRequestedSignal.ts";
import type { SuccessorRequestedSignal } from "../types/pipeline/SuccessorRequestedSignal.ts";
import type { TransitionRecordReceipt } from "../types/pipeline/TransitionRecordReceipt.ts";
import type { TransitionRecordRequest } from "../types/pipeline/TransitionRecordRequest.ts";

/** A standalone Ajv validator: a type guard that leaves its errors on the function. */
interface Validator<T> {
  (data: unknown): data is T;
  errors?: ErrorObject[] | null;
}

export declare const validateBoundIntakeSignal: Validator<BoundIntakeSignal>;
export declare const validateCheckInAdviceAcceptedSignal: Validator<CheckInAdviceAcceptedSignal>;
export declare const validateCheckInAnsweredSignal: Validator<CheckInAnsweredSignal>;
export declare const validateCheckInTurnClosedSignal: Validator<CheckInTurnClosedSignal>;
export declare const validateMigrationRequiredSignal: Validator<MigrationRequiredSignal>;
export declare const validateOwnerCommand: Validator<OwnerCommand>;
export declare const validateOwnerCommandDisposition: Validator<OwnerCommandDisposition>;
export declare const validatePipelineApprovalResolved: Validator<PipelineApprovalResolved>;
export declare const validateSpawnRequestedSignal: Validator<SpawnRequestedSignal>;
export declare const validateSuccessorRequestedSignal: Validator<SuccessorRequestedSignal>;
export declare const validateTransitionRecordReceipt: Validator<TransitionRecordReceipt>;
export declare const validateTransitionRecordRequest: Validator<TransitionRecordRequest>;
