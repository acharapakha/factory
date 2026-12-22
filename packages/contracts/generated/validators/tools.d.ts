import type { ErrorObject } from "ajv";
import type { AssessmentOutcome } from "../types/tools/AssessmentOutcome.ts";
import type { CheckInReport } from "../types/tools/CheckInReport.ts";
import type { HumanStepRef } from "../types/tools/HumanStepRef.ts";
import type { LeaseAcquireInput } from "../types/tools/LeaseAcquireInput.ts";
import type { LeaseDisposition } from "../types/tools/LeaseDisposition.ts";
import type { LeaseForceReleaseInput } from "../types/tools/LeaseForceReleaseInput.ts";
import type { LeaseListInput } from "../types/tools/LeaseListInput.ts";
import type { LeasePage } from "../types/tools/LeasePage.ts";
import type { LeaseQueuePositionInput } from "../types/tools/LeaseQueuePositionInput.ts";
import type { LeaseReleaseInput } from "../types/tools/LeaseReleaseInput.ts";
import type { LeaseRenewInput } from "../types/tools/LeaseRenewInput.ts";
import type { LeaseRequest } from "../types/tools/LeaseRequest.ts";
import type { LeaseStatus } from "../types/tools/LeaseStatus.ts";
import type { ProposalReceipt } from "../types/tools/ProposalReceipt.ts";
import type { QueuePosition } from "../types/tools/QueuePosition.ts";
import type { RequestHumanStepInput } from "../types/tools/RequestHumanStepInput.ts";
import type { RequestHumanStepResult } from "../types/tools/RequestHumanStepResult.ts";
import type { ResourceRef } from "../types/tools/ResourceRef.ts";
import type { ResourceRegisterInput } from "../types/tools/ResourceRegisterInput.ts";
import type { ResourceRetireInput } from "../types/tools/ResourceRetireInput.ts";
import type { ResourceStatus } from "../types/tools/ResourceStatus.ts";
import type { StagedReportReceipt } from "../types/tools/StagedReportReceipt.ts";
import type { ToolCatalogueEntry } from "../types/tools/ToolCatalogueEntry.ts";

/** A standalone Ajv validator: a type guard that leaves its errors on the function. */
interface Validator<T> {
  (data: unknown): data is T;
  errors?: ErrorObject[] | null;
}

export declare const validateAssessmentOutcome: Validator<AssessmentOutcome>;
export declare const validateCheckInReport: Validator<CheckInReport>;
export declare const validateHumanStepRef: Validator<HumanStepRef>;
export declare const validateLeaseAcquireInput: Validator<LeaseAcquireInput>;
export declare const validateLeaseDisposition: Validator<LeaseDisposition>;
export declare const validateLeaseForceReleaseInput: Validator<LeaseForceReleaseInput>;
export declare const validateLeaseListInput: Validator<LeaseListInput>;
export declare const validateLeasePage: Validator<LeasePage>;
export declare const validateLeaseQueuePositionInput: Validator<LeaseQueuePositionInput>;
export declare const validateLeaseReleaseInput: Validator<LeaseReleaseInput>;
export declare const validateLeaseRenewInput: Validator<LeaseRenewInput>;
export declare const validateLeaseRequest: Validator<LeaseRequest>;
export declare const validateLeaseStatus: Validator<LeaseStatus>;
export declare const validateProposalReceipt: Validator<ProposalReceipt>;
export declare const validateQueuePosition: Validator<QueuePosition>;
export declare const validateRequestHumanStepInput: Validator<RequestHumanStepInput>;
export declare const validateRequestHumanStepResult: Validator<RequestHumanStepResult>;
export declare const validateResourceRef: Validator<ResourceRef>;
export declare const validateResourceRegisterInput: Validator<ResourceRegisterInput>;
export declare const validateResourceRetireInput: Validator<ResourceRetireInput>;
export declare const validateResourceStatus: Validator<ResourceStatus>;
export declare const validateStagedReportReceipt: Validator<StagedReportReceipt>;
export declare const validateToolCatalogueEntry: Validator<ToolCatalogueEntry>;
