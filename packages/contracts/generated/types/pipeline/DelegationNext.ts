import type { Id } from "../common/Id.ts";

/**
 * The next run on the writer's provider. Plans and reports stay in storage.
 */
export type DelegationNext =
  | {
      variant: "done";
    }
  | {
      variant: "helper";
      provider: Id;
      profileId: Id;
      index: number;
      count: number;
      timeLimitMs: number;
    }
  | {
      variant: "closing";
      provider: Id;
      profileId: Id;
    }
  | {
      variant: "alone";
      provider: Id;
      profileId: Id;
    };
