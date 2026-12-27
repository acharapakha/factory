import type { ErrorObject } from "ajv";
import type { ArchitectureOutcome } from "../types/work/ArchitectureOutcome.ts";
import type { ArchitectureOutcomeRef } from "../types/work/ArchitectureOutcomeRef.ts";
import type { CancelWork } from "../types/work/CancelWork.ts";
import type { Dissent } from "../types/work/Dissent.ts";
import type { ItemLink } from "../types/work/ItemLink.ts";
import type { ItemStatus } from "../types/work/ItemStatus.ts";
import type { LineageGrant } from "../types/work/LineageGrant.ts";
import type { LinkedOutcome } from "../types/work/LinkedOutcome.ts";
import type { OutcomeInputs } from "../types/work/OutcomeInputs.ts";
import type { PauseWork } from "../types/work/PauseWork.ts";
import type { ResearchBrief } from "../types/work/ResearchBrief.ts";
import type { ResumeWork } from "../types/work/ResumeWork.ts";
import type { RunPhase } from "../types/work/RunPhase.ts";
import type { StageStatus } from "../types/work/StageStatus.ts";
import type { StopWork } from "../types/work/StopWork.ts";
import type { SubmitSteer } from "../types/work/SubmitSteer.ts";
import type { TaskStatus } from "../types/work/TaskStatus.ts";
import type { WorkDefinition } from "../types/work/WorkDefinition.ts";
import type { WorkList } from "../types/work/WorkList.ts";
import type { WorkListInput } from "../types/work/WorkListInput.ts";
import type { WorkProgress } from "../types/work/WorkProgress.ts";
import type { WorkReason } from "../types/work/WorkReason.ts";
import type { WorkResult } from "../types/work/WorkResult.ts";
import type { WorkReview } from "../types/work/WorkReview.ts";
import type { WorkStatus } from "../types/work/WorkStatus.ts";

/** A standalone Ajv validator: a type guard that leaves its errors on the function. */
interface Validator<T> {
  (data: unknown): data is T;
  errors?: ErrorObject[] | null;
}

export declare const validateArchitectureOutcome: Validator<ArchitectureOutcome>;
export declare const validateArchitectureOutcomeRef: Validator<ArchitectureOutcomeRef>;
export declare const validateCancelWork: Validator<CancelWork>;
export declare const validateDissent: Validator<Dissent>;
export declare const validateItemLink: Validator<ItemLink>;
export declare const validateItemStatus: Validator<ItemStatus>;
export declare const validateLineageGrant: Validator<LineageGrant>;
export declare const validateLinkedOutcome: Validator<LinkedOutcome>;
export declare const validateOutcomeInputs: Validator<OutcomeInputs>;
export declare const validatePauseWork: Validator<PauseWork>;
export declare const validateResearchBrief: Validator<ResearchBrief>;
export declare const validateResumeWork: Validator<ResumeWork>;
export declare const validateRunPhase: Validator<RunPhase>;
export declare const validateStageStatus: Validator<StageStatus>;
export declare const validateStopWork: Validator<StopWork>;
export declare const validateSubmitSteer: Validator<SubmitSteer>;
export declare const validateTaskStatus: Validator<TaskStatus>;
export declare const validateWorkDefinition: Validator<WorkDefinition>;
export declare const validateWorkList: Validator<WorkList>;
export declare const validateWorkListInput: Validator<WorkListInput>;
export declare const validateWorkProgress: Validator<WorkProgress>;
export declare const validateWorkReason: Validator<WorkReason>;
export declare const validateWorkResult: Validator<WorkResult>;
export declare const validateWorkReview: Validator<WorkReview>;
export declare const validateWorkStatus: Validator<WorkStatus>;
