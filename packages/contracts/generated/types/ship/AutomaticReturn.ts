import type { Id } from "../common/Id.ts";

/**
 * Only a recorded return gives the reference and the number among all returns of the item. The finding stays in the project's artifact store.
 */
export type AutomaticReturn =
  | {
      variant: "returned";
      ref: Id;
      number: number;
    }
  | {
      variant: "exhausted";
    }
  | {
      variant: "ineligible";
      reason:
        | "ci_evidence_changed"
        | "ci_wait_exhausted"
        | "ci_evidence_unsupported"
        | "ci_joined_head_unsupported"
        | "ci_startup_failure"
        | "ci_cancelled"
        | "ci_timed_out"
        | "ci_base_failed"
        | "ci_base_unknown"
        | "ci_no_failed_step"
        | "ci_log_withheld"
        | "ci_log_unavailable";
    };
