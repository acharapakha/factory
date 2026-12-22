import type { Id } from "../common/Id.ts";

/**
 * The release cohort an item or runtime manifest belongs to; a canary names its experiment.
 */
export type Cohort =
  | {
      variant: "stable";
    }
  | {
      variant: "canary";
      experimentId: Id;
    };
