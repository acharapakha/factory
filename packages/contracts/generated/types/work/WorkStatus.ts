import type { AssignmentId } from "../common/AssignmentId.ts";
import type { Id } from "../common/Id.ts";
import type { Instant } from "../common/Instant.ts";
import type { ItemId } from "../common/ItemId.ts";
import type { ProjectId } from "../common/ProjectId.ts";
import type { RunId } from "../common/RunId.ts";
import type { TransitionRecordReceipt } from "../pipeline/TransitionRecordReceipt.ts";
import type { SpendTotal } from "../usage/SpendTotal.ts";
import type { ItemStatus } from "../work/ItemStatus.ts";
import type { RunPhase } from "../work/RunPhase.ts";
import type { StageStatus } from "../work/StageStatus.ts";
import type { TaskStatus } from "../work/TaskStatus.ts";

/**
 * The reader's view of one item. Include only authorized records and identifiers. Filter before limiting each list. omitted is the exact number of additional visible rows, excluding hidden rows. Use the unknown variant when coverage cannot be established. Only a known empty list with zero omitted establishes absence in this view. Missing optional facts are unknown or inapplicable. Neither absence nor a wait establishes completion.
 */
export interface WorkStatus {
  projectId: ProjectId;
  itemId: ItemId;
  status: ItemStatus;
  workTypeId?: Id;
  lastTransition?: TransitionRecordReceipt;
  /**
   * Current traversal when known. A return to a stage has its own sequence.
   */
  stage?: {
    stageId: Id;
    traversalSeq: number;
    state: StageStatus;
  };
  /**
   * One row per visible assignment in the traversal. Task state names the wait, including a linked-item wait without disclosing its target. The run is the one held by the task, possibly retained for reuse. Its phase independently reports run waits.
   */
  tasks:
    | {
        variant: "unknown";
      }
    | {
        variant: "known";
        /**
         * @maxItems 200
         */
        items: {
          assignmentId: AssignmentId;
          state: TaskStatus;
          run?: {
            runId: RunId;
            phase: RunPhase;
          };
        }[];
        omitted: number;
      };
  /**
   * Visible open steer messages, identified once each without their bodies or recipients.
   */
  openSteers:
    | {
        variant: "unknown";
      }
    | {
        variant: "known";
        /**
         * @maxItems 200
         */
        items: {
          messageId: Id;
          createdAt: Instant;
        }[];
        omitted: number;
      };
  /**
   * Measured totals by currency from this item's own complete SpendRollup. Omit unless usage access and direct measurement of the full cost are established. Absence never means zero. The spend read carries the detailed breakdown and any gaps.
   */
  spend?: {
    /**
     * @minItems 1
     * @maxItems 200
     */
    totalsByCurrency: SpendTotal[];
    omitted: number;
  };
}
