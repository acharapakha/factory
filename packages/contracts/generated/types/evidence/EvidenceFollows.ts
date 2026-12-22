import type { Id } from "../common/Id.ts";

/**
 * A link from a follow-up ledger entry to the earlier entry it confirms, refutes or replaces.
 */
export interface EvidenceFollows {
  entryId: Id;
  relation: "confirms" | "refutes" | "replaces";
}
