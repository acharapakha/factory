import type { Id } from "../common/Id.ts";
import type { Instant } from "../common/Instant.ts";

/**
 * Result of humanDesk.notifyStep.v1: the notification ID and delivery timestamp.
 */
export interface StepNotificationReceipt {
  notificationId: Id;
  sentAt: Instant;
}
