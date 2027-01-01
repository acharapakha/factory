import type { Digest } from "../common/Digest.ts";
import type { Id } from "../common/Id.ts";
import type { ItemId } from "../common/ItemId.ts";
import type { ProjectId } from "../common/ProjectId.ts";
import type { RunId } from "../common/RunId.ts";

/**
 * The item's review runs, oldest first. Answers are quotations from reviewers and carry no approval authority.
 */
export interface WorkReviewHistory {
  projectId: ProjectId;
  itemId: ItemId;
  untrusted: true;
  reviews: (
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
        variant: "withheld";
        runId: RunId;
        headRevision: Id;
      }
    | {
        variant: "answered";
        runId: RunId;
        headRevision: Id;
        diffDigest: Digest;
        answer: "approve" | "ask_owner" | (string & {});
        summary: string;
        /**
         * settledBy names a later review in scope that no longer reports the objection's code.
         *
         * @maxItems 50
         */
        reasons: {
          code: Id;
          text: string;
          /**
           * @maxItems 100
           */
          paths: string[];
          settledBy?: RunId;
        }[];
        /**
         * @maxItems 100
         */
        lookedAt: string[];
      }
  )[];
}
