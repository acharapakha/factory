import type { Digest } from "../common/Digest.ts";
import type { Id } from "../common/Id.ts";
import type { ItemId } from "../common/ItemId.ts";
import type { ProjectId } from "../common/ProjectId.ts";
import type { RunId } from "../common/RunId.ts";

/**
 * What a second agent said about the finished change of an item. It approves the change only where the project allows it. Every text in it is that agent's own word, so show it as a quotation.
 */
export interface WorkReview {
  projectId: ProjectId;
  itemId: ItemId;
  /**
   * none means that no review of this item has started. running and unanswered name the last review: an unanswered one is over without a valid answer.
   */
  review:
    | {
        variant: "none";
      }
    | {
        variant: "running";
        runId: RunId;
        headRevision: Id;
      }
    | {
        variant: "unanswered";
        runId: RunId;
        headRevision: Id;
      }
    | {
        variant: "answered";
        runId: RunId;
        headRevision: Id;
        diffDigest: Digest;
        /**
         * approve means no objection. ask_owner means that the agent wants the owner to look at it.
         */
        answer: "approve" | "ask_owner" | (string & {});
        summary: string;
        /**
         * @maxItems 50
         */
        reasons: {
          code: Id;
          text: string;
          /**
           * @maxItems 100
           */
          paths: string[];
        }[];
        /**
         * @maxItems 100
         */
        lookedAt: string[];
      };
}
