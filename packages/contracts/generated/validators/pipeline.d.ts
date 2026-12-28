import type { ErrorObject } from "ajv";
import type { BoundIntakeSignal } from "../types/pipeline/BoundIntakeSignal.ts";
import type { CheckInAdviceAcceptedSignal } from "../types/pipeline/CheckInAdviceAcceptedSignal.ts";
import type { CheckInAnsweredSignal } from "../types/pipeline/CheckInAnsweredSignal.ts";
import type { CheckInTurnClosedSignal } from "../types/pipeline/CheckInTurnClosedSignal.ts";
import type { DelegationNext } from "../types/pipeline/DelegationNext.ts";
import type { DelegationProgress } from "../types/pipeline/DelegationProgress.ts";
import type { DirectionReceived } from "../types/pipeline/DirectionReceived.ts";
import type { ItemState } from "../types/pipeline/ItemState.ts";
import type { LinkedOutcomeSignal } from "../types/pipeline/LinkedOutcomeSignal.ts";
import type { MigrationRequiredSignal } from "../types/pipeline/MigrationRequiredSignal.ts";
import type { OperationDecision } from "../types/pipeline/OperationDecision.ts";
import type { OperationDecisionRequest } from "../types/pipeline/OperationDecisionRequest.ts";
import type { OwnerCommand } from "../types/pipeline/OwnerCommand.ts";
import type { OwnerCommandDisposition } from "../types/pipeline/OwnerCommandDisposition.ts";
import type { PipelineApprovalResolved } from "../types/pipeline/PipelineApprovalResolved.ts";
import type { RunWaitSignal } from "../types/pipeline/RunWaitSignal.ts";
import type { SpawnRequestedSignal } from "../types/pipeline/SpawnRequestedSignal.ts";
import type { StageAssessment } from "../types/pipeline/StageAssessment.ts";
import type { StageEvidence } from "../types/pipeline/StageEvidence.ts";
import type { StageRequest } from "../types/pipeline/StageRequest.ts";
import type { StageTurnRequest } from "../types/pipeline/StageTurnRequest.ts";
import type { StageTurnResult } from "../types/pipeline/StageTurnResult.ts";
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
export declare const validateDelegationNext: Validator<DelegationNext>;
export declare const validateDelegationProgress: Validator<DelegationProgress>;
export declare const validateDirectionReceived: Validator<DirectionReceived>;
export declare const validateItemState: Validator<ItemState>;
export declare const validateLinkedOutcomeSignal: Validator<LinkedOutcomeSignal>;
export declare const validateMigrationRequiredSignal: Validator<MigrationRequiredSignal>;
export declare const validateOperationDecision: Validator<OperationDecision>;
export declare const validateOperationDecisionRequest: Validator<OperationDecisionRequest>;
export declare const validateOwnerCommand: Validator<OwnerCommand>;
export declare const validateOwnerCommandDisposition: Validator<OwnerCommandDisposition>;
export declare const validatePipelineApprovalResolved: Validator<PipelineApprovalResolved>;
export declare const validateRunWaitSignal: Validator<RunWaitSignal>;
export declare const validateSpawnRequestedSignal: Validator<SpawnRequestedSignal>;
export declare const validateStageAssessment: Validator<StageAssessment>;
export declare const validateStageEvidence: Validator<StageEvidence>;
export declare const validateStageRequest: Validator<StageRequest>;
export declare const validateStageTurnRequest: Validator<StageTurnRequest>;
export declare const validateStageTurnResult: Validator<StageTurnResult>;
export declare const validateSuccessorRequestedSignal: Validator<SuccessorRequestedSignal>;
export declare const validateTransitionRecordReceipt: Validator<TransitionRecordReceipt>;
export declare const validateTransitionRecordRequest: Validator<TransitionRecordRequest>;
