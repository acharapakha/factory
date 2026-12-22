import type { Id } from "../common/Id.ts";
import type { Instant } from "../common/Instant.ts";
import type { ProjectId } from "../common/ProjectId.ts";
import type { HumanStepRecipe } from "../human-desk/HumanStepRecipe.ts";

/**
 * One entry in the list returned by GET /v1/projects/{projectId}/human-steps.
 */
export interface HumanStepSummary {
  stepId: Id;
  projectId: ProjectId;
  state: "preparing" | "with_human" | "reported" | "verifying" | "done" | "cancelled";
  recipe: HumanStepRecipe;
  goal: string;
  waitingCount: number;
  createdAt: Instant;
  nextCheckAt?: Instant;
}
