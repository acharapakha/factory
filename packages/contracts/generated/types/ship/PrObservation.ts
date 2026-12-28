import type { Id } from "../common/Id.ts";
import type { Instant } from "../common/Instant.ts";

/**
 * The first successful observation under the request ID. An unavailable answer leaves the ID free.
 */
export type PrObservation =
  | {
      variant: "observed";
      observationId: Id;
      observedAt: Instant;
      operationId: Id;
      prNumber: number;
      publishedRevision: string;
      headRevision: string;
      /**
       * Where the approved publication goes.
       */
      baseBranch: string;
      /**
       * Where the pull request goes now. Another branch than baseBranch was never approved.
       */
      targetBranch: string;
      status:
        | {
            variant: "open";
            mergeability: "mergeable" | "conflict" | "behind" | "blocked" | "calculating";
            review: "enough" | "missing" | "changes_requested" | "unknown";
            checks: "passed" | "failed" | "running" | "none" | "unknown";
            awaited?: Id;
            baseRevision: string | null;
            requiresUpToDate: true | false | "unknown";
            route: "direct" | "queue" | "external" | "unknown";
          }
        | {
            variant: "closed";
          }
        | {
            variant: "merged";
            mergedRevision: string;
          };
    }
  | {
      variant: "unavailable";
      reason: "host_unreadable" | "access_withdrawn";
    };
