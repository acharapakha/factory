import type { ErrorObject } from "ajv";
import type { Citation } from "../types/evidence/Citation.ts";
import type { EntryStanding } from "../types/evidence/EntryStanding.ts";
import type { EvidenceAcceptance } from "../types/evidence/EvidenceAcceptance.ts";
import type { EvidenceBasis } from "../types/evidence/EvidenceBasis.ts";
import type { EvidenceBody } from "../types/evidence/EvidenceBody.ts";
import type { EvidenceFollows } from "../types/evidence/EvidenceFollows.ts";
import type { EvidenceItem } from "../types/evidence/EvidenceItem.ts";
import type { LedgerEntryView } from "../types/evidence/LedgerEntryView.ts";
import type { Observation } from "../types/evidence/Observation.ts";
import type { WorkContext } from "../types/evidence/WorkContext.ts";
import type { WorkSummary } from "../types/evidence/WorkSummary.ts";

/** A standalone Ajv validator: a type guard that leaves its errors on the function. */
interface Validator<T> {
  (data: unknown): data is T;
  errors?: ErrorObject[] | null;
}

export declare const validateCitation: Validator<Citation>;
export declare const validateEntryStanding: Validator<EntryStanding>;
export declare const validateEvidenceAcceptance: Validator<EvidenceAcceptance>;
export declare const validateEvidenceBasis: Validator<EvidenceBasis>;
export declare const validateEvidenceBody: Validator<EvidenceBody>;
export declare const validateEvidenceFollows: Validator<EvidenceFollows>;
export declare const validateEvidenceItem: Validator<EvidenceItem>;
export declare const validateLedgerEntryView: Validator<LedgerEntryView>;
export declare const validateObservation: Validator<Observation>;
export declare const validateWorkContext: Validator<WorkContext>;
export declare const validateWorkSummary: Validator<WorkSummary>;
