import type { ErrorObject } from "ajv";
import type { ApprovalRef } from "../types/human-desk/ApprovalRef.ts";
import type { ExternalObservation } from "../types/human-desk/ExternalObservation.ts";
import type { HumanReportRef } from "../types/human-desk/HumanReportRef.ts";
import type { HumanStepObservationRequest } from "../types/human-desk/HumanStepObservationRequest.ts";
import type { HumanStepStart } from "../types/human-desk/HumanStepStart.ts";
import type { PolicyApprovalRequest } from "../types/human-desk/PolicyApprovalRequest.ts";
import type { StepNotificationReceipt } from "../types/human-desk/StepNotificationReceipt.ts";
import type { StepNotificationRequest } from "../types/human-desk/StepNotificationRequest.ts";
import type { VerifiedHumanOutcome } from "../types/human-desk/VerifiedHumanOutcome.ts";

/** A standalone Ajv validator: a type guard that leaves its errors on the function. */
interface Validator<T> {
  (data: unknown): data is T;
  errors?: ErrorObject[] | null;
}

export declare const validateApprovalRef: Validator<ApprovalRef>;
export declare const validateExternalObservation: Validator<ExternalObservation>;
export declare const validateHumanReportRef: Validator<HumanReportRef>;
export declare const validateHumanStepObservationRequest: Validator<HumanStepObservationRequest>;
export declare const validateHumanStepStart: Validator<HumanStepStart>;
export declare const validatePolicyApprovalRequest: Validator<PolicyApprovalRequest>;
export declare const validateStepNotificationReceipt: Validator<StepNotificationReceipt>;
export declare const validateStepNotificationRequest: Validator<StepNotificationRequest>;
export declare const validateVerifiedHumanOutcome: Validator<VerifiedHumanOutcome>;
