import type { Id } from "../common/Id.ts";
import type { StageEvidence } from "../pipeline/StageEvidence.ts";
import type { ReproductionRequest } from "../session/ReproductionRequest.ts";

/**
 * Assess the declared stage gates and checkpoints from stored facts. Only a pass supplies evidence for the transition. A pending check waits for fresh evidence. Missing or conflicting findings escalate. A finding's reasonRef says what was found, as a code for the owner. This assessment cannot authorize shipping or replace a stored acceptance.
 */
export type StageAssessment =
  | {
      variant: "passed";
      evidence: StageEvidence;
      /**
       * Record this evidence before publishing the approved plan.
       */
      planApproved?: true;
    }
  | {
      variant: "pending";
      reproduction?: ReproductionRequest;
      evidenceRef: Id;
    }
  | {
      variant: "finding";
      findingId: Id;
      kind:
        | "not_ready"
        | "local_fix"
        | "systemic_redesign"
        | "ship_condition_unmet"
        | "rejected"
        | "still_active"
        | "cleared_false_positive";
      reasonRef?: Id;
    }
  | {
      variant: "escalated";
      findingId: Id;
    };
