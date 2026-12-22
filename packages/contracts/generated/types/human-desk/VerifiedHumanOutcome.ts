import type { Id } from "../common/Id.ts";
import type { StepObservationRef } from "../human-desk/StepObservationRef.ts";

/**
 * The result of humanDesk.HumanStepWorkflow.v1: done, carrying the inline met observation reference and sequence/count pointers to the stored observation and report history so long waits never hit array caps; or cancelled. Shape validation and rule human-step-verified check shape-local invariants only and cannot look up what is stored: humanDesk.recordStep.v1 must resolve the observation reference against stored observations of the same project and step and refuse with UNVERIFIED_CLOSING_EVIDENCE when it is missing or refers to a report. A reported failure never ends a step.
 */
export type VerifiedHumanOutcome =
  | {
      variant: "done";
      stepId: Id;
      verificationEvidenceRef: StepObservationRef;
      observationHistory: {
        lastSeq: number;
        count: number;
      };
      reportHistory: {
        lastSeq: number;
        count: number;
      };
    }
  | {
      variant: "cancelled";
      stepId: Id;
      reason: "item_cancelled" | "owner_cancelled";
    };
