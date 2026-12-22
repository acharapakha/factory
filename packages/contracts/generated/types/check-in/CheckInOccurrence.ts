import type { CheckInTrigger } from "../check-in/CheckInTrigger.ts";
import type { AssignmentId } from "../common/AssignmentId.ts";
import type { Id } from "../common/Id.ts";
import type { ItemId } from "../common/ItemId.ts";
import type { ProjectId } from "../common/ProjectId.ts";
import type { RunId } from "../common/RunId.ts";

/**
 * The source of a check-in occurrence handed to the item and verified on preparation. sourceId identifies the committed source, including the ask for no_answer or the denial evidence for wait_cycle.
 */
export interface CheckInOccurrence {
  projectId: ProjectId;
  itemId: ItemId;
  assignmentId?: AssignmentId;
  runId?: RunId;
  traversalId?: Id;
  trigger: CheckInTrigger;
  sourceId: Id;
  triggerId?: Id;
  settingsRevision: Id;
  evidenceCutRef: Id;
}
