import type { Id } from "../common/Id.ts";
import type { ProjectId } from "../common/ProjectId.ts";

/**
 * The input of intake.prepareAdmission.v1: the intake record to assess, in its project.
 */
export interface IntakeRef {
  projectId: ProjectId;
  intakeId: Id;
}
