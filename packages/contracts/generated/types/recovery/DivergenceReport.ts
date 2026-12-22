import type { Id } from "../common/Id.ts";
import type { Instant } from "../common/Instant.ts";
import type { ReconciliationScope } from "../recovery/ReconciliationScope.ts";

/**
 * The result of recovery.checkDivergence.v1: the scope is consistent (with no unread checks), flagged with at least one divergence (each identified by a producer-derived UUIDv5, plus any checks that did not finish), or incomplete when no divergence was found but at least one check could not be read. A report never changes control state.
 */
export type DivergenceReport =
  | {
      variant: "consistent";
      scope: ReconciliationScope;
      checkedAt: Instant;
      /**
       * @maxItems 0
       */
      unread?: ("R-1" | "R-2" | "R-4" | "R-5" | "R-6" | "R-7" | "R-9" | "R-10")[];
    }
  | {
      variant: "flagged";
      scope: ReconciliationScope;
      checkedAt: Instant;
      /**
       * @minItems 1
       */
      divergences: {
        divergenceId: string;
        check: "R-1" | "R-2" | "R-4" | "R-5" | "R-6" | "R-7" | "R-9" | "R-10";
        subjectId: Id;
      }[];
      unread?: ("R-1" | "R-2" | "R-4" | "R-5" | "R-6" | "R-7" | "R-9" | "R-10")[];
    }
  | {
      variant: "incomplete";
      scope: ReconciliationScope;
      checkedAt: Instant;
      /**
       * @minItems 1
       */
      unread: ("R-1" | "R-2" | "R-4" | "R-5" | "R-6" | "R-7" | "R-9" | "R-10")[];
    };
