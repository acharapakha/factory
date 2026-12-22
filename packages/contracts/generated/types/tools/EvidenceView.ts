import type { Citation } from "../evidence/Citation.ts";
import type { LedgerEntryView } from "../evidence/LedgerEntryView.ts";

/**
 * The result of evidence_read: the matching ledger entries with their derived standings, any citations they rest on (interpretations, owner bases and effective owner follow-ups always carry their citations beside them), and the cursor for the next page when more candidates remain. Entries in followUps are in ledger order, which the producer of the page guarantees; a check that is not on the page was proven when the entry was written.
 */
export interface EvidenceView {
  entries: LedgerEntryView[];
  citations: Citation[];
  nextCursor?: string;
}
