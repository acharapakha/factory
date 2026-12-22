import type { Id } from "../common/Id.ts";

/**
 * The result of humanDesk.HumanStepWorkflow.v1: done, once verification against the external system has observed it, with the reports recorded beside it; or cancelled. A reported failure never ends a step.
 */
export type VerifiedHumanOutcome =
  | {
      variant: "done";
      stepId: Id;
      verificationEvidenceRef: Id;
      /**
       * @minItems 1
       */
      observationRefs: Id[];
      reportRefs: Id[];
    }
  | {
      variant: "cancelled";
      stepId: Id;
      reason: "item_cancelled" | "owner_cancelled";
    };
