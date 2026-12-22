import type { Id } from "../common/Id.ts";
import type { Scope } from "../common/Scope.ts";

/**
 * Input to humanDesk.notifyStep.v1: notify the assigned human about a human step. Identity is the pair (stepId, noticeSeq), so reminders, diagnoses and outcomes each carry a distinct sequence number.
 */
export interface StepNotificationRequest {
  stepId: Id;
  scope: Scope;
  notice: "instructions" | "reminder" | "diagnosis" | "verification_delayed" | "outcome";
  noticeSeq: number;
}
