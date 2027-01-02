import type { Digest } from "../common/Digest.ts";
import type { Id } from "../common/Id.ts";
import type { ItemId } from "../common/ItemId.ts";
import type { Labels } from "../common/Labels.ts";
import type { RunId } from "../common/RunId.ts";
import type { RoundHistory } from "../pipeline/RoundHistory.ts";

/**
 * Host input pinned by AssemblyReceipt.launchContentDigest. Omit workspace for a run without a clone. With workspace.start the clone begins at an earlier attempt's commit, read from the host's sealed mirror of that turn. The change is still counted from baseRevision, and a run that adds no commit to that start made none. Resolve each skill by ID and verify its bytes before mounting it read-only. With review, the run only reads: workspace is then required, and its baseRevision is the commit under review.
 */
export interface LaunchContent {
  /**
   * This role writes the task branch.
   */
  writer?: boolean;
  workspace?: {
    repository: Id;
    baseRevision: string;
    /**
     * Another writing stage follows before review, so a failed check in this stage does not prompt a retry.
     */
    nextWriter?: boolean;
    start?: {
      headRevision: string;
      journalId: string;
      /**
       * The second writer may leave this starting commit unchanged when nothing remains to do.
       */
      adoptable?: boolean;
    };
    /**
     * The stored diff of the last finished change. The host applies it to the round's clone and gives the first turn any verified objection. The run takes over its labels.
     */
    earlier?: {
      diffDigest: Digest;
      labels: Labels;
      /**
       * Quoted JSON finding from the reviewer's objection to that commit.
       */
      objection?: string;
      /**
       * The commit of that change, where it began and the local sealed copy that holds it. The host merges it into the round's clone, so that a clash shows every conflict, and applies the diff only if that fails.
       */
      merge?: {
        baseRevision: string;
        headRevision: string;
        mirror: string;
      };
    };
    /**
     * A sealed change of this run. Keep start as the earlier pass for comparison.
     */
    continueFrom?: {
      headRevision: string;
      journalId: string;
    };
    /**
     * The last commit pushed for this ticket and the local sealed copy that holds it.
     */
    pushed?: {
      headRevision: string;
      mirror: string;
      /**
       * The carried change has fewer files than this commit.
       */
      suggest?: boolean;
    };
  };
  /**
   * Read only the intake revision, with no network and at most the checkpoint tool. The host supplies the identity.
   */
  research?: {
    kind: "brief" | "report" | "triage" | "test";
    /**
     * Allow a plan brief to record a decided direction when there is no fork.
     */
    plan?: boolean;
    itemId: ItemId;
    traversalId: Id;
  };
  /**
   * The finished change that this run reviews. journalId identifies the writer's sealed copy. When present, joinedMirror names the checked copy to clone instead. diffDigest is the one of the change's stored summary.
   */
  review?: {
    baseRevision: string;
    /**
     * Commit from an earlier pass whose ancestor commit messages predate this correction.
     */
    earlierRevision?: string;
    /**
     * Original base for generated file attributes and recreating a conflicted tree.
     */
    fullBaseRevision?: string;
    /**
     * Recreate the conflicted tree at baseRevision from this reviewed head and fullBaseRevision.
     */
    mergeHead?: string;
    /**
     * Where the change at mergeHead began. The target may have dropped that commit since.
     */
    mergeBase?: string;
    /**
     * Sealed journal or checked join holding the last reviewed commit for the comparison only.
     */
    previousMirror?: string;
    joinedMirror?: Id;
    diffDigest: Digest;
    journalId: string;
    /**
     * What this one of the two reviewers of a big change judges. Absent means a single reviewer.
     */
    focus?: "correctness" | "design";
  };
  /**
   * Present when this run belongs to a published delegation in this traversal. A helper checks every commit since its start head against allowedPaths at seal and returns a report.
   */
  delegation?:
    | {
        variant: "helper";
        parentRunId: RunId;
        partIndex: number;
        /**
         * @minItems 1
         * @maxItems 64
         */
        allowedPaths: string[];
        /**
         * Original delegated head revision before this helper made any commits.
         */
        startHead?: string;
      }
    | {
        variant: "closing";
        parentRunId: RunId;
      }
    | {
        variant: "alone";
        parentRunId: RunId;
      };
  model: string;
  effort: Id;
  sandboxImageDigest: Digest;
  skills: {
    skillId: Id;
    digest: Digest;
  }[];
  rules: string;
  /**
   * Scanned JSON from the earlier review, quoted as untrusted data in the objective.
   */
  objections?: {
    text: string;
    labels: Labels;
  };
  roundHistory?: RoundHistory;
  designStartDiff?: Digest;
}
