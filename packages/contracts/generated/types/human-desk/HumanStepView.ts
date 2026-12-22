import type { ActorRef } from "../common/ActorRef.ts";
import type { AssignmentId } from "../common/AssignmentId.ts";
import type { Id } from "../common/Id.ts";
import type { Instant } from "../common/Instant.ts";
import type { ItemId } from "../common/ItemId.ts";
import type { ProjectId } from "../common/ProjectId.ts";
import type { ExternalObservation } from "../human-desk/ExternalObservation.ts";
import type { HumanStepRecipe } from "../human-desk/HumanStepRecipe.ts";
import type { Instructions } from "../human-desk/Instructions.ts";

/**
 * Response of GET /v1/projects/{projectId}/human-steps/{id}: state, instructions, submitted reports, last verification observation, next check time and waiting tasks.
 */
export interface HumanStepView {
  stepId: Id;
  projectId: ProjectId;
  state: "preparing" | "with_human" | "reported" | "verifying" | "done" | "cancelled";
  recipe: HumanStepRecipe;
  assignee: ActorRef;
  instructions?: Instructions;
  /**
   * @maxItems 100
   */
  reports: {
    reportId: Id;
    outcome: "done" | "failed" | "unsure";
    text: string;
    outputCitationRef?: Id;
    disposition: "accepted" | "late_report" | "report_while_checking";
    receivedAt: Instant;
  }[];
  lastObservation?: ExternalObservation;
  nextCheckAt?: Instant;
  /**
   * @maxItems 200
   */
  waiters: {
    assignmentId: AssignmentId;
    itemId: ItemId;
    endedAs?: "done" | "cancelled";
  }[];
  createdAt: Instant;
  closedReason?: "item_cancelled" | "owner_cancelled";
}
