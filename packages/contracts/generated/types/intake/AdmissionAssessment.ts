import type { Id } from "../common/Id.ts";

/**
 * What intake.prepareAdmission.v1 concludes about an intake record: admit it, hold it, refuse it for lineage depth, or dismiss it. Every outcome other than admit names its reason. Before returning refused_depth, intake.prepareAdmission.v1 prepares the depth_exceeded check-in for the bound item with frozen refusal evidence. Return the same triggerId on retry so the workflow can call checkIn.assess.v1 directly.
 */
export type AdmissionAssessment =
  | {
      variant: "admit";
    }
  | {
      variant: "held";
      reasonRef: Id;
    }
  | {
      variant: "refused_depth";
      triggerId: Id;
      reasonRef: Id;
    }
  | {
      variant: "dismissed";
      reasonRef: Id;
    };
