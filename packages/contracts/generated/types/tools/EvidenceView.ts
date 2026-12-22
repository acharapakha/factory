import type { Citation } from "../evidence/Citation.ts";
import type { LedgerEntryView } from "../evidence/LedgerEntryView.ts";

/**
 * The result of evidence_read: the matching ledger entries with their derived standings, any citations they rest on (an interpretation always carries its citation beside it), and the cursor for the next page when more candidates remain.
 */
export interface EvidenceView {
  entries: LedgerEntryView[];
  citations: Citation[];
  nextCursor?: string;
}
