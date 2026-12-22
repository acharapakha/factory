import type { Id } from "../common/Id.ts";

/**
 * The result of releases.verifyComponents.v1: every check passed, with its evidence; one failed, with the invariant and a reproducer; or verification is not available yet.
 */
export type ComponentVerification =
  | {
      variant: "passed";
      /**
       * @minItems 1
       */
      evidenceRefs: Id[];
    }
  | {
      variant: "failed";
      failedInvariantRef: Id;
      reproducerRef: Id;
    }
  | {
      variant: "waiting";
      reason: "verification_unavailable";
    };
