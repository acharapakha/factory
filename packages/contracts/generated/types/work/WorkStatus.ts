import type { AssignmentId } from "../common/AssignmentId.ts";
import type { Id } from "../common/Id.ts";
import type { Instant } from "../common/Instant.ts";
import type { ItemId } from "../common/ItemId.ts";
import type { ProjectId } from "../common/ProjectId.ts";
import type { RunId } from "../common/RunId.ts";
import type { SpendTotal } from "../usage/SpendTotal.ts";
import type { ItemStatus } from "../work/ItemStatus.ts";
import type { RunPhase } from "../work/RunPhase.ts";
import type { StageStatus } from "../work/StageStatus.ts";
import type { TaskStatus } from "../work/TaskStatus.ts";

/**
 * The reader's view of one item. Include only authorized records and identifiers. Filter before limiting each list. omitted counts only additional rows the reader may see and is zero unless the list contains the full 200 rows. Use the unknown variant when coverage cannot be established. A known empty list establishes absence in this view. Missing optional facts are unknown or inapplicable. Neither absence nor a wait establishes completion. Include revision exactly when status is known. Take revision from the same item read as status and stage and use it as Command.expectedRevision. lastTransitionAt gives the time of the latest recorded item or run change when known.
 */
export interface WorkStatus {
  projectId: ProjectId;
  itemId: ItemId;
  revision?: Id;
  status: ItemStatus;
  /**
   * Why the item is paused, when known.
   */
  pauseReason?: "human" | "checkin_stop" | (string & {});
  workTypeId?: Id;
  lastTransitionAt?: Instant;
  /**
   * Current traversal when known. A return to a stage has its own sequence.
   */
  stage?: {
    stageId: Id;
    traversalSeq: number;
    state: StageStatus;
    /**
     * Result of the traversal, when known.
     */
    outcome?: "passed" | "failed" | (string & {});
    /**
     * Why the traversal failed, when known.
     */
    failureReason?: "task_failed_after_retries" | "over_max_tasks" | "cyclic" | (string & {});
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
          /**
           * Why the assignment failed, when known.
           */
          failureReason?: "failed_after_retries" | "linked_unresolved" | (string & {});
          run?: {
            runId: RunId;
            phase: RunPhase;
            /**
             * Why the run failed, when known.
             */
            failureReason?: "auth_isolation_unsupported" | "provision_failed" | "recovery_exhausted" | (string & {});
            /**
             * Pending disposition of a stopping run, when known.
             */
            interruptKind?: "stop" | "cancel" | "fence" | (string & {});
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
         * Pipeline message sequence through which this view was reviewed. Take it from the same pipeline read as items. Each visible steer sequence is distinct and at most reviewedThrough.
         */
        reviewedThrough: number;
        /**
         * @maxItems 200
         */
        items: {
          messageId: Id;
          createdAt: Instant;
          sequence: number;
        }[];
        omitted: number;
      };
  /**
   * Measured totals by currency from this item's own complete SpendRollup. Use known when usage access and direct measurement of the full cost are established, with an empty list for measured zero. Otherwise use unknown. The spend read carries the detailed breakdown and any gaps.
   */
  spend:
    | {
        variant: "unknown";
      }
    | {
        variant: "known";
        /**
         * @maxItems 200
         */
        totalsByCurrency: SpendTotal[];
      };
}
