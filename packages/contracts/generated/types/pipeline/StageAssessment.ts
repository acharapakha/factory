import type { Id } from "../common/Id.ts";
import type { StageEvidence } from "../pipeline/StageEvidence.ts";

/**
 * Assess the declared stage gates and checkpoints from stored facts. Only a pass supplies evidence for the transition. A pending check waits for fresh evidence. Missing or conflicting findings escalate. This assessment cannot authorize shipping or replace a stored acceptance.
 */
export type StageAssessment =
  | {
      variant: "passed";
      evidence: StageEvidence;
    }
  | {
      variant: "pending";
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
    }
  | {
      variant: "escalated";
      findingId: Id;
    };
