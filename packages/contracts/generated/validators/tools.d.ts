import type { ErrorObject } from "ajv";
import type { AssessmentOutcome } from "../types/tools/AssessmentOutcome.ts";
import type { CheckInReport } from "../types/tools/CheckInReport.ts";
import type { EvidenceReadInput } from "../types/tools/EvidenceReadInput.ts";
import type { EvidenceView } from "../types/tools/EvidenceView.ts";
import type { GetWorkContextInput } from "../types/tools/GetWorkContextInput.ts";
import type { LeaseDisposition } from "../types/tools/LeaseDisposition.ts";
import type { LeaseRequest } from "../types/tools/LeaseRequest.ts";
import type { ProposalReceipt } from "../types/tools/ProposalReceipt.ts";
import type { RecordEvidenceBasis } from "../types/tools/RecordEvidenceBasis.ts";
import type { RecordEvidenceInput } from "../types/tools/RecordEvidenceInput.ts";
import type { RecordEvidenceItem } from "../types/tools/RecordEvidenceItem.ts";
import type { StagedReportReceipt } from "../types/tools/StagedReportReceipt.ts";
import type { ToolCatalogueEntry } from "../types/tools/ToolCatalogueEntry.ts";

/** A standalone Ajv validator: a type guard that leaves its errors on the function. */
interface Validator<T> {
  (data: unknown): data is T;
  errors?: ErrorObject[] | null;
}

export declare const validateAssessmentOutcome: Validator<AssessmentOutcome>;
export declare const validateCheckInReport: Validator<CheckInReport>;
export declare const validateEvidenceReadInput: Validator<EvidenceReadInput>;
export declare const validateEvidenceView: Validator<EvidenceView>;
export declare const validateGetWorkContextInput: Validator<GetWorkContextInput>;
export declare const validateLeaseDisposition: Validator<LeaseDisposition>;
export declare const validateLeaseRequest: Validator<LeaseRequest>;
export declare const validateProposalReceipt: Validator<ProposalReceipt>;
export declare const validateRecordEvidenceBasis: Validator<RecordEvidenceBasis>;
export declare const validateRecordEvidenceInput: Validator<RecordEvidenceInput>;
export declare const validateRecordEvidenceItem: Validator<RecordEvidenceItem>;
export declare const validateStagedReportReceipt: Validator<StagedReportReceipt>;
export declare const validateToolCatalogueEntry: Validator<ToolCatalogueEntry>;
