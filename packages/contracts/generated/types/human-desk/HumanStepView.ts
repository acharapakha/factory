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
 * Response of GET /v1/projects/{projectId}/human-steps/{id}: state, instructions, paged reports, last verification observation, next check time and paged waiting tasks. Requires a human assignee and instructions whenever the step waits for the person (rule human-step-view). Reports are pending until the workflow judges them. Under the step lock, recordStep marks every pending report as late_report at close and the route marks subsequent reports late. A withdrawn waiter ends as cancelled even when the shared step later succeeds.
 */
export interface HumanStepView {
  stepId: Id;
  projectId: ProjectId;
  state: "preparing" | "with_human" | "reported" | "verifying" | "done" | "cancelled";
  recipe: HumanStepRecipe;
  assignee: ActorRef;
  instructions?: Instructions;
  reports: {
    /**
     * @maxItems 100
     */
    items: {
      reportId: Id;
      outcome: "done" | "failed" | "unsure";
      text: string;
      outputCitationRef?: Id;
      disposition: "pending" | "accepted" | "late_report" | "report_while_checking";
      receivedAt: Instant;
    }[];
    nextCursor?: string;
  };
  lastObservation?: ExternalObservation;
  nextCheckAt?: Instant;
  waiters: {
    /**
     * @maxItems 200
     */
    items: {
      assignmentId: AssignmentId;
      itemId: ItemId;
      endedAs?: "done" | "cancelled";
    }[];
    nextCursor?: string;
  };
  createdAt: Instant;
  closedReason?: "item_cancelled" | "owner_cancelled";
}
