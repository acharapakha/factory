import type { Causation } from "../common/Causation.ts";
import type { Id } from "../common/Id.ts";
import type { Instant } from "../common/Instant.ts";
import type { ItemId } from "../common/ItemId.ts";
import type { ProjectId } from "../common/ProjectId.ts";
import type { ItemState } from "../pipeline/ItemState.ts";
import type { RoundFailure } from "../pipeline/RoundFailure.ts";
import type { RoundHistory } from "../pipeline/RoundHistory.ts";
import type { StageEvidence } from "../pipeline/StageEvidence.ts";

/**
 * Record one transition per (projectId, workflowId, effectSeq). Return the stored receipt on retry. Supply commandKey for an owner Update so control can resolve the stored command and its causation. Type confirmation, resume from pause and cancellation require a commandKey. Otherwise supply non-command causation for internal transitions. Control verifies the source and current route before committing the fact, projection and named evidence together. A passing stage can record evidence while running. Rework needs no passing assessment. Delivery requires the final assessment and all earlier required outputs and checkpoints on this route. For delivery, failure or cancellation, enqueue the stored outcome for every registered waiter in the same transaction. An omitted or unsuccessful disposition ends that wait unresolved. reasonRef says why the item ended as it did, as a code. The stored item keeps the last one. expectedRevision is the item's number after this workflow's last record, or 0 before the first. A new record is refused as stale_revision when the stored number is another one. ciWaitUntil is the end of the wait for CI the item is in. Omit it while the item does not wait.
 */
export interface TransitionRecordRequest {
  projectId: ProjectId;
  itemId: ItemId;
  workflowId: string;
  effectSeq: number;
  fromState: ItemState;
  toState: ItemState;
  expectedRevision?: number;
  commandKey?: string;
  causation?: Causation;
  stageEvidence?: StageEvidence;
  /**
   * The traversal the item enters with this record. It becomes the active one.
   */
  enteredStage?: {
    stageId: Id;
    traversalId: Id;
    roundHistory?: RoundHistory;
    /**
     * Queue this turn as the previous traversal releases its turn.
     */
    turnKind?: "agent" | "delivery";
  };
  reasonRef?: Id;
  ciWaitUntil?: Instant;
  roundFailure?: RoundFailure;
  /**
   * When the next round starts and why, while two consecutive rounds ended alike.
   */
  roundRetry?: {
    at: Instant;
    reason: Id;
  };
}
