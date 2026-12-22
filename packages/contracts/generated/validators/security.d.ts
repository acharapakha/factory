import type { ErrorObject } from "ajv";
import type { AcceptedRevision } from "../types/security/AcceptedRevision.ts";
import type { ApprovalEvidenceBundle } from "../types/security/ApprovalEvidenceBundle.ts";
import type { ApprovalResponse } from "../types/security/ApprovalResponse.ts";
import type { ApprovalScope } from "../types/security/ApprovalScope.ts";
import type { ApprovalStepScope } from "../types/security/ApprovalStepScope.ts";
import type { AuthorityContext } from "../types/security/AuthorityContext.ts";
import type { AuthState } from "../types/security/AuthState.ts";
import type { DeterministicCondition } from "../types/security/DeterministicCondition.ts";
import type { EffectDeclaration } from "../types/security/EffectDeclaration.ts";
import type { FinalCheck } from "../types/security/FinalCheck.ts";
import type { ReleaseReceipt } from "../types/security/ReleaseReceipt.ts";
import type { StepTarget } from "../types/security/StepTarget.ts";
import type { SubmitApprovalDecision } from "../types/security/SubmitApprovalDecision.ts";

/** A standalone Ajv validator: a type guard that leaves its errors on the function. */
interface Validator<T> {
  (data: unknown): data is T;
  errors?: ErrorObject[] | null;
}

export declare const validateAcceptedRevision: Validator<AcceptedRevision>;
export declare const validateApprovalEvidenceBundle: Validator<ApprovalEvidenceBundle>;
export declare const validateApprovalResponse: Validator<ApprovalResponse>;
export declare const validateApprovalScope: Validator<ApprovalScope>;
export declare const validateApprovalStepScope: Validator<ApprovalStepScope>;
export declare const validateAuthState: Validator<AuthState>;
export declare const validateAuthorityContext: Validator<AuthorityContext>;
export declare const validateDeterministicCondition: Validator<DeterministicCondition>;
export declare const validateEffectDeclaration: Validator<EffectDeclaration>;
export declare const validateFinalCheck: Validator<FinalCheck>;
export declare const validateReleaseReceipt: Validator<ReleaseReceipt>;
export declare const validateStepTarget: Validator<StepTarget>;
export declare const validateSubmitApprovalDecision: Validator<SubmitApprovalDecision>;
