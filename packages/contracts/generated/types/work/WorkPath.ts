import type { Id } from "../common/Id.ts";
import type { Instant } from "../common/Instant.ts";
import type { ItemId } from "../common/ItemId.ts";
import type { ProjectId } from "../common/ProjectId.ts";
import type { RunId } from "../common/RunId.ts";
import type { TurnSeq } from "../common/TurnSeq.ts";
import type { EarlierChangeResult } from "../session/EarlierChangeResult.ts";
import type { CheckpointInput } from "../tools/CheckpointInput.ts";

/**
 * Stage visits in entry order. Start includes the queue wait. A null time or stage means it wasn't recorded or is unknown. An open visit has no end. Checkpoints are untrusted agent statements, never proof of progress. Quote them as plain text with controls escaped. earlierChangeResult is present once an outcome has been recorded for the retry. failedCheck is present while the last finished commit of an agent failed the factory's check.
 */
export interface WorkPath {
  projectId: ProjectId;
  itemId: ItemId;
  /**
   * This try was started with the finished change of the one before, after a clash with the target branch or an objection to the joined commit. If the change could not be applied, the try began from the target branch alone.
   */
  earlierChange?: true;
  earlierChangeResult?: EarlierChangeResult;
  /**
   * Why the latest writer that was chosen for its role gets the work, or why none can start yet, and what each provider had left then.
   */
  providerReason?: string;
  failedCheck?: {
    command: string;
    /**
     * The failed tests with their messages, then the end of the output unless a short one names failed tests. It is untrusted text. Absent when it was withheld.
     */
    output?: string;
  };
  passes: {
    traversalId: Id;
    stageId: string | null;
    startedAt: string | null;
    endedAt: string | null;
    checkpoints: {
      runId: RunId;
      logicalTurnSeq: TurnSeq;
      /**
       * One-based within the run.
       */
      number: number;
      recordedAt: Instant;
      step: CheckpointInput;
    }[];
  }[];
}
