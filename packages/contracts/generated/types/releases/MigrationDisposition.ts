import type { Id } from "../common/Id.ts";

/**
 * The migration check for one item. Only authorized permits a move. Its authorization records the rule or the owner's approval for this item. A pending decision leaves the move unavailable.
 */
export type MigrationDisposition =
  | {
      variant: "not_needed";
    }
  | {
      variant: "authorized";
      toBuild: Id;
      compatibilityEvidenceRef: Id;
      authorization:
        | {
            variant: "rule";
            ruleRef: Id;
          }
        | {
            variant: "owner";
            ownerAuthorizationRef: Id;
          };
      evidenceObligationRefs: Id[];
    }
  | {
      variant: "unavailable";
      reason: "transfer_not_accepted" | "policy_never" | "untested" | "decision_required" | "declined";
      evidenceRef: Id;
    };
