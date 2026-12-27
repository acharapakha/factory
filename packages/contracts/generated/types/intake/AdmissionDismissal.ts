import type { Id } from "../common/Id.ts";
import type { ProjectId } from "../common/ProjectId.ts";

/**
 * End a held intake when the access step cannot unblock it.
 */
export interface AdmissionDismissal {
  projectId: ProjectId;
  intakeId: Id;
  reason: "access_lost_again" | "access_step_refused" | "access_step_cancelled";
}
