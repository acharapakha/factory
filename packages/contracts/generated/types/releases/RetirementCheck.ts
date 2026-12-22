import type { Id } from "../common/Id.ts";
import type { RetirementReport } from "../inventory/RetirementReport.ts";

/**
 * The result of releases.checkRetirement.v1: one retirement report per contract family and major the build serves, and whether the build may retire or what still blocks it (a live execution, rollback retention).
 */
export type RetirementCheck =
  | {
      variant: "retire";
      /**
       * @minItems 1
       */
      reports: RetirementReport[];
    }
  | {
      variant: "blocked";
      /**
       * @minItems 1
       */
      reports: RetirementReport[];
      /**
       * @minItems 1
       */
      blockingRefs: Id[];
    };
