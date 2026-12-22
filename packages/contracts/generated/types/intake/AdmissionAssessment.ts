import type { Id } from "../common/Id.ts";

/**
 * What intake.prepareAdmission.v1 concludes about an intake record: admit it, hold it, refuse it for lineage depth, or dismiss it. Every outcome other than admit names its reason.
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
      reasonRef: Id;
    }
  | {
      variant: "dismissed";
      reasonRef: Id;
    };
