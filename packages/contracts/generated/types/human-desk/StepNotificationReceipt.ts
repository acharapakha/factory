import type { Id } from "../common/Id.ts";
import type { Instant } from "../common/Instant.ts";

/**
 * The notice ID and time sent to the desk for delivery. Only the broker can confirm delivery to the assignee.
 */
export interface StepNotificationReceipt {
  notificationId: Id;
  sentAt: Instant;
}
