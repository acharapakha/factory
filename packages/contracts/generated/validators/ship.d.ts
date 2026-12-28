import type { ErrorObject } from "ajv";
import type { AutomaticReturn } from "../types/ship/AutomaticReturn.ts";
import type { AutomaticReturnRequest } from "../types/ship/AutomaticReturnRequest.ts";
import type { BaseJoin } from "../types/ship/BaseJoin.ts";
import type { BaseJoinRequest } from "../types/ship/BaseJoinRequest.ts";
import type { ChangeSummary } from "../types/ship/ChangeSummary.ts";
import type { CheckEnd } from "../types/ship/CheckEnd.ts";
import type { CriticalMark } from "../types/ship/CriticalMark.ts";
import type { GateAssessment } from "../types/ship/GateAssessment.ts";
import type { GateAssessmentInput } from "../types/ship/GateAssessmentInput.ts";
import type { GateOwnerReason } from "../types/ship/GateOwnerReason.ts";
import type { GateReasonCode } from "../types/ship/GateReasonCode.ts";
import type { GateVerdict } from "../types/ship/GateVerdict.ts";
import type { MainVerification } from "../types/ship/MainVerification.ts";
import type { MainVerificationRequest } from "../types/ship/MainVerificationRequest.ts";
import type { PrObservation } from "../types/ship/PrObservation.ts";
import type { PrObservationRequest } from "../types/ship/PrObservationRequest.ts";
import type { PublicationAnswer } from "../types/ship/PublicationAnswer.ts";
import type { PublicationPlan } from "../types/ship/PublicationPlan.ts";
import type { RecordAcceptedInput } from "../types/ship/RecordAcceptedInput.ts";
import type { RepairStart } from "../types/ship/RepairStart.ts";
import type { RepairVerification } from "../types/ship/RepairVerification.ts";
import type { RepairVerificationRequest } from "../types/ship/RepairVerificationRequest.ts";
import type { ReviewReturn } from "../types/ship/ReviewReturn.ts";
import type { ReviewReturnRequest } from "../types/ship/ReviewReturnRequest.ts";
import type { ShipPlan } from "../types/ship/ShipPlan.ts";

/** A standalone Ajv validator: a type guard that leaves its errors on the function. */
interface Validator<T> {
  (data: unknown): data is T;
  errors?: ErrorObject[] | null;
}

export declare const validateAutomaticReturn: Validator<AutomaticReturn>;
export declare const validateAutomaticReturnRequest: Validator<AutomaticReturnRequest>;
export declare const validateBaseJoin: Validator<BaseJoin>;
export declare const validateBaseJoinRequest: Validator<BaseJoinRequest>;
export declare const validateChangeSummary: Validator<ChangeSummary>;
export declare const validateCheckEnd: Validator<CheckEnd>;
export declare const validateCriticalMark: Validator<CriticalMark>;
export declare const validateGateAssessment: Validator<GateAssessment>;
export declare const validateGateAssessmentInput: Validator<GateAssessmentInput>;
export declare const validateGateOwnerReason: Validator<GateOwnerReason>;
export declare const validateGateReasonCode: Validator<GateReasonCode>;
export declare const validateGateVerdict: Validator<GateVerdict>;
export declare const validateMainVerification: Validator<MainVerification>;
export declare const validateMainVerificationRequest: Validator<MainVerificationRequest>;
export declare const validatePrObservation: Validator<PrObservation>;
export declare const validatePrObservationRequest: Validator<PrObservationRequest>;
export declare const validatePublicationAnswer: Validator<PublicationAnswer>;
export declare const validatePublicationPlan: Validator<PublicationPlan>;
export declare const validateRecordAcceptedInput: Validator<RecordAcceptedInput>;
export declare const validateRepairStart: Validator<RepairStart>;
export declare const validateRepairVerification: Validator<RepairVerification>;
export declare const validateRepairVerificationRequest: Validator<RepairVerificationRequest>;
export declare const validateReviewReturn: Validator<ReviewReturn>;
export declare const validateReviewReturnRequest: Validator<ReviewReturnRequest>;
export declare const validateShipPlan: Validator<ShipPlan>;
