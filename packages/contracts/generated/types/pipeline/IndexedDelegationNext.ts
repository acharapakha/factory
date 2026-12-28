import type { Id } from "../common/Id.ts";
import type { RunId } from "../common/RunId.ts";

/**
 * The next run on the writer's provider. Plans and reports stay in storage.
 */
export type IndexedDelegationNext =
  | {
      variant: "done";
    }
  | {
      variant: "helpers";
      provider: Id;
      profileId: Id;
      width: number;
      /**
       * @maxItems 64
       */
      starts: {
        index: number;
        runId: RunId;
      }[];
      count: number;
      timeLimitMs: number;
    }
  | {
      variant: "closing";
      runId: RunId;
      provider: Id;
      profileId: Id;
    }
  | {
      variant: "alone";
      provider: Id;
      profileId: Id;
    };
