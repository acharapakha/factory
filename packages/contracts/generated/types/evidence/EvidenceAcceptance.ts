import type { Id } from "../common/Id.ts";
import type { Instant } from "../common/Instant.ts";

/**
 * The answer to submitting an observation, one of the evidence submission machine's answer states. Only committed satisfies a transition that needs durable evidence. buffered is provisional until ingest admits it; unavailable is never silently treated as complete; conflict (changed bytes under the same identity) goes to reconciliation. rejected arises only later, at ingest, so it is not an answer.
 */
export type EvidenceAcceptance =
  | {
      variant: "committed";
      evidenceId: Id;
      committedAt: Instant;
      factRef: Id;
    }
  | {
      variant: "buffered";
      evidenceId: Id;
      journalReceiptRef: Id;
    }
  | {
      variant: "unavailable";
      evidenceId: Id;
      reasonCode: "journal_full" | "journal_failing";
    }
  | {
      variant: "conflict";
      evidenceId: Id;
      reconciliationRef: Id;
    };
