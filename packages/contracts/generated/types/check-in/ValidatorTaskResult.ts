import type { Digest } from "../common/Digest.ts";
import type { Id } from "../common/Id.ts";
import type { AssessmentOutcome } from "../tools/AssessmentOutcome.ts";

/**
 * The task identifies the same frozen input even when no validator is available. Verify the sealed producer and resolve the references before acting. Only nudge and switch_approach require and permit adviceRef.
 */
export type ValidatorTaskResult =
  | {
      variant: "sealed";
      triggerId: Id;
      inputDigest: Digest;
      outcome: AssessmentOutcome;
      rationaleRef: Id;
      /**
       * @minItems 1
       */
      evidenceRefs: Id[];
      adviceRef?: Id;
    }
  | {
      variant: "unavailable";
      triggerId: Id;
      inputDigest: Digest;
    };
