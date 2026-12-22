import type { CheckInTrigger } from "../check-in/CheckInTrigger.ts";
import type { Id } from "../common/Id.ts";
import type { ItemId } from "../common/ItemId.ts";
import type { ProjectId } from "../common/ProjectId.ts";
import type { RunId } from "../common/RunId.ts";

/**
 * The input of checkIn.assess.v1. The activity resolves the frozen evidence and any report by trigger ID. Supply askId exactly for no_answer or denialEvidenceId exactly for wait_cycle (rule assessment-trigger-source).
 */
export interface AssessmentInput {
  projectId: ProjectId;
  itemId: ItemId;
  runId?: RunId;
  triggerId: Id;
  trigger: CheckInTrigger;
  askId?: Id;
  denialEvidenceId?: Id;
}
