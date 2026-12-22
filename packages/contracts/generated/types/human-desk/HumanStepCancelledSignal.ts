import type { Id } from "../common/Id.ts";
import type { ProjectId } from "../common/ProjectId.ts";

/**
 * The authenticated dispatcher signals a stored owner decline. Only withdrawal of the last waiter can lead to item cancellation.
 */
export interface HumanStepCancelledSignal {
  projectId: ProjectId;
  stepId: Id;
  reason: "owner_cancelled";
}
