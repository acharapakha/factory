import type { Id } from "../common/Id.ts";
import type { ProjectId } from "../common/ProjectId.ts";

/**
 * Request verification, cancellation, or disablement of an allocated generation.
 */
export interface EnrollmentControl {
  projectId: ProjectId;
  variant: "verify" | "cancel" | "disable";
  instanceId: Id;
  generation: number;
}
