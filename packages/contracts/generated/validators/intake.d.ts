import type { ErrorObject } from "ajv";
import type { Admission } from "../types/intake/Admission.ts";
import type { AdmissionAssessment } from "../types/intake/AdmissionAssessment.ts";
import type { AdmissionDismissal } from "../types/intake/AdmissionDismissal.ts";
import type { AdmissionResult } from "../types/intake/AdmissionResult.ts";
import type { DrainAdmission } from "../types/intake/DrainAdmission.ts";
import type { IngressResult } from "../types/intake/IngressResult.ts";
import type { IntakeRecord } from "../types/intake/IntakeRecord.ts";
import type { IntakeRef } from "../types/intake/IntakeRef.ts";
import type { LinkedIntakeRequest } from "../types/intake/LinkedIntakeRequest.ts";
import type { SetAdmission } from "../types/intake/SetAdmission.ts";
import type { SourceEvent } from "../types/intake/SourceEvent.ts";
import type { SourceObject } from "../types/intake/SourceObject.ts";
import type { SubmitIntake } from "../types/intake/SubmitIntake.ts";
import type { TicketList } from "../types/intake/TicketList.ts";
import type { TicketQueue } from "../types/intake/TicketQueue.ts";
import type { TicketQueueInput } from "../types/intake/TicketQueueInput.ts";
import type { TicketRefresh } from "../types/intake/TicketRefresh.ts";
import type { TicketRefreshRequest } from "../types/intake/TicketRefreshRequest.ts";
import type { TicketText } from "../types/intake/TicketText.ts";

/** A standalone Ajv validator: a type guard that leaves its errors on the function. */
interface Validator<T> {
  (data: unknown): data is T;
  errors?: ErrorObject[] | null;
}

export declare const validateAdmission: Validator<Admission>;
export declare const validateAdmissionAssessment: Validator<AdmissionAssessment>;
export declare const validateAdmissionDismissal: Validator<AdmissionDismissal>;
export declare const validateAdmissionResult: Validator<AdmissionResult>;
export declare const validateDrainAdmission: Validator<DrainAdmission>;
export declare const validateIngressResult: Validator<IngressResult>;
export declare const validateIntakeRecord: Validator<IntakeRecord>;
export declare const validateIntakeRef: Validator<IntakeRef>;
export declare const validateLinkedIntakeRequest: Validator<LinkedIntakeRequest>;
export declare const validateSetAdmission: Validator<SetAdmission>;
export declare const validateSourceEvent: Validator<SourceEvent>;
export declare const validateSourceObject: Validator<SourceObject>;
export declare const validateSubmitIntake: Validator<SubmitIntake>;
export declare const validateTicketList: Validator<TicketList>;
export declare const validateTicketQueue: Validator<TicketQueue>;
export declare const validateTicketQueueInput: Validator<TicketQueueInput>;
export declare const validateTicketRefresh: Validator<TicketRefresh>;
export declare const validateTicketRefreshRequest: Validator<TicketRefreshRequest>;
export declare const validateTicketText: Validator<TicketText>;
