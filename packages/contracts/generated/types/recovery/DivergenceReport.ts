import type { Id } from "../common/Id.ts";
import type { Instant } from "../common/Instant.ts";
import type { ReconciliationScope } from "../recovery/ReconciliationScope.ts";

/**
 * The result of recovery.checkDivergence.v1: the scope is consistent, or flagged with at least one divergence, each naming its check and subject. A report never changes control state.
 */
export type DivergenceReport =
  | {
      variant: "consistent";
      scope: ReconciliationScope;
      checkedAt: Instant;
    }
  | {
      variant: "flagged";
      scope: ReconciliationScope;
      checkedAt: Instant;
      /**
       * @minItems 1
       */
      divergences: {
        divergenceId: Id;
        check: string;
        subjectId: Id;
      }[];
    };
