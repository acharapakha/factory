import type { Id } from "../common/Id.ts";
import type { ProjectId } from "../common/ProjectId.ts";

/**
 * Input to humanDesk.notifyStep.v1: notify the assigned human about a pending human step.
 */
export interface StepNotificationRequest {
  projectId: ProjectId;
  stepId: Id;
  assigneeRef: Id;
  channelRef: Id;
}
