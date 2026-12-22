import type { ErrorObject } from "ajv";
import type { AssessmentOutcome } from "../types/tools/AssessmentOutcome.ts";
import type { CheckInReport } from "../types/tools/CheckInReport.ts";
import type { HumanStepRef } from "../types/tools/HumanStepRef.ts";
import type { LeaseDisposition } from "../types/tools/LeaseDisposition.ts";
import type { LeaseRequest } from "../types/tools/LeaseRequest.ts";
import type { ProposalReceipt } from "../types/tools/ProposalReceipt.ts";
import type { RequestHumanStepInput } from "../types/tools/RequestHumanStepInput.ts";
import type { RequestHumanStepResult } from "../types/tools/RequestHumanStepResult.ts";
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
export declare const validateLeaseDisposition: Validator<LeaseDisposition>;
export declare const validateLeaseRequest: Validator<LeaseRequest>;
export declare const validateProposalReceipt: Validator<ProposalReceipt>;
export declare const validateRequestHumanStepInput: Validator<RequestHumanStepInput>;
export declare const validateRequestHumanStepResult: Validator<RequestHumanStepResult>;
export declare const validateStagedReportReceipt: Validator<StagedReportReceipt>;
export declare const validateToolCatalogueEntry: Validator<ToolCatalogueEntry>;
