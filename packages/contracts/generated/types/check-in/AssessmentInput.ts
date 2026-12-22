import type { Id } from "../common/Id.ts";
import type { ItemId } from "../common/ItemId.ts";
import type { ProjectId } from "../common/ProjectId.ts";
import type { RunId } from "../common/RunId.ts";
import type { CheckInReport } from "../tools/CheckInReport.ts";

/**
 * The input of checkIn.assess.v1: the trigger that fired and the run's own report for it, if any. An absent report is itself an input to the assessment.
 */
export interface AssessmentInput {
  projectId: ProjectId;
  itemId: ItemId;
  runId?: RunId;
  triggerId: Id;
  trigger:
    | "every_turns"
    | "stage_boundary"
    | "every_minutes"
    | "same_failure_repeats"
    | "spend_fraction"
    | "no_answer"
    | "box_reached"
    | "depth_exceeded"
    | "forbidden_config_write"
    | "steer_noncompliance";
  report?: CheckInReport;
  askId?: Id;
}
