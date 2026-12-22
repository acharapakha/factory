import type { Id } from "../common/Id.ts";
import type { EvidenceFollows } from "../evidence/EvidenceFollows.ts";
import type { RecordEvidenceBasis } from "../tools/RecordEvidenceBasis.ts";
import type { RecordEvidenceItem } from "../tools/RecordEvidenceItem.ts";

/**
 * The input of the record_evidence MCP tool: a run's claim, decision, suggestion, interpretation or correction, referencing stored project objects by InputRef and carrying zero authority fields. Agents may assert only unverified or reported basis and never record machine facts; trusted checks and the owner raise standing later.
 */
export type RecordEvidenceInput =
  | {
      variant: "claim";
      statement: string;
      basis: RecordEvidenceBasis;
      follows?: EvidenceFollows;
      /**
       * @maxItems 20
       */
      evidence: RecordEvidenceItem[];
      clientCallId?: Id;
    }
  | {
      variant: "decision";
      statement: string;
      basis: RecordEvidenceBasis;
      rationale: string;
      /**
       * @maxItems 20
       */
      alternatives?: string[];
      follows?: EvidenceFollows;
      /**
       * @maxItems 20
       */
      evidence: RecordEvidenceItem[];
      clientCallId?: Id;
    }
  | {
      variant: "suggestion";
      statement: string;
      reason: string;
      follows?: EvidenceFollows;
      /**
       * @maxItems 20
       */
      evidence: RecordEvidenceItem[];
      clientCallId?: Id;
    }
  | {
      variant: "interpretation";
      statement: string;
      basis: RecordEvidenceBasis;
      citationId: Id;
      quote: string;
      follows?: EvidenceFollows;
      /**
       * @maxItems 20
       */
      evidence: RecordEvidenceItem[];
      clientCallId?: Id;
    }
  | {
      variant: "correction";
      statement: string;
      basis: RecordEvidenceBasis;
      reason: string;
      follows: {
        entryId: Id;
        relation: "refutes" | "replaces";
      };
      /**
       * @maxItems 20
       */
      evidence: RecordEvidenceItem[];
      clientCallId?: Id;
    };
