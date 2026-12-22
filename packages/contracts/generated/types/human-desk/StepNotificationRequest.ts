import type { Id } from "../common/Id.ts";
import type { Scope } from "../common/Scope.ts";
import type { ExternalObservation } from "../human-desk/ExternalObservation.ts";

/**
 * Commit a notice for the stored assignee once per (stepId, noticeSeq). For instructions, diagnosis and verification_delayed, use the triggering observeStep result for this step. Resolve evidence against the project and step before rendering. An unavailable initial check means the current state is unknown. Reminders use stored instructions and outcomes use the committed closing fact. Delivery belongs to the broker.
 */
export interface StepNotificationRequest {
  stepId: Id;
  scope: Scope;
  notice: "instructions" | "reminder" | "diagnosis" | "verification_delayed" | "outcome";
  noticeSeq: number;
  observation?: ExternalObservation;
}
