import type { Id } from "../common/Id.ts";
import type { StepObservationRef } from "../human-desk/StepObservationRef.ts";
import type { StepReportRef } from "../human-desk/StepReportRef.ts";

/**
 * The result of humanDesk.HumanStepWorkflow.v1: done, once verification against the external system has stored a "met" observation belonging to this step (rule human-step-verified), with the reports recorded beside it as separate StepReportRef entries; or cancelled. A reported failure never ends a step.
 */
export type VerifiedHumanOutcome =
  | {
      variant: "done";
      stepId: Id;
      verificationEvidenceRef: StepObservationRef;
      /**
       * @minItems 1
       * @maxItems 64
       */
      observationRefs: StepObservationRef[];
      /**
       * @maxItems 64
       */
      reportRefs: StepReportRef[];
    }
  | {
      variant: "cancelled";
      stepId: Id;
      reason: "item_cancelled" | "owner_cancelled";
    };
