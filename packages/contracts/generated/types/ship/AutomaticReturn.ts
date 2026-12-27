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
      reason: "ci_evidence_changed" | "ci_wait_exhausted" | "ci_evidence_unsupported";
    };
