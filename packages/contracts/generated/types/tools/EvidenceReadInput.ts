import type { InputRef } from "../common/InputRef.ts";
import type { ItemId } from "../common/ItemId.ts";
import type { EntryStanding } from "../evidence/EntryStanding.ts";

/**
 * The input of the evidence_read MCP tool, authored as a flat object so providers that reject a top-level oneOf in tool schemas still accept it: either a direct lookup by ref, or a search with at least one filter (text, itemId, kinds or standing) plus optional limit (default 20, maximum 50) and cursor (rule evidence-read-mode).
 */
export interface EvidenceReadInput {
  ref?: InputRef;
  text?: string;
  itemId?: ItemId;
  /**
   * @minItems 1
   */
  kinds?: ("fact" | "claim" | "decision" | "suggestion" | "interpretation" | "correction")[];
  standing?: EntryStanding;
  limit?: number;
  cursor?: string;
}
